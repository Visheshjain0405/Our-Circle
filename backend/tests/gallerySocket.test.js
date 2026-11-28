const { describe, it, before, beforeEach, after, afterEach } = require('node:test');
const assert = require('node:assert');
const http = require('http');
const request = require('supertest');
const { io: ioClient } = require('socket.io-client');
const mongoose = require('mongoose');

const app = require('../src/app');
const { initSocket, closeSocket } = require('../src/socket');
const { generateAccessToken } = require('../src/utils/jwt');
const User = require('../src/models/user.model');
const Conversation = require('../src/models/conversation.model');
const Album = require('../src/models/album.model');
const Message = require('../src/models/message.model');
const StorageCleanup = require('../src/models/storageCleanup.model');
const { storageService } = require('../src/services/storage.service');

describe('Our Circle - Real-Time Gallery Synchronization Tests (Socket.IO)', () => {
  let server;
  let serverPort;
  let testUrl;
  let activeClients = [];

  // Circle member 1 (Creator)
  const member1Id = '60d0fe4f5311236168a109ca';
  // Circle member 2 (Peer member)
  const member2Id = '60d0fe4f5311236168a109cb';
  // Non-member outsider
  const nonMemberId = '60d0fe4f5311236168a109cc';

  const member1 = new User({
    _id: new mongoose.Types.ObjectId(member1Id),
    name: 'Vishesh Jain',
    email: 'vishesh@example.com',
    isActive: true,
  });

  const member2 = new User({
    _id: new mongoose.Types.ObjectId(member2Id),
    name: 'Sarah Connor',
    email: 'sarah@example.com',
    isActive: true,
  });

  const nonMember = new User({
    _id: new mongoose.Types.ObjectId(nonMemberId),
    name: 'Outsider User',
    email: 'outsider@example.com',
    isActive: true,
  });

  const allUsers = [member1, member2, nonMember];

  const tokenMember1 = generateAccessToken({ userId: member1Id });
  const tokenMember2 = generateAccessToken({ userId: member2Id });
  const tokenNonMember = generateAccessToken({ userId: nonMemberId });

  // In-memory data stores
  let storeConversations = [];
  let storeAlbums = [];
  let storeCleanups = [];

  // Preserve originals
  const origUserFindById = User.findById;
  const origConvFindOne = Conversation.findOne;
  const origConvFindById = Conversation.findById;
  const origAlbumFind = Album.find;
  const origAlbumFindById = Album.findById;
  const origAlbumCreate = Album.create;
  const origAlbumFindByIdAndDelete = Album.findByIdAndDelete;
  const origAlbumFindOne = Album.findOne;
  const origMessageFind = Message.find;
  const origMessageFindOne = Message.findOne;
  const origCleanupCreate = StorageCleanup.create;
  const origCleanupFindOne = StorageCleanup.findOne;
  const origCleanupFind = StorageCleanup.find;
  const origCleanupFindOneAndUpdate = StorageCleanup.findOneAndUpdate;
  const origStorageDeleteObject = storageService.deleteObject;
  const origStorageDeleteObjects = storageService.deleteObjects;
  const origStorageDeleteAlbumObject = storageService.deleteAlbumObject;
  const origStorageDeleteAlbumObjects = storageService.deleteAlbumObjects;

  function populateUser(uId) {
    const idStr = (uId?._id || uId)?.toString();
    const u = allUsers.find((user) => user._id.toString() === idStr);
    return u ? { _id: u._id, name: u.name, email: u.email, avatar: u.avatar } : uId;
  }

  function applyPopulate(doc, path) {
    if (!doc) return;
    const targetPath = typeof path === 'object' ? path.path : path;
    if (targetPath === 'createdBy' && doc.createdBy) {
      const pop = populateUser(doc.createdBy);
      if (doc._doc) doc._doc.createdBy = pop;
      doc.createdBy = pop;
    }
    if (targetPath === 'photos.uploadedBy' && Array.isArray(doc.photos)) {
      doc.photos.forEach((p) => {
        if (p.uploadedBy) {
          const pop = populateUser(p.uploadedBy);
          if (p._doc) p._doc.uploadedBy = pop;
          p.uploadedBy = pop;
        }
      });
    }
  }

  function createMockQuery(data) {
    const query = {
      _data: data,
      sort() {
        return this;
      },
      limit(n) {
        if (Array.isArray(this._data)) {
          this._data = this._data.slice(0, n);
        }
        return this;
      },
      select() {
        return this;
      },
      lean() {
        return this;
      },
      populate(path) {
        if (Array.isArray(this._data)) {
          this._data.forEach((d) => applyPopulate(d, path));
        } else if (this._data) {
          applyPopulate(this._data, path);
        }
        return this;
      },
      then(resolve, reject) {
        return Promise.resolve(this._data).then(resolve, reject);
      },
    };
    return query;
  }

  const attachDocHelpers = (doc) => {
    if (!doc) return doc;
    doc.save = async function () {
      return this;
    };
    doc.populate = async function (path) {
      applyPopulate(this, path);
      return this;
    };
    return doc;
  };

  function connectClient(token) {
    return new Promise((resolve, reject) => {
      const client = ioClient(testUrl, {
        auth: { token },
        reconnection: false,
        transports: ['websocket'],
      });
      activeClients.push(client);

      client.on('connect', () => resolve(client));
      client.on('connect_error', (err) => reject(err));
    });
  }

  function waitForEvent(socket, eventName, timeoutMs = 2500) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`Timed out waiting for event: ${eventName}`));
      }, timeoutMs);

      socket.once(eventName, (data) => {
        clearTimeout(timer);
        resolve(data);
      });
    });
  }

  function ensureNoEvent(socket, eventName, waitMs = 300) {
    return new Promise((resolve, reject) => {
      const handler = (data) => {
        reject(new Error(`Unexpected event received: ${eventName} -> ${JSON.stringify(data)}`));
      };
      socket.once(eventName, handler);
      setTimeout(() => {
        socket.off(eventName, handler);
        resolve();
      }, waitMs);
    });
  }

  before(async () => {
    // User query stub
    User.findById = (id) => {
      const u = allUsers.find((user) => user._id.toString() === id?.toString());
      return Promise.resolve(u || null);
    };

    // Conversation query stub
    Conversation.findOne = (query) => {
      const found = storeConversations.find((c) => c.type === 'group');
      return createMockQuery(found ? attachDocHelpers(found) : null);
    };

    Conversation.findById = (id) => {
      const found = storeConversations.find((c) => c._id.toString() === id?.toString());
      return createMockQuery(found ? attachDocHelpers(found) : null);
    };

    // Album stubs
    Album.create = async (data) => {
      const newAlbum = new Album({
        ...data,
        _id: data._id || new mongoose.Types.ObjectId(),
        photos: data.photos || [],
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      attachDocHelpers(newAlbum);
      storeAlbums.push(newAlbum);
      return newAlbum;
    };

    Album.find = () => {
      const clones = storeAlbums.map((a) => {
        const clone = new Album(a.toObject());
        return attachDocHelpers(clone);
      });
      return createMockQuery(clones);
    };

    Album.findById = (id) => {
      const found = storeAlbums.find((a) => a._id.toString() === id?.toString());
      if (!found) return createMockQuery(null);
      const clone = new Album(found.toObject());
      return createMockQuery(attachDocHelpers(clone));
    };

    Album.findOne = (query) => {
      const found = storeAlbums.find((a) => {
        if (query._id && a._id.toString() !== query._id.toString()) return false;
        return true;
      });
      if (!found) return createMockQuery(null);
      const clone = new Album(found.toObject());
      return createMockQuery(attachDocHelpers(clone));
    };

    Album.findByIdAndDelete = async (id) => {
      const idx = storeAlbums.findIndex((a) => a._id.toString() === id?.toString());
      if (idx === -1) return null;
      const [deleted] = storeAlbums.splice(idx, 1);
      return deleted;
    };

    // Message stubs
    Message.find = () => createMockQuery([]);
    Message.findOne = () => createMockQuery(null);

    // StorageCleanup stubs
    StorageCleanup.create = async (data) => {
      const cleanup = new StorageCleanup({
        ...data,
        _id: new mongoose.Types.ObjectId(),
        createdAt: new Date(),
      });
      storeCleanups.push(cleanup);
      return cleanup;
    };

    StorageCleanup.find = () => createMockQuery(storeCleanups);
    StorageCleanup.findOne = () => createMockQuery(storeCleanups[0] || null);
    StorageCleanup.findOneAndUpdate = () => createMockQuery(null);

    // Configure mock object existence checker
    storageService.setCustomObjectChecker(async (key) => !key.includes('non-existent'));

    // Start server with Socket.IO
    server = http.createServer(app);
    initSocket(server);

    await new Promise((resolve) => {
      server.listen(0, () => {
        serverPort = server.address().port;
        testUrl = `http://localhost:${serverPort}`;
        resolve();
      });
    });
  });

  after(async () => {
    User.findById = origUserFindById;
    Conversation.findOne = origConvFindOne;
    Conversation.findById = origConvFindById;
    Album.find = origAlbumFind;
    Album.findById = origAlbumFindById;
    Album.create = origAlbumCreate;
    Album.findByIdAndDelete = origAlbumFindByIdAndDelete;
    Album.findOne = origAlbumFindOne;
    Message.find = origMessageFind;
    Message.findOne = origMessageFindOne;
    StorageCleanup.create = origCleanupCreate;
    StorageCleanup.find = origCleanupFind;
    StorageCleanup.findOne = origCleanupFindOne;
    StorageCleanup.findOneAndUpdate = origCleanupFindOneAndUpdate;
    storageService.deleteObject = origStorageDeleteObject;
    storageService.deleteObjects = origStorageDeleteObjects;
    storageService.deleteAlbumObject = origStorageDeleteAlbumObject;
    storageService.deleteAlbumObjects = origStorageDeleteAlbumObjects;
    storageService.setCustomObjectChecker(null);

    for (const client of activeClients) {
      if (client.connected) client.disconnect();
    }
    await closeSocket();
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    storeAlbums = [];
    storeCleanups = [];
    storeConversations = [];

    const circleConv = new Conversation({
      _id: new mongoose.Types.ObjectId('60d0fe4f5311236168a109ff'),
      name: 'Our Circle',
      type: 'group',
      members: [member1._id, member2._id],
    });
    attachDocHelpers(circleConv);
    storeConversations.push(circleConv);

    storageService.deleteObject = async () => true;
    storageService.deleteObjects = async (keys) => ({
      deleted: Array.isArray(keys) ? keys : [keys],
      errors: [],
    });
    storageService.deleteAlbumObject = async () => true;
    storageService.deleteAlbumObjects = async ({ objectKeys = [] }) => ({
      deleted: objectKeys,
      failed: [],
    });
    storageService._customAlbumObjectDeleter = async () => true;
  });

  afterEach(() => {
    for (const client of activeClients) {
      if (client.connected) client.disconnect();
    }
    activeClients = [];
  });

  describe('1. Real-Time Broadcasts on Album Lifecycle Operations', () => {
    it('should broadcast album_created to circle members when a member creates an album', async () => {
      const client1 = await connectClient(tokenMember1);
      const client2 = await connectClient(tokenMember2);

      const eventPromise = waitForEvent(client2, 'album_created');

      const res = await request(server)
        .post('/api/v1/gallery/albums')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          name: 'Summer Vacation 2026',
          description: 'Trip to Hawaii',
        });

      assert.strictEqual(res.statusCode, 201);
      assert.strictEqual(res.body.success, true);
      const createdAlbumId = res.body.data._id;

      const payload = await eventPromise;
      assert.strictEqual(payload.albumId, createdAlbumId);
      assert.strictEqual(payload.createdBy, member1Id);
      assert.ok(payload.createdAt, 'Payload should include createdAt timestamp');
      assert.strictEqual(typeof payload.createdAt, 'string');
    });

    it('should broadcast album_updated with changedFields when an album is modified', async () => {
      // Seed album
      const album = await Album.create({
        name: 'Initial Name',
        description: 'Initial Description',
        createdBy: member1._id,
        photos: [],
      });

      const client1 = await connectClient(tokenMember1);
      const client2 = await connectClient(tokenMember2);

      const eventPromise = waitForEvent(client1, 'album_updated');

      // Member 2 edits the album name and description
      const res = await request(server)
        .patch(`/api/v1/gallery/albums/${album._id}`)
        .set('Authorization', `Bearer ${tokenMember2}`)
        .send({
          name: 'Updated Hawaii Album',
          description: 'Updated trip details',
        });

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, true);

      const payload = await eventPromise;
      assert.strictEqual(payload.albumId, album._id.toString());
      assert.strictEqual(payload.updatedBy, member2Id);
      assert.ok(Array.isArray(payload.changedFields));
      assert.ok(payload.changedFields.includes('name'));
      assert.ok(payload.changedFields.includes('description'));
      assert.ok(payload.updatedAt);
    });

    it('should broadcast album_updated when setting an existing photo as album cover', async () => {
      const photoId = new mongoose.Types.ObjectId();
      const albumId = new mongoose.Types.ObjectId();
      const objectKey = `our-circle/albums/${albumId}/${photoId}.jpg`;

      const album = await Album.create({
        _id: albumId,
        name: 'Cover Test Album',
        createdBy: member1._id,
        photos: [
          {
            _id: photoId,
            objectKey,
            filename: 'beach.jpg',
            mimeType: 'image/jpeg',
            size: 1024,
            uploadedBy: member1._id,
          },
        ],
      });

      const client2 = await connectClient(tokenMember2);
      const eventPromise = waitForEvent(client2, 'album_updated');

      const res = await request(server)
        .patch(`/api/v1/gallery/albums/${album._id}`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          coverImage: {
            objectKey,
            mimeType: 'image/jpeg',
            isExistingPhoto: true,
          },
        });

      assert.strictEqual(res.statusCode, 200);
      const payload = await eventPromise;
      assert.strictEqual(payload.albumId, album._id.toString());
      assert.strictEqual(payload.updatedBy, member1Id);
      assert.ok(payload.changedFields.includes('coverImage'));
    });

    it('should broadcast photos_added to circle members when photos are uploaded', async () => {
      const album = await Album.create({
        name: 'Photos Added Test',
        createdBy: member1._id,
        photos: [],
      });

      const client2 = await connectClient(tokenMember2);
      const eventPromise = waitForEvent(client2, 'photos_added');

      const photoObjectKey = `our-circle/albums/${album._id}/photo1.jpg`;
      const res = await request(server)
        .post(`/api/v1/gallery/albums/${album._id}/photos`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          photos: [
            {
              objectKey: photoObjectKey,
              filename: 'photo1.jpg',
              mimeType: 'image/jpeg',
              size: 2048,
            },
          ],
        });

      assert.strictEqual(res.statusCode, 201);
      assert.strictEqual(res.body.success, true);

      const payload = await eventPromise;
      assert.strictEqual(payload.albumId, album._id.toString());
      assert.strictEqual(payload.addedBy, member1Id);
      assert.ok(Array.isArray(payload.photoIds));
      assert.strictEqual(payload.photoIds.length, 1);
      assert.ok(payload.addedAt);
    });

    it('should broadcast photo_removed when a photo is deleted from an album', async () => {
      const photoId = new mongoose.Types.ObjectId();
      const albumId = new mongoose.Types.ObjectId();
      const objectKey = `our-circle/albums/${albumId}/${photoId}.jpg`;

      const album = await Album.create({
        _id: albumId,
        name: 'Photo Removal Test',
        createdBy: member1._id,
        photos: [
          {
            _id: photoId,
            objectKey,
            filename: 'todelete.jpg',
            mimeType: 'image/jpeg',
            size: 4096,
            uploadedBy: member1._id,
          },
        ],
      });

      const client2 = await connectClient(tokenMember2);
      const eventPromise = waitForEvent(client2, 'photo_removed');

      // Member 1 (creator and uploader) removes the photo
      const res = await request(server)
        .delete(`/api/v1/gallery/albums/${album._id}/photos/${photoId}`)
        .set('Authorization', `Bearer ${tokenMember1}`);

      assert.strictEqual(res.statusCode, 200);

      const payload = await eventPromise;
      assert.strictEqual(payload.albumId, album._id.toString());
      assert.strictEqual(payload.photoId, photoId.toString());
      assert.strictEqual(payload.removedBy, member1Id);
    });

    it('should broadcast album_deleted when creator deletes the album', async () => {
      const album = await Album.create({
        name: 'Album To Delete',
        createdBy: member1._id,
        photos: [],
      });

      const client2 = await connectClient(tokenMember2);
      const eventPromise = waitForEvent(client2, 'album_deleted');

      const res = await request(server)
        .delete(`/api/v1/gallery/albums/${album._id}`)
        .set('Authorization', `Bearer ${tokenMember1}`);

      assert.strictEqual(res.statusCode, 200);

      const payload = await eventPromise;
      assert.strictEqual(payload.albumId, album._id.toString());
      assert.strictEqual(payload.deletedBy, member1Id);
    });
  });

  describe('2. Negative & Security Edge Cases', () => {
    it('should NOT broadcast any event when an operation fails validation', async () => {
      const client = await connectClient(tokenMember2);
      const noEventPromise = ensureNoEvent(client, 'album_created', 300);

      // Attempt to create album with invalid empty name
      const res = await request(server)
        .post('/api/v1/gallery/albums')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          name: '',
          description: 'Should fail validation',
        });

      assert.strictEqual(res.statusCode, 400);
      await noEventPromise;
    });

    it('should NOT broadcast album_deleted when deletion is rejected due to authorization failure', async () => {
      // Album created by member1
      const album = await Album.create({
        name: 'Member 1 Secret Album',
        createdBy: member1._id,
        photos: [],
      });

      const client1 = await connectClient(tokenMember1);
      const noEventPromise = ensureNoEvent(client1, 'album_deleted', 300);

      // Member 2 (not creator) attempts to delete the album -> 403 Forbidden
      const res = await request(server)
        .delete(`/api/v1/gallery/albums/${album._id}`)
        .set('Authorization', `Bearer ${tokenMember2}`);

      assert.strictEqual(res.statusCode, 403);
      await noEventPromise;
    });

    it('should NOT deliver gallery events to non-members of the circle', async () => {
      const clientMember = await connectClient(tokenMember2);
      const clientOutsider = await connectClient(tokenNonMember);

      const memberReceivedPromise = waitForEvent(clientMember, 'album_created');
      const outsiderNoEventPromise = ensureNoEvent(clientOutsider, 'album_created', 400);

      const res = await request(server)
        .post('/api/v1/gallery/albums')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          name: 'Private Circle Album',
        });

      assert.strictEqual(res.statusCode, 201);
      await memberReceivedPromise;
      await outsiderNoEventPromise;
    });

    it('should verify payload safety: no presigned URLs, secrets, or internal storage metadata leaked', async () => {
      const album = await Album.create({
        name: 'Payload Safety Album',
        createdBy: member1._id,
        photos: [],
      });

      const client = await connectClient(tokenMember2);
      const eventPromise = waitForEvent(client, 'photos_added');

      const photoKey = `our-circle/albums/${album._id}/safe.jpg`;
      const res = await request(server)
        .post(`/api/v1/gallery/albums/${album._id}/photos`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          photos: [
            {
              objectKey: photoKey,
              filename: 'safe.jpg',
              mimeType: 'image/jpeg',
              size: 1024,
            },
          ],
        });

      assert.strictEqual(res.statusCode, 201);

      const payload = await eventPromise;

      // Verify payload has only authorized minimal fields
      const forbiddenKeys = ['url', 'downloadUrl', 'signedUrl', 'secret', 'token', 'jwt', 'bucket', 'keyId'];
      for (const forbidden of forbiddenKeys) {
        assert.strictEqual(payload[forbidden], undefined, `Payload should not contain '${forbidden}'`);
      }
      assert.deepStrictEqual(Object.keys(payload).sort(), ['addedAt', 'addedBy', 'albumId', 'photoIds'].sort());
    });

    it('should broadcast album_deleted even if Backblaze B2 cleanup encounters errors', async () => {
      const photoId = new mongoose.Types.ObjectId();
      const albumId = new mongoose.Types.ObjectId();
      const objectKey = `our-circle/albums/${albumId}/${photoId}.jpg`;

      const album = await Album.create({
        _id: albumId,
        name: 'Cleanup Failure Album',
        createdBy: member1._id,
        photos: [
          {
            _id: photoId,
            objectKey,
            filename: 'test.jpg',
            mimeType: 'image/jpeg',
            size: 2048,
            uploadedBy: member1._id,
          },
        ],
      });

      // Simulate B2 deletion failure
      storageService.deleteAlbumObjects = async () => {
        throw new Error('B2 Connection Timeout Simulation');
      };

      const client2 = await connectClient(tokenMember2);
      const eventPromise = waitForEvent(client2, 'album_deleted');

      const res = await request(server)
        .delete(`/api/v1/gallery/albums/${album._id}`)
        .set('Authorization', `Bearer ${tokenMember1}`);

      // MongoDB delete succeeds and cleanup is persisted
      assert.strictEqual(res.statusCode, 200);

      // Verify socket event was still emitted
      const payload = await eventPromise;
      assert.strictEqual(payload.albumId, album._id.toString());
      assert.strictEqual(payload.deletedBy, member1Id);
    });

    it('should not produce duplicate broadcasts for a single operation', async () => {
      const album = await Album.create({
        name: 'Duplicate Test Album',
        createdBy: member1._id,
        photos: [],
      });

      const client = await connectClient(tokenMember2);
      let eventCount = 0;

      client.on('photos_added', () => {
        eventCount += 1;
      });

      const photoKey = `our-circle/albums/${album._id}/dup.jpg`;
      const res = await request(server)
        .post(`/api/v1/gallery/albums/${album._id}/photos`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          photos: [
            {
              objectKey: photoKey,
              filename: 'dup.jpg',
              mimeType: 'image/jpeg',
              size: 1024,
            },
          ],
        });

      assert.strictEqual(res.statusCode, 201);

      // Wait a short duration to ensure no second event fires
      await new Promise((resolve) => setTimeout(resolve, 300));
      assert.strictEqual(eventCount, 1, 'Exactly one photos_added event should be emitted');
    });

    it('should reject client attempts to emit authoritative gallery events', (t, done) => {
      connectClient(tokenMember1).then((client) => {
        client.emit(
          'album_created',
          { albumId: 'fake', createdBy: 'fake' },
          (response) => {
            assert.ok(response && response.error, 'Server should respond with unauthorized error');
            assert.ok(response.error.includes('Unauthorized'));
            done();
          }
        );
      });
    });
  });
});
