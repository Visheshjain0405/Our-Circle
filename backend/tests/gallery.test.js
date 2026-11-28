const { describe, it, before, beforeEach, after } = require('node:test');
const assert = require('node:assert');
const request = require('supertest');
const mongoose = require('mongoose');

const app = require('../src/app');
const User = require('../src/models/user.model');
const Conversation = require('../src/models/conversation.model');
const Album = require('../src/models/album.model');
const Message = require('../src/models/message.model');
const StorageCleanup = require('../src/models/storageCleanup.model');
const { generateAccessToken } = require('../src/utils/jwt');
const { storageService } = require('../src/services/storage.service');
const { cleanupService } = require('../src/services/cleanup.service');

describe('Our Circle - Gallery & Album Backend Tests', () => {
  // Test users
  const member1Id = '60d0fe4f5311236168a109ca';
  const member2Id = '60d0fe4f5311236168a109cb';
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
    name: 'Outsider',
    email: 'outsider@example.com',
    isActive: true,
  });

  let tokenMember1;
  let tokenMember2;
  let tokenNonMember;

  let storeAlbums = [];
  let storeConversations = [];
  let storeMessages = [];
  let storeCleanups = [];

  // Preserve original methods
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
  let deletedB2Objects = [];

  const allUsers = [member1, member2, nonMember];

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

  before(() => {
    tokenMember1 = generateAccessToken({ userId: member1._id.toString() });
    tokenMember2 = generateAccessToken({ userId: member2._id.toString() });
    tokenNonMember = generateAccessToken({ userId: nonMember._id.toString() });

    // Mock User query
    User.findById = (id) => {
      const idStr = id?.toString();
      if (idStr === member1Id) return Promise.resolve(member1);
      if (idStr === member2Id) return Promise.resolve(member2);
      if (idStr === nonMemberId) return Promise.resolve(nonMember);
      return Promise.resolve(null);
    };

    // Mock Conversation queries (circle group membership)
    Conversation.findOne = (criteria) => {
      let found = storeConversations.find((c) => c.type === 'group');
      return createMockQuery(found ? attachDocHelpers(found) : null);
    };

    Conversation.findById = (id) => {
      let found = storeConversations.find((c) => c._id.toString() === id?.toString());
      return createMockQuery(found ? attachDocHelpers(found) : null);
    };

    // Mock Album queries
    Album.find = (criteria) => {
      let list = [...storeAlbums];
      if (criteria?._id?.$ne) {
        list = list.filter((a) => a._id.toString() !== criteria._id.$ne.toString());
      }
      if (criteria?.$or) {
        list = list.filter((a) => {
          return criteria.$or.some((cond) => {
            if (cond['photos.objectKey']?.$in) {
              const inKeys = cond['photos.objectKey'].$in;
              return Array.isArray(a.photos) && a.photos.some((p) => inKeys.includes(p.objectKey || p.key));
            }
            if (cond['photos.key']?.$in) {
              const inKeys = cond['photos.key'].$in;
              return Array.isArray(a.photos) && a.photos.some((p) => inKeys.includes(p.objectKey || p.key));
            }
            if (cond['coverImage.objectKey']?.$in) {
              const inKeys = cond['coverImage.objectKey'].$in;
              return inKeys.includes(a.coverImage?.objectKey);
            }
            if (cond['coverImage.key']?.$in) {
              const inKeys = cond['coverImage.key'].$in;
              return inKeys.includes(a.coverImage?.key);
            }
            return false;
          });
        });
      }
      list.sort((a, b) => b.lastPhotoAddedAt - a.lastPhotoAddedAt);
      list.forEach(attachDocHelpers);
      return createMockQuery(list);
    };

    Album.findById = (id) => {
      const found = storeAlbums.find((a) => a._id.toString() === id?.toString());
      return createMockQuery(found ? attachDocHelpers(found) : null);
    };

    Album.findOne = (query) => {
      let result = [...storeAlbums];
      if (query?._id?.$ne) {
        result = result.filter((a) => a._id.toString() !== query._id.$ne.toString());
      }
      if (query?.['photos.objectKey']) {
        result = result.filter((a) =>
          Array.isArray(a.photos) && a.photos.some((p) => (p.objectKey || p.key) === query['photos.objectKey'])
        );
      }
      if (query?.$or) {
        result = result.filter((a) => {
          return query.$or.some((cond) => {
            if (cond['photos.objectKey']) {
              return Array.isArray(a.photos) && a.photos.some((p) => (p.objectKey || p.key) === cond['photos.objectKey']);
            }
            if (cond['photos.key']) {
              return Array.isArray(a.photos) && a.photos.some((p) => (p.objectKey || p.key) === cond['photos.key']);
            }
            if (cond['coverImage.objectKey']) {
              return (a.coverImage?.objectKey || a.coverImage?.key) === cond['coverImage.objectKey'];
            }
            if (cond['coverImage.key']) {
              return (a.coverImage?.objectKey || a.coverImage?.key) === cond['coverImage.key'];
            }
            return false;
          });
        });
      }
      const found = result[0] || null;
      return createMockQuery(found ? attachDocHelpers(found) : null);
    };

    Album.create = async (doc) => {
      const album = new Album({
        ...doc,
        _id: doc._id || new mongoose.Types.ObjectId(),
        photos: doc.photos || [],
        photoCount: (doc.photos || []).length,
        createdAt: new Date(),
        updatedAt: new Date(),
        lastPhotoAddedAt: new Date(),
      });
      attachDocHelpers(album);
      storeAlbums.push(album);
      return album;
    };

    Album.findByIdAndDelete = async (id) => {
      const idx = storeAlbums.findIndex((a) => a._id.toString() === id?.toString());
      if (idx !== -1) {
        const deleted = storeAlbums.splice(idx, 1)[0];
        return deleted;
      }
      return null;
    };

    // Mock Message queries
    Message.find = (query) => {
      let result = [...storeMessages];
      if (query?.deletedAt === null) {
        result = result.filter((m) => !m.deletedAt);
      }
      if (query?.['attachments.objectKey']?.$in) {
        const inKeys = query['attachments.objectKey'].$in;
        result = result.filter((m) =>
          Array.isArray(m.attachments) && m.attachments.some((att) => inKeys.includes(att.objectKey))
        );
      }
      return createMockQuery(result);
    };

    Message.findOne = (query) => {
      let result = [...storeMessages];
      if (query?.deletedAt === null) {
        result = result.filter((m) => !m.deletedAt);
      }
      if (query?.['attachments.objectKey']) {
        const key = query['attachments.objectKey'];
        result = result.filter((m) =>
          Array.isArray(m.attachments) && m.attachments.some((att) => att.objectKey === key)
        );
      }
      return Promise.resolve(result[0] || null);
    };

    // Mock StorageCleanup queries
    StorageCleanup.create = async (doc) => {
      const item = new StorageCleanup({
        ...doc,
        _id: doc._id || new mongoose.Types.ObjectId(),
        status: doc.status || 'pending',
        attempts: doc.attempts || 1,
        maxAttempts: doc.maxAttempts || 5,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      attachDocHelpers(item);
      storeCleanups.push(item);
      return item;
    };

    StorageCleanup.findOne = (query) => {
      let result = [...storeCleanups];
      if (query?.objectKey) {
        result = result.filter((c) => c.objectKey === query.objectKey);
      }
      if (query?.status?.$in) {
        result = result.filter((c) => query.status.$in.includes(c.status));
      }
      const found = result[0] || null;
      return Promise.resolve(found ? attachDocHelpers(found) : null);
    };

    StorageCleanup.find = (query) => {
      let result = [...storeCleanups];
      if (query?.status?.$in) {
        result = result.filter((c) => query.status.$in.includes(c.status));
      }
      if (query?.attempts?.$lt) {
        result = result.filter((c) => c.attempts < query.attempts.$lt);
      }
      result.forEach(attachDocHelpers);
      return createMockQuery(result);
    };

    StorageCleanup.findOneAndUpdate = async (query, update, options) => {
      const now = new Date();
      const candidate = storeCleanups.find((c) => {
        if (c.attempts >= (c.maxAttempts || 5)) return false;
        if (['pending', 'failed'].includes(c.status)) {
          return !c.nextRetryAt || c.nextRetryAt <= now;
        }
        if (c.status === 'processing') {
          return c.leaseExpiresAt && c.leaseExpiresAt <= now;
        }
        return false;
      });

      if (!candidate) return null;

      if (update?.$set) {
        Object.assign(candidate, update.$set);
      }

      attachDocHelpers(candidate);
      return candidate;
    };

    // Mock storage custom signer, checker and album deleter
    storageService.setCustomSigner(async (command, options) => {
      const key = command.input.Key;
      const op = command.constructor.name.includes('Put') ? 'upload' : 'download';
      return `https://mock-b2.backblazeb2.com/${op}?key=${encodeURIComponent(key)}&expires=${options.expiresIn}`;
    });

    storageService.setCustomObjectChecker(async (key) => {
      return !key.includes('non-existent');
    });

    storageService._customAlbumObjectDeleter = async ({ objectKey, albumId }) => {
      deletedB2Objects.push({ objectKey, albumId });
      return true;
    };
  });

  beforeEach(() => {
    storeAlbums = [];
    storeConversations = [];
    storeMessages = [];
    storeCleanups = [];
    deletedB2Objects = [];
    storageService._customAlbumObjectDeleter = async ({ objectKey, albumId }) => {
      deletedB2Objects.push({ objectKey, albumId });
      return true;
    };

    // Default circle conversation where member1 and member2 are members (nonMember is not)
    const circleConv = new Conversation({
      _id: new mongoose.Types.ObjectId('60d0fe4f5311236168a109ff'),
      name: 'Our Circle',
      type: 'group',
      members: [member1._id, member2._id],
    });
    attachDocHelpers(circleConv);
    storeConversations.push(circleConv);
  });

  after(() => {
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
    StorageCleanup.findOne = origCleanupFindOne;
    StorageCleanup.find = origCleanupFind;
    StorageCleanup.findOneAndUpdate = origCleanupFindOneAndUpdate;
    storageService._customAlbumObjectDeleter = null;
  });

  // ------------------------------------------------------------------------
  // 1. Album Management & Security Tests
  // ------------------------------------------------------------------------
  describe('1. Album Creation, Retrieval, and Authorization', () => {
    it('GET /api/v1/gallery/albums should reject unauthenticated requests with 401', async () => {
      const res = await request(app).get('/api/v1/gallery/albums');
      assert.strictEqual(res.statusCode, 401);
      assert.strictEqual(res.body.success, false);
    });

    it('GET /api/v1/gallery/albums should reject non-circle members with 403', async () => {
      const res = await request(app)
        .get('/api/v1/gallery/albums')
        .set('Authorization', `Bearer ${tokenNonMember}`);

      assert.strictEqual(res.statusCode, 403);
      assert.strictEqual(res.body.success, false);
    });

    it('POST /api/v1/gallery/albums should reject album creation with empty name with 400', async () => {
      const res = await request(app)
        .post('/api/v1/gallery/albums')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({ name: '   ', description: 'Empty name test' });

      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
    });

    it('POST /api/v1/gallery/albums should create album for authorized circle member with 201', async () => {
      const res = await request(app)
        .post('/api/v1/gallery/albums')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          name: 'Summer Vacation 2026',
          description: 'Our memories by the beach',
        });

      assert.strictEqual(res.statusCode, 201);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.data.name, 'Summer Vacation 2026');
      assert.strictEqual(res.body.data.description, 'Our memories by the beach');
      assert.strictEqual(res.body.data.photoCount, 0);
      assert.ok(res.body.data._id);
    });

    it('GET /api/v1/gallery/albums should list shared albums for circle members', async () => {
      // Member 1 creates an album
      await request(app)
        .post('/api/v1/gallery/albums')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({ name: 'Road Trip' });

      // Member 2 lists albums
      const res = await request(app)
        .get('/api/v1/gallery/albums')
        .set('Authorization', `Bearer ${tokenMember2}`);

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.data.length, 1);
      assert.strictEqual(res.body.data[0].name, 'Road Trip');
    });

    it('GET /api/v1/gallery/albums/:albumId should return album details', async () => {
      const createRes = await request(app)
        .post('/api/v1/gallery/albums')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({ name: 'Hiking Album', description: 'Mountain trails' });

      const albumId = createRes.body.data._id;

      const res = await request(app)
        .get(`/api/v1/gallery/albums/${albumId}`)
        .set('Authorization', `Bearer ${tokenMember2}`);

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.data.name, 'Hiking Album');
      assert.strictEqual(res.body.data.description, 'Mountain trails');
    });

    it('PATCH /api/v1/gallery/albums/:albumId should update album metadata', async () => {
      const createRes = await request(app)
        .post('/api/v1/gallery/albums')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({ name: 'Old Title', description: 'Old desc' });

      const albumId = createRes.body.data._id;

      const res = await request(app)
        .patch(`/api/v1/gallery/albums/${albumId}`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({ name: 'New Updated Title', description: 'New description' });

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.data.name, 'New Updated Title');
      assert.strictEqual(res.body.data.description, 'New description');
    });

    it('DELETE /api/v1/gallery/albums/:albumId should reject non-creator deletion with 403', async () => {
      const createRes = await request(app)
        .post('/api/v1/gallery/albums')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({ name: 'Private Memories' });

      const albumId = createRes.body.data._id;

      // Member 2 attempts to delete Member 1's album
      const res = await request(app)
        .delete(`/api/v1/gallery/albums/${albumId}`)
        .set('Authorization', `Bearer ${tokenMember2}`);

      assert.strictEqual(res.statusCode, 403);
      assert.strictEqual(res.body.success, false);
      assert.ok(res.body.message.includes('Only the album creator'));
    });

    it('DELETE /api/v1/gallery/albums/:albumId should allow creator to delete album', async () => {
      const createRes = await request(app)
        .post('/api/v1/gallery/albums')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({ name: 'Temporary Album' });

      const albumId = createRes.body.data._id;

      const res = await request(app)
        .delete(`/api/v1/gallery/albums/${albumId}`)
        .set('Authorization', `Bearer ${tokenMember1}`);

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, true);
    });
  });

  // ------------------------------------------------------------------------
  // 2. Photo Operations & Storage Security Tests
  // ------------------------------------------------------------------------
  describe('2. Photos in Albums, Presigning & Storage Validation', () => {
    let testAlbumId;

    beforeEach(async () => {
      const res = await request(app)
        .post('/api/v1/gallery/albums')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({ name: 'Photo Test Album' });

      testAlbumId = res.body.data._id;
    });

    it('POST /api/v1/gallery/uploads/presign should generate presigned upload URL with canonical album key', async () => {
      const res = await request(app)
        .post('/api/v1/gallery/uploads/presign')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          albumId: testAlbumId,
          filename: 'sunset.jpg',
          mimeType: 'image/jpeg',
          size: 1048576,
          mediaType: 'image',
        });

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, true);
      assert.ok(res.body.data.uploadUrl);

      const { objectKey } = res.body.data;
      assert.ok(objectKey.startsWith(`our-circle/albums/${testAlbumId}/`));
      assert.ok(objectKey.startsWith('our-circle/'));
      assert.ok(objectKey.endsWith('.jpg'));
      assert.strictEqual(res.body.data.headers['Content-Type'], 'image/jpeg');
    });

    it('POST /api/v1/gallery/uploads/presign should reject file exceeding 10MB limit with 400', async () => {
      const res = await request(app)
        .post('/api/v1/gallery/uploads/presign')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          albumId: testAlbumId,
          filename: 'huge.jpg',
          mimeType: 'image/jpeg',
          size: 11 * 1024 * 1024,
        });

      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
      const hasSizeError =
        (res.body.message && res.body.message.includes('10MB')) ||
        (Array.isArray(res.body.details) && res.body.details.some((d) => d.message.includes('10MB')));
      assert.ok(hasSizeError);
    });

    it('POST /api/v1/gallery/albums/:albumId/photos should reject cross-album key injection with 403', async () => {
      const foreignKey = 'our-circle/albums/60d0fe4f5311236168a10999/2026/11/stolen.jpg';

      const res = await request(app)
        .post(`/api/v1/gallery/albums/${testAlbumId}/photos`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          photos: [
            {
              objectKey: foreignKey,
              mimeType: 'image/jpeg',
              size: 204800,
            },
          ],
        });

      assert.strictEqual(res.statusCode, 403);
      assert.strictEqual(res.body.success, false);
      assert.ok(res.body.message.includes('does not belong to this album'));
    });

    it('POST /api/v1/gallery/albums/:albumId/photos should reject unuploaded photo with 400', async () => {
      const nonExistentKey = `our-circle/albums/${testAlbumId}/2026/11/non-existent-photo.jpg`;

      const res = await request(app)
        .post(`/api/v1/gallery/albums/${testAlbumId}/photos`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          photos: [
            {
              objectKey: nonExistentKey,
              mimeType: 'image/jpeg',
              size: 204800,
            },
          ],
        });

      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
      assert.ok(res.body.message.includes('not found in storage'));
    });

    it('POST /api/v1/gallery/albums/:albumId/photos should reject 14-byte invalid image stub with 400', async () => {
      const stubKey = `our-circle/albums/${testAlbumId}/2026/11/stub14bytes.png`;
      storageService.setCustomMetadataFetcher(async (key) => {
        if (key === stubKey) {
          return {
            exists: true,
            contentLength: 14, // 14-byte "File not found" stub
            contentType: 'image/png',
            headerBytes: Buffer.from('File not found'),
            etag: 'mock-etag-14',
            lastModified: new Date(),
          };
        }
        return {
          exists: true,
          contentLength: 1024,
          contentType: 'image/jpeg',
          etag: 'mock-etag',
          lastModified: new Date(),
        };
      });

      const res = await request(app)
        .post(`/api/v1/gallery/albums/${testAlbumId}/photos`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          photos: [
            {
              objectKey: stubKey,
              mimeType: 'image/png',
              size: 14,
            },
          ],
        });

      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
      assert.ok(res.body.message.includes('valid image signature') || res.body.message.includes('invalid'));

      storageService.setCustomMetadataFetcher(null);
    });

    it('POST /api/v1/gallery/albums/:albumId/photos should accept valid small 70-byte PNG image with 201', async () => {
      const smallPngKey = `our-circle/albums/${testAlbumId}/2026/11/small70bytes.png`;
      storageService.setCustomMetadataFetcher(async (key) => {
        if (key === smallPngKey) {
          return {
            exists: true,
            contentLength: 70, // 70-byte valid small PNG
            contentType: 'image/png',
            headerBytes: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
            etag: 'mock-etag-70',
            lastModified: new Date(),
          };
        }
        return {
          exists: true,
          contentLength: 1024,
          contentType: 'image/jpeg',
          etag: 'mock-etag',
          lastModified: new Date(),
        };
      });

      const res = await request(app)
        .post(`/api/v1/gallery/albums/${testAlbumId}/photos`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          photos: [
            {
              objectKey: smallPngKey,
              mimeType: 'image/png',
              size: 70,
              filename: 'small_icon.png',
            },
          ],
        });

      assert.strictEqual(res.statusCode, 201);
      assert.strictEqual(res.body.success, true);
      const addedPhoto = res.body.data.photos.find((p) => p.objectKey === smallPngKey);
      assert.strictEqual(addedPhoto.size, 70);

      storageService.setCustomMetadataFetcher(null);
    });

    it('POST /api/v1/gallery/albums/:albumId/photos should reject MIME mismatch (JPEG image declared as image/png) with 400', async () => {
      const mismatchKey = `our-circle/albums/${testAlbumId}/2026/11/mismatch.png`;
      storageService.setCustomMetadataFetcher(async (key) => {
        if (key === mismatchKey) {
          return {
            exists: true,
            contentLength: 2048,
            contentType: 'image/png',
            headerBytes: Buffer.from([0xff, 0xd8, 0xff]), // JPEG header
            etag: 'mock-etag-mismatch',
            lastModified: new Date(),
          };
        }
        return {
          exists: true,
          contentLength: 1024,
          contentType: 'image/jpeg',
          etag: 'mock-etag',
          lastModified: new Date(),
        };
      });

      const res = await request(app)
        .post(`/api/v1/gallery/albums/${testAlbumId}/photos`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          photos: [
            {
              objectKey: mismatchKey,
              mimeType: 'image/png', // Declared PNG, but actual bytes are JPEG
              size: 2048,
              filename: 'mismatch.png',
            },
          ],
        });

      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
      assert.ok(res.body.message.includes('signature mismatch') || res.body.message.includes('mismatch'));

      storageService.setCustomMetadataFetcher(null);
    });

    it('POST /api/v1/gallery/albums/:albumId/photos should reject oversized image exceeding 10MB with 400', async () => {
      const oversizeKey = `our-circle/albums/${testAlbumId}/2026/11/oversize.jpg`;
      storageService.setCustomMetadataFetcher(async (key) => {
        if (key === oversizeKey) {
          return {
            exists: true,
            contentLength: 11 * 1024 * 1024, // 11 MB > 10 MB
            contentType: 'image/jpeg',
            headerBytes: Buffer.from([0xff, 0xd8, 0xff]),
            etag: 'mock-etag-oversize',
            lastModified: new Date(),
          };
        }
        return {
          exists: true,
          contentLength: 1024,
          contentType: 'image/jpeg',
          etag: 'mock-etag',
          lastModified: new Date(),
        };
      });

      const res = await request(app)
        .post(`/api/v1/gallery/albums/${testAlbumId}/photos`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          photos: [
            {
              objectKey: oversizeKey,
              mimeType: 'image/jpeg',
              size: 2048, // Client claimed 2KB, but actual B2 stored object is 11MB!
              filename: 'huge.jpg',
            },
          ],
        });

      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
      assert.ok(res.body.message.includes('exceeds the 10MB limit'));

      storageService.setCustomMetadataFetcher(null);
    });

    it('POST /api/v1/gallery/albums/:albumId/photos should enforce actual B2 byte length from metadata over client size', async () => {
      const photoKey = `our-circle/albums/${testAlbumId}/2026/11/realsize.jpg`;
      const actualB2Bytes = 45678;
      storageService.setCustomMetadataFetcher(async (key) => {
        if (key === photoKey) {
          return {
            exists: true,
            contentLength: actualB2Bytes,
            contentType: 'image/jpeg',
            etag: 'mock-etag-real',
            lastModified: new Date(),
          };
        }
        return {
          exists: true,
          contentLength: 1024,
          contentType: 'image/jpeg',
          etag: 'mock-etag',
          lastModified: new Date(),
        };
      });

      const res = await request(app)
        .post(`/api/v1/gallery/albums/${testAlbumId}/photos`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          photos: [
            {
              objectKey: photoKey,
              mimeType: 'image/jpeg',
              size: 999999, // Client claims different size
              filename: 'real.jpg',
            },
          ],
        });

      assert.strictEqual(res.statusCode, 201);
      assert.strictEqual(res.body.success, true);
      const addedPhoto = res.body.data.photos.find((p) => p.objectKey === photoKey);
      assert.strictEqual(addedPhoto.size, actualB2Bytes);

      storageService.setCustomMetadataFetcher(null);
    });

    it('POST /api/v1/gallery/albums/:albumId/photos should add multiple photos and update photoCount', async () => {
      const photoKey1 = `our-circle/albums/${testAlbumId}/2026/11/photo1.jpg`;
      const photoKey2 = `our-circle/albums/${testAlbumId}/2026/11/photo2.png`;

      const res = await request(app)
        .post(`/api/v1/gallery/albums/${testAlbumId}/photos`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          photos: [
            {
              objectKey: photoKey1,
              mimeType: 'image/jpeg',
              size: 204800,
              filename: 'beach.jpg',
            },
            {
              objectKey: photoKey2,
              mimeType: 'image/png',
              size: 307200,
              filename: 'waves.png',
            },
          ],
        });

      assert.strictEqual(res.statusCode, 201);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.data.photoCount, 2);
      assert.strictEqual(res.body.data.photos.length, 2);
      assert.strictEqual(res.body.data.coverImage.objectKey, photoKey1);
    });

    it('POST /api/v1/gallery/photos/download-url should generate presigned download URL for album photo', async () => {
      const photoKey = `our-circle/albums/${testAlbumId}/2026/11/photo1.jpg`;

      // Add photo to album
      await request(app)
        .post(`/api/v1/gallery/albums/${testAlbumId}/photos`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          photos: [{ objectKey: photoKey, mimeType: 'image/jpeg', size: 1024 }],
        });

      // Member 2 requests download URL
      const res = await request(app)
        .post('/api/v1/gallery/photos/download-url')
        .set('Authorization', `Bearer ${tokenMember2}`)
        .send({
          albumId: testAlbumId,
          objectKey: photoKey,
        });

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, true);
      assert.ok(res.body.data.downloadUrl);
      assert.strictEqual(res.body.data.objectKey, photoKey);
    });

    it('DELETE /api/v1/gallery/albums/:albumId/photos/:photoId should remove photo safely', async () => {
      const photoKey = `our-circle/albums/${testAlbumId}/2026/11/photo1.jpg`;

      const addRes = await request(app)
        .post(`/api/v1/gallery/albums/${testAlbumId}/photos`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          photos: [{ objectKey: photoKey, mimeType: 'image/jpeg', size: 1024 }],
        });

      const photoId = addRes.body.data.photos[0]._id;

      const delRes = await request(app)
        .delete(`/api/v1/gallery/albums/${testAlbumId}/photos/${photoId}`)
        .set('Authorization', `Bearer ${tokenMember1}`);

      assert.strictEqual(delRes.statusCode, 200);
      assert.strictEqual(delRes.body.success, true);

      // Verify photoCount decremented
      const checkRes = await request(app)
        .get(`/api/v1/gallery/albums/${testAlbumId}`)
        .set('Authorization', `Bearer ${tokenMember1}`);

      assert.strictEqual(checkRes.body.data.photoCount, 0);
      assert.strictEqual(checkRes.body.data.photos.length, 0);
    });
  });

  // ------------------------------------------------------------------------
  // 3. Complete Album Management, Cover Updates & B2 Cleanup
  // ------------------------------------------------------------------------
  describe('3. Complete Album Management, Cover Updates & B2 Cleanup', () => {
    let testAlbumId;
    const validSmallPng = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48,
      0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00,
      0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54, 0x78,
      0x9c, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
      0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
    ]);

    beforeEach(async () => {
      const res = await request(app)
        .post('/api/v1/gallery/albums')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({ name: 'Management Test Album', description: 'Original Description' });

      testAlbumId = res.body.data._id;
    });

    // 1. Rename Album
    it('PATCH /api/v1/gallery/albums/:albumId should rename album', async () => {
      const res = await request(app)
        .patch(`/api/v1/gallery/albums/${testAlbumId}`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({ name: 'Renamed Trip Memories' });

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.data.name, 'Renamed Trip Memories');
    });

    // 2. Update Description
    it('PATCH /api/v1/gallery/albums/:albumId should update description', async () => {
      const newDesc = 'A wonderful weekend trip spent by the mountains.';
      const res = await request(app)
        .patch(`/api/v1/gallery/albums/${testAlbumId}`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({ description: newDesc });

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.data.description, newDesc);
    });

    // 3. Change Cover Image
    it('PATCH /api/v1/gallery/albums/:albumId should change cover image with valid B2 metadata', async () => {
      const coverKey = `our-circle/albums/${testAlbumId}/2026/11/new-cover.png`;
      storageService.setCustomObjectChecker(async (key) => ({
        exists: true,
        contentLength: validSmallPng.length,
        contentType: 'image/png',
        bodyPreview: validSmallPng,
      }));

      const res = await request(app)
        .patch(`/api/v1/gallery/albums/${testAlbumId}`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          coverImage: {
            objectKey: coverKey,
            mimeType: 'image/png',
          },
        });

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.data.coverImage.objectKey, coverKey);
      assert.strictEqual(res.body.data.coverImage.mimeType, 'image/png');
    });

    // 4. Remove Cover Image
    it('PATCH /api/v1/gallery/albums/:albumId should remove cover image when coverImage is null', async () => {
      const coverKey = `our-circle/albums/${testAlbumId}/2026/11/cover-to-remove.png`;
      storageService.setCustomObjectChecker(async (key) => ({
        exists: true,
        contentLength: validSmallPng.length,
        contentType: 'image/png',
        bodyPreview: validSmallPng,
      }));

      await request(app)
        .patch(`/api/v1/gallery/albums/${testAlbumId}`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({ coverImage: { objectKey: coverKey, mimeType: 'image/png' } });

      const res = await request(app)
        .patch(`/api/v1/gallery/albums/${testAlbumId}`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({ coverImage: null });

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.data.coverImage.objectKey, null);
    });

    // 5. Set Existing Photo as Album Cover
    it('PATCH /api/v1/gallery/albums/:albumId should set existing photo as cover without uploading duplicate', async () => {
      const photoKey = `our-circle/albums/${testAlbumId}/2026/11/photo-for-cover.png`;
      storageService.setCustomObjectChecker(async (key) => ({
        exists: true,
        contentLength: validSmallPng.length,
        contentType: 'image/png',
        bodyPreview: validSmallPng,
      }));

      // Add photo to album first
      await request(app)
        .post(`/api/v1/gallery/albums/${testAlbumId}/photos`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          photos: [{ objectKey: photoKey, mimeType: 'image/png', size: validSmallPng.length }],
        });

      // Set that existing photo as cover
      const res = await request(app)
        .patch(`/api/v1/gallery/albums/${testAlbumId}`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          coverImage: {
            objectKey: photoKey,
            mimeType: 'image/png',
            isExistingPhoto: true,
          },
        });

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.data.coverImage.objectKey, photoKey);
      assert.strictEqual(res.body.data.photoCount, 1);
      assert.strictEqual(res.body.data.photos.length, 1);
    });

    // 6. Reject Another Album's Object Key
    it('PATCH /api/v1/gallery/albums/:albumId should reject another album\'s object key with 403', async () => {
      const foreignKey = 'our-circle/albums/60d0fe4f5311236168a10999/2026/11/stolen-cover.jpg';

      const res = await request(app)
        .patch(`/api/v1/gallery/albums/${testAlbumId}`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          coverImage: {
            objectKey: foreignKey,
            mimeType: 'image/jpeg',
          },
        });

      assert.strictEqual(res.statusCode, 403);
      assert.strictEqual(res.body.success, false);
      assert.match(res.body.message, /not belong to this album/i);
    });

    // 7. Individual Photo B2 Deletion
    it('DELETE /api/v1/gallery/albums/:albumId/photos/:photoId should invoke deleteAlbumObject and remove photo from B2', async () => {
      const photoKey = `our-circle/albums/${testAlbumId}/2026/11/photo-to-delete.png`;
      storageService.setCustomObjectChecker(async (key) => ({
        exists: true,
        contentLength: validSmallPng.length,
        contentType: 'image/png',
        bodyPreview: validSmallPng,
      }));

      const addRes = await request(app)
        .post(`/api/v1/gallery/albums/${testAlbumId}/photos`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          photos: [{ objectKey: photoKey, mimeType: 'image/png', size: validSmallPng.length }],
        });

      const photoId = addRes.body.data.photos[0]._id;
      deletedB2Objects = [];

      const delRes = await request(app)
        .delete(`/api/v1/gallery/albums/${testAlbumId}/photos/${photoId}`)
        .set('Authorization', `Bearer ${tokenMember1}`);

      assert.strictEqual(delRes.statusCode, 200);
      assert.strictEqual(delRes.body.success, true);

      // Verify B2 deletion was invoked with correct key and albumId
      const b2Del = deletedB2Objects.find((d) => d.objectKey === photoKey);
      assert.ok(b2Del, 'Expected photoKey to be deleted from B2');
      assert.strictEqual(b2Del.albumId, testAlbumId.toString());
    });

    // 8. Album B2 Cleanup
    it('DELETE /api/v1/gallery/albums/:albumId should clean up all unreferenced photo and cover objects in B2', async () => {
      const key1 = `our-circle/albums/${testAlbumId}/2026/11/photo1.png`;
      const key2 = `our-circle/albums/${testAlbumId}/2026/11/photo2.png`;
      const coverKey = `our-circle/albums/${testAlbumId}/2026/11/standalone-cover.png`;

      storageService.setCustomObjectChecker(async (key) => ({
        exists: true,
        contentLength: validSmallPng.length,
        contentType: 'image/png',
        bodyPreview: validSmallPng,
      }));

      // Add photos
      await request(app)
        .post(`/api/v1/gallery/albums/${testAlbumId}/photos`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          photos: [
            { objectKey: key1, mimeType: 'image/png', size: validSmallPng.length },
            { objectKey: key2, mimeType: 'image/png', size: validSmallPng.length },
          ],
        });

      // Set standalone cover
      await request(app)
        .patch(`/api/v1/gallery/albums/${testAlbumId}`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({ coverImage: { objectKey: coverKey, mimeType: 'image/png' } });

      deletedB2Objects = [];

      const delRes = await request(app)
        .delete(`/api/v1/gallery/albums/${testAlbumId}`)
        .set('Authorization', `Bearer ${tokenMember1}`);

      assert.strictEqual(delRes.statusCode, 200);
      assert.strictEqual(delRes.body.success, true);
      assert.strictEqual(delRes.body.data.deletedKeys.length, 3);
      assert.ok(delRes.body.data.deletedKeys.includes(key1));
      assert.ok(delRes.body.data.deletedKeys.includes(key2));
      assert.ok(delRes.body.data.deletedKeys.includes(coverKey));

      // Verify B2 deletions occurred
      const deletedKeysSet = new Set(deletedB2Objects.map((d) => d.objectKey));
      assert.ok(deletedKeysSet.has(key1));
      assert.ok(deletedKeysSet.has(key2));
      assert.ok(deletedKeysSet.has(coverKey));

      // Verify album is removed from store
      const getRes = await request(app)
        .get(`/api/v1/gallery/albums/${testAlbumId}`)
        .set('Authorization', `Bearer ${tokenMember1}`);
      assert.strictEqual(getRes.statusCode, 404);
    });

    // 9. Preserve Objects Referenced Elsewhere
    it('DELETE /api/v1/gallery/albums/:albumId should preserve objects referenced in another album or message', async () => {
      const sharedWithMsgKey = `our-circle/albums/${testAlbumId}/2026/11/shared-with-msg.png`;
      const sharedWithAlbumKey = `our-circle/albums/${testAlbumId}/2026/11/shared-with-album.png`;
      const uniqueKey = `our-circle/albums/${testAlbumId}/2026/11/unique-photo.png`;

      storageService.setCustomObjectChecker(async (key) => ({
        exists: true,
        contentLength: validSmallPng.length,
        contentType: 'image/png',
        bodyPreview: validSmallPng,
      }));

      // Add photos to Album A
      await request(app)
        .post(`/api/v1/gallery/albums/${testAlbumId}/photos`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          photos: [
            { objectKey: sharedWithMsgKey, mimeType: 'image/png', size: validSmallPng.length },
            { objectKey: sharedWithAlbumKey, mimeType: 'image/png', size: validSmallPng.length },
            { objectKey: uniqueKey, mimeType: 'image/png', size: validSmallPng.length },
          ],
        });

      // 1) Reference sharedWithMsgKey in an active chat message
      const activeMsg = new Message({
        _id: new mongoose.Types.ObjectId(),
        conversation: new mongoose.Types.ObjectId('60d0fe4f5311236168a109ff'),
        sender: member1._id,
        messageType: 'media',
        attachments: [
          {
            objectKey: sharedWithMsgKey,
            mimeType: 'image/png',
            size: validSmallPng.length,
          },
        ],
        deletedAt: null,
      });
      storeMessages.push(activeMsg);

      // 2) Reference sharedWithAlbumKey in another album's photos directly
      const albumB = new Album({
        _id: new mongoose.Types.ObjectId(),
        name: 'Album B Sharing Photo',
        createdBy: member1._id,
        photos: [
          {
            _id: new mongoose.Types.ObjectId(),
            objectKey: sharedWithAlbumKey,
            key: sharedWithAlbumKey,
            mimeType: 'image/png',
            size: validSmallPng.length,
            uploadedBy: member1._id,
          },
        ],
        photoCount: 1,
      });
      attachDocHelpers(albumB);
      storeAlbums.push(albumB);

      deletedB2Objects = [];

      // Delete Album A
      const delRes = await request(app)
        .delete(`/api/v1/gallery/albums/${testAlbumId}`)
        .set('Authorization', `Bearer ${tokenMember1}`);

      assert.strictEqual(delRes.statusCode, 200);
      assert.strictEqual(delRes.body.success, true);

      // Verify uniqueKey was deleted, but shared keys were retained
      assert.ok(delRes.body.data.deletedKeys.includes(uniqueKey));
      assert.ok(delRes.body.data.retainedKeys.includes(sharedWithMsgKey));
      assert.ok(delRes.body.data.retainedKeys.includes(sharedWithAlbumKey));

      const deletedKeysSet = new Set(deletedB2Objects.map((d) => d.objectKey));
      assert.ok(deletedKeysSet.has(uniqueKey), 'uniqueKey should be deleted from B2');
      assert.ok(!deletedKeysSet.has(sharedWithMsgKey), 'sharedWithMsgKey must NOT be deleted from B2');
      assert.ok(!deletedKeysSet.has(sharedWithAlbumKey), 'sharedWithAlbumKey must NOT be deleted from B2');
    });

    // 10. Circle Member & Non-Member Permissions
    it('PATCH /api/v1/gallery/albums/:albumId should allow non-creator circle member to update album metadata', async () => {
      // Non-creator member2 updates album name and description
      const patchRes = await request(app)
        .patch(`/api/v1/gallery/albums/${testAlbumId}`)
        .set('Authorization', `Bearer ${tokenMember2}`)
        .send({
          name: 'Updated by Circle Member 2',
          description: 'Collaborative description',
        });

      assert.strictEqual(patchRes.statusCode, 200);
      assert.strictEqual(patchRes.body.success, true);
      assert.strictEqual(patchRes.body.data.name, 'Updated by Circle Member 2');
      assert.strictEqual(patchRes.body.data.description, 'Collaborative description');
    });

    it('DELETE /api/v1/gallery/albums/:albumId should reject non-creator circle member with 403', async () => {
      // Non-creator member2 attempts to delete member1's album
      const delRes = await request(app)
        .delete(`/api/v1/gallery/albums/${testAlbumId}`)
        .set('Authorization', `Bearer ${tokenMember2}`);

      assert.strictEqual(delRes.statusCode, 403);
      assert.strictEqual(delRes.body.success, false);
      assert.match(delRes.body.message, /creator/i);
    });

    it('PATCH and DELETE /api/v1/gallery/albums/:albumId should reject non-circle members with 403', async () => {
      // Non-circle member attempts to edit
      const patchRes = await request(app)
        .patch(`/api/v1/gallery/albums/${testAlbumId}`)
        .set('Authorization', `Bearer ${tokenNonMember}`)
        .send({ name: 'Outsider Name' });

      assert.strictEqual(patchRes.statusCode, 403);
      assert.strictEqual(patchRes.body.success, false);

      // Non-circle member attempts to delete
      const delRes = await request(app)
        .delete(`/api/v1/gallery/albums/${testAlbumId}`)
        .set('Authorization', `Bearer ${tokenNonMember}`);

      assert.strictEqual(delRes.statusCode, 403);
      assert.strictEqual(delRes.body.success, false);
    });

    // 11. Durable B2 Cleanup Recording on Failure
    it('DELETE /api/v1/gallery/albums/:albumId/photos/:photoId should record durable cleanup in StorageCleanup if B2 fails', async () => {
      const failingPhotoKey = `our-circle/albums/${testAlbumId}/2026/11/failing-del-photo.png`;
      storageService.setCustomObjectChecker(async (key) => ({
        exists: true,
        contentLength: validSmallPng.length,
        contentType: 'image/png',
        bodyPreview: validSmallPng,
      }));

      const addRes = await request(app)
        .post(`/api/v1/gallery/albums/${testAlbumId}/photos`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          photos: [{ objectKey: failingPhotoKey, mimeType: 'image/png', size: validSmallPng.length }],
        });

      const photoId = addRes.body.data.photos[0]._id;

      // Force storage deletion to throw error
      storageService._customAlbumObjectDeleter = async () => {
        throw new Error('Simulated B2 storage timeout during photo delete');
      };

      const delRes = await request(app)
        .delete(`/api/v1/gallery/albums/${testAlbumId}/photos/${photoId}`)
        .set('Authorization', `Bearer ${tokenMember1}`);

      assert.strictEqual(delRes.statusCode, 502);
      assert.strictEqual(delRes.body.success, false);

      // Verify a durable cleanup record was persisted
      const cleanupItem = storeCleanups.find((c) => c.objectKey === failingPhotoKey);
      assert.ok(cleanupItem, 'Durable cleanup record must exist for failed photo deletion');
      assert.strictEqual(cleanupItem.source, 'photo_delete');
      assert.strictEqual(cleanupItem.status, 'pending');
      assert.match(cleanupItem.lastError, /Simulated B2 storage timeout/);
    });

    it('DELETE /api/v1/gallery/albums/:albumId should record durable cleanup records in StorageCleanup on partial B2 failure', async () => {
      const goodKey = `our-circle/albums/${testAlbumId}/2026/11/good-photo.png`;
      const failingKey = `our-circle/albums/${testAlbumId}/2026/11/failing-photo.png`;

      storageService.setCustomObjectChecker(async (key) => ({
        exists: true,
        contentLength: validSmallPng.length,
        contentType: 'image/png',
        bodyPreview: validSmallPng,
      }));

      await request(app)
        .post(`/api/v1/gallery/albums/${testAlbumId}/photos`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          photos: [
            { objectKey: goodKey, mimeType: 'image/png', size: validSmallPng.length },
            { objectKey: failingKey, mimeType: 'image/png', size: validSmallPng.length },
          ],
        });

      // Configure mock deleter to throw only on failingKey
      storageService._customAlbumObjectDeleter = async ({ objectKey, albumId }) => {
        if (objectKey === failingKey) {
          throw new Error('Simulated B2 network error');
        }
        deletedB2Objects.push({ objectKey, albumId });
        return true;
      };

      const delRes = await request(app)
        .delete(`/api/v1/gallery/albums/${testAlbumId}`)
        .set('Authorization', `Bearer ${tokenMember1}`);

      assert.strictEqual(delRes.statusCode, 200);
      assert.strictEqual(delRes.body.success, true);
      assert.ok(delRes.body.data.deletedKeys.includes(goodKey));
      assert.strictEqual(delRes.body.data.failedKeys.length, 1);
      assert.strictEqual(delRes.body.data.failedKeys[0].key, failingKey);

      // Verify durable cleanup record was created for the failed key
      const cleanupItem = storeCleanups.find((c) => c.objectKey === failingKey);
      assert.ok(cleanupItem, 'Durable cleanup record must exist for failed album key');
      assert.strictEqual(cleanupItem.source, 'album_delete');
      assert.strictEqual(cleanupItem.status, 'pending');
      assert.match(cleanupItem.lastError, /Simulated B2 network error/);
    });

    // 12. Cleanup Service Retry Queue Processing
    it('cleanupService.retryPendingCleanups should delete unreferenced objects and safely preserve referenced ones', async () => {
      const unrefKey = `our-circle/albums/${testAlbumId}/2026/11/unref-to-delete.png`;
      const refKey = `our-circle/albums/${testAlbumId}/2026/11/ref-to-preserve.png`;

      // 1) Create a pending cleanup item for unreferenced key
      await cleanupService.recordFailedCleanup({
        objectKey: unrefKey,
        albumId: testAlbumId,
        source: 'photo_delete',
        lastError: 'Initial delete failed',
      });

      // 2) Create a pending cleanup item for referenced key, and reference it in an active message
      await cleanupService.recordFailedCleanup({
        objectKey: refKey,
        albumId: testAlbumId,
        source: 'photo_delete',
        lastError: 'Initial delete failed',
      });

      const activeMsg = new Message({
        _id: new mongoose.Types.ObjectId(),
        conversation: new mongoose.Types.ObjectId('60d0fe4f5311236168a109ff'),
        sender: member1._id,
        messageType: 'media',
        attachments: [{ objectKey: refKey, mimeType: 'image/png' }],
        deletedAt: null,
      });
      storeMessages.push(activeMsg);

      deletedB2Objects = [];
      storageService._customAlbumObjectDeleter = async ({ objectKey, albumId }) => {
        deletedB2Objects.push({ objectKey, albumId });
        return true;
      };

      // Set nextRetryAt to past so retryPendingCleanups picks them up
      storeCleanups.forEach((c) => {
        c.nextRetryAt = new Date(Date.now() - 10000);
      });

      const results = await cleanupService.retryPendingCleanups({ limit: 10 });

      assert.strictEqual(results.total, 2);
      assert.ok(results.deleted.includes(unrefKey), 'unrefKey should be deleted');
      assert.ok(results.skipped.includes(refKey), 'refKey should be skipped/preserved');

      // Check B2 deletions
      const deletedKeysSet = new Set(deletedB2Objects.map((d) => d.objectKey));
      assert.ok(deletedKeysSet.has(unrefKey), 'unrefKey must be deleted from B2');
      assert.ok(!deletedKeysSet.has(refKey), 'refKey must NOT be deleted from B2');

      // Verify statuses in storeCleanups
      const unrefItem = storeCleanups.find((c) => c.objectKey === unrefKey);
      assert.strictEqual(unrefItem.status, 'completed');

      const refItem = storeCleanups.find((c) => c.objectKey === refKey);
      assert.strictEqual(refItem.status, 'completed');
      assert.match(refItem.lastError, /preserved safely/i);
    });

    // 13. Cover Replacement Safety (Shared vs Standalone)
    it('Cover replacement should delete unreferenced old cover from B2, but preserve shared old cover', async () => {
      const standaloneCoverKey = `our-circle/albums/${testAlbumId}/2026/11/standalone-cover-1.png`;
      const photoCoverKey = `our-circle/albums/${testAlbumId}/2026/11/photo-cover-2.png`;
      const newCoverKey = `our-circle/albums/${testAlbumId}/2026/11/new-cover-3.png`;

      storageService.setCustomObjectChecker(async (key) => ({
        exists: true,
        contentLength: validSmallPng.length,
        contentType: 'image/png',
        bodyPreview: validSmallPng,
      }));

      // Add photoCoverKey to photos
      await request(app)
        .post(`/api/v1/gallery/albums/${testAlbumId}/photos`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          photos: [{ objectKey: photoCoverKey, mimeType: 'image/png', size: validSmallPng.length }],
        });

      // Case A: Set standalone cover
      await request(app)
        .patch(`/api/v1/gallery/albums/${testAlbumId}`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({ coverImage: { objectKey: standaloneCoverKey, mimeType: 'image/png' } });

      deletedB2Objects = [];

      // Replace standalone cover with photoCoverKey
      await request(app)
        .patch(`/api/v1/gallery/albums/${testAlbumId}`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({ coverImage: { objectKey: photoCoverKey, mimeType: 'image/png', isExistingPhoto: true } });

      // Standalone cover was unreferenced -> should be deleted from B2
      assert.ok(
        deletedB2Objects.some((d) => d.objectKey === standaloneCoverKey),
        'Unreferenced old cover should be deleted from B2'
      );

      deletedB2Objects = [];

      // Case B: Now replace photoCoverKey with newCoverKey
      await request(app)
        .patch(`/api/v1/gallery/albums/${testAlbumId}`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({ coverImage: { objectKey: newCoverKey, mimeType: 'image/png' } });

      // photoCoverKey is still in album.photos! It must NOT be deleted from B2!
      assert.ok(
        !deletedB2Objects.some((d) => d.objectKey === photoCoverKey),
        'Shared old cover still in album.photos must NOT be deleted from B2'
      );
    });

    // 14. Cover Removal Safety
    it('Cover removal (coverImage: null) should delete unreferenced old cover, but preserve cover if referenced in album photos', async () => {
      const standaloneCoverKey = `our-circle/albums/${testAlbumId}/2026/11/standalone-cover-to-remove.png`;
      const photoCoverKey = `our-circle/albums/${testAlbumId}/2026/11/photo-cover-to-remove.png`;

      storageService.setCustomObjectChecker(async (key) => ({
        exists: true,
        contentLength: validSmallPng.length,
        contentType: 'image/png',
        bodyPreview: validSmallPng,
      }));

      // Add photo to album
      await request(app)
        .post(`/api/v1/gallery/albums/${testAlbumId}/photos`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          photos: [{ objectKey: photoCoverKey, mimeType: 'image/png', size: validSmallPng.length }],
        });

      // Case A: Set standalone cover, then remove it
      await request(app)
        .patch(`/api/v1/gallery/albums/${testAlbumId}`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({ coverImage: { objectKey: standaloneCoverKey, mimeType: 'image/png' } });

      deletedB2Objects = [];

      // Remove cover
      const resA = await request(app)
        .patch(`/api/v1/gallery/albums/${testAlbumId}`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({ coverImage: null });

      assert.strictEqual(resA.statusCode, 200);
      assert.strictEqual(resA.body.data.coverImage.objectKey, null);
      assert.ok(
        deletedB2Objects.some((d) => d.objectKey === standaloneCoverKey),
        'Unreferenced standalone cover should be deleted from B2 when removed'
      );

      // Case B: Set photo as cover, then remove cover
      await request(app)
        .patch(`/api/v1/gallery/albums/${testAlbumId}`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({ coverImage: { objectKey: photoCoverKey, mimeType: 'image/png', isExistingPhoto: true } });

      deletedB2Objects = [];

      const resB = await request(app)
        .patch(`/api/v1/gallery/albums/${testAlbumId}`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({ coverImage: null });

      assert.strictEqual(resB.statusCode, 200);
      assert.strictEqual(resB.body.data.coverImage.objectKey, null);
      assert.ok(
        !deletedB2Objects.some((d) => d.objectKey === photoCoverKey),
        'Photo cover still in album.photos must NOT be deleted from B2 when coverImage is set to null'
      );
    });
  });
});
