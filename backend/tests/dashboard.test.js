const { describe, it, before, beforeEach, after } = require('node:test');
const assert = require('node:assert');
const request = require('supertest');
const mongoose = require('mongoose');

const app = require('../src/app');
const User = require('../src/models/user.model');
const Conversation = require('../src/models/conversation.model');
const Album = require('../src/models/album.model');
const Message = require('../src/models/message.model');
const { generateAccessToken } = require('../src/utils/jwt');
const { isUserOnline } = require('../src/socket/handlers/presence.handler');

describe('Our Circle - Consolidated Dashboard API Tests', () => {
  const member1Id = '60d0fe4f5311236168a109ca';
  const member2Id = '60d0fe4f5311236168a109cb';
  const member3Id = '60d0fe4f5311236168a109cc';
  const member4Id = '60d0fe4f5311236168a109cd';
  const nonMemberId = '60d0fe4f5311236168a109ce';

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

  const member3 = new User({
    _id: new mongoose.Types.ObjectId(member3Id),
    name: 'Alex Rivera',
    email: 'alex@example.com',
    isActive: true,
  });

  const member4 = new User({
    _id: new mongoose.Types.ObjectId(member4Id),
    name: 'Jordan Taylor',
    email: 'jordan@example.com',
    isActive: true,
  });

  const nonMember = new User({
    _id: new mongoose.Types.ObjectId(nonMemberId),
    name: 'Outsider User',
    email: 'outsider@example.com',
    isActive: true,
  });

  const allUsers = [member1, member2, member3, member4, nonMember];

  const tokenMember1 = generateAccessToken({ userId: member1Id });
  const tokenNonMember = generateAccessToken({ userId: nonMemberId });

  let storeConversations = [];
  let storeAlbums = [];
  let storeMessages = [];

  const origUserFindById = User.findById;
  const origConvFindOne = Conversation.findOne;
  const origConvFindById = Conversation.findById;
  const origAlbumFind = Album.find;
  const origMessageFind = Message.find;
  const origMessageCount = Message.countDocuments;

  function populateUser(uId) {
    const idStr = (uId?._id || uId)?.toString();
    const u = allUsers.find((user) => user._id.toString() === idStr);
    return u ? { _id: u._id, name: u.name, email: u.email, avatar: u.avatar, isActive: u.isActive } : uId;
  }

  function applyPopulate(doc, path) {
    if (!doc) return;
    const targetPath = typeof path === 'object' ? path.path : path;
    if (targetPath === 'members' && Array.isArray(doc.members)) {
      doc.members = doc.members.map((m) => populateUser(m));
      if (doc._doc) doc._doc.members = doc.members;
    }
    if (targetPath === 'createdBy' && doc.createdBy) {
      doc.createdBy = populateUser(doc.createdBy);
      if (doc._doc) doc._doc.createdBy = doc.createdBy;
    }
    if (targetPath === 'senderId' && doc.senderId) {
      doc.senderId = populateUser(doc.senderId);
      if (doc._doc) doc._doc.senderId = doc.senderId;
    }
    if (targetPath === 'photos.uploadedBy' && Array.isArray(doc.photos)) {
      doc.photos.forEach((p) => {
        if (p.uploadedBy) {
          p.uploadedBy = populateUser(p.uploadedBy);
          if (p._doc) p._doc.uploadedBy = p.uploadedBy;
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
    User.findById = (id) => {
      const u = allUsers.find((user) => user._id.toString() === id?.toString());
      return Promise.resolve(u || null);
    };

    Conversation.findOne = (query) => {
      const found = storeConversations.find((c) => c.type === 'group');
      if (!found) return createMockQuery(null);
      const clone = new Conversation(found.toObject ? found.toObject() : found);
      return createMockQuery(attachDocHelpers(clone));
    };

    Conversation.findById = (id) => {
      const found = storeConversations.find((c) => c._id.toString() === id?.toString());
      if (!found) return createMockQuery(null);
      const clone = new Conversation(found.toObject ? found.toObject() : found);
      return createMockQuery(attachDocHelpers(clone));
    };

    Album.find = () => {
      const clones = storeAlbums.map((a) => {
        const clone = new Album(a.toObject ? a.toObject() : a);
        return attachDocHelpers(clone);
      });
      return createMockQuery(clones);
    };

    Message.find = (query) => {
      const clones = storeMessages.map((m) => {
        const clone = new Message(m.toObject ? m.toObject() : m);
        return attachDocHelpers(clone);
      });
      return createMockQuery(clones);
    };

    Message.countDocuments = () => Promise.resolve(storeMessages.length);
  });

  after(() => {
    User.findById = origUserFindById;
    Conversation.findOne = origConvFindOne;
    Conversation.findById = origConvFindById;
    Album.find = origAlbumFind;
    Message.find = origMessageFind;
    Message.countDocuments = origMessageCount;
  });

  beforeEach(() => {
    storeAlbums = [];
    storeMessages = [];
    storeConversations = [];

    const circleConv = new Conversation({
      _id: new mongoose.Types.ObjectId('60d0fe4f5311236168a109ff'),
      name: 'Our Circle',
      type: 'group',
      members: [member1._id, member2._id, member3._id, member4._id],
    });
    attachDocHelpers(circleConv);
    storeConversations.push(circleConv);
  });

  it('should reject unauthenticated request with 401', async () => {
    const res = await request(app).get('/api/v1/dashboard');
    assert.strictEqual(res.statusCode, 401);
  });

  it('should reject non-member request with 403', async () => {
    const res = await request(app)
      .get('/api/v1/dashboard')
      .set('Authorization', `Bearer ${tokenNonMember}`);
    assert.strictEqual(res.statusCode, 403);
  });

  it('should return consolidated dashboard data for authorized member', async () => {
    // Seed real album with photos
    const photoId = new mongoose.Types.ObjectId();
    const album = new Album({
      _id: new mongoose.Types.ObjectId(),
      name: 'Tahoe Trip 2026',
      description: 'Mountain getaway',
      createdBy: member1._id,
      photos: [
        {
          _id: photoId,
          objectKey: 'our-circle/albums/tahoe/p1.jpg',
          filename: 'cabin.jpg',
          mimeType: 'image/jpeg',
          size: 1024,
          uploadedBy: member2._id,
          createdAt: new Date(),
        },
      ],
      createdAt: new Date(),
      lastPhotoAddedAt: new Date(),
    });
    attachDocHelpers(album);
    storeAlbums.push(album);

    // Seed real message
    const msg = new Message({
      _id: new mongoose.Types.ObjectId(),
      conversationId: storeConversations[0]._id,
      senderId: member1._id,
      text: 'Good morning circle! Who is ready for the trip?',
      attachments: [],
      createdAt: new Date(),
    });
    attachDocHelpers(msg);
    storeMessages.push(msg);

    const res = await request(app)
      .get('/api/v1/dashboard')
      .set('Authorization', `Bearer ${tokenMember1}`);

    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.success, true);
    const data = res.body.data;

    // Circle info
    assert.strictEqual(data.circle.name, 'Our Circle');
    assert.strictEqual(data.circle.memberCount, 4);
    assert.strictEqual(data.members.length, 4);

    // Stats
    assert.strictEqual(data.stats.totalAlbums, 1);
    assert.strictEqual(data.stats.totalPhotos, 1);
    assert.strictEqual(data.stats.totalMessages, 1);

    // Recent photos
    assert.strictEqual(data.recentPhotos.length, 1);
    assert.strictEqual(data.recentPhotos[0].albumName, 'Tahoe Trip 2026');
    assert.strictEqual(data.recentPhotos[0].objectKey, 'our-circle/albums/tahoe/p1.jpg');

    // Recent messages
    assert.strictEqual(data.recentMessages.length, 1);
    assert.strictEqual(data.recentMessages[0].text, 'Good morning circle! Who is ready for the trip?');

    // Activities
    assert.ok(data.recentActivities.length >= 1);
  });

  it('should handle empty database gracefully without crashing', async () => {
    storeAlbums = [];
    storeMessages = [];

    const res = await request(app)
      .get('/api/v1/dashboard')
      .set('Authorization', `Bearer ${tokenMember1}`);

    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.success, true);
    const data = res.body.data;

    assert.strictEqual(data.stats.totalAlbums, 0);
    assert.strictEqual(data.stats.totalPhotos, 0);
    assert.strictEqual(data.stats.totalMessages, 0);
    assert.deepStrictEqual(data.recentPhotos, []);
    assert.deepStrictEqual(data.recentMessages, []);
    assert.deepStrictEqual(data.recentActivities, []);
  });
});
