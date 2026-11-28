const { describe, it, before, beforeEach, after } = require('node:test');
const assert = require('node:assert');
const request = require('supertest');
const mongoose = require('mongoose');

const app = require('../src/app');
const User = require('../src/models/user.model');
const Conversation = require('../src/models/conversation.model');
const Message = require('../src/models/message.model');
const { generateAccessToken } = require('../src/utils/jwt');
const {
  sendMessageSchema,
  editMessageSchema,
  attachmentMetadataSchema,
} = require('../src/validators/chat.validator');

describe('Our Circle - Chat Module Backend Tests', () => {
  // Test users
  const member1Id = '60d0fe4f5311236168a109ca';
  const member2Id = '60d0fe4f5311236168a109cb';
  const nonMemberId = '60d0fe4f5311236168a109cc';
  const inactiveUserId = '60d0fe4f5311236168a109cd';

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

  const inactiveUser = new User({
    _id: new mongoose.Types.ObjectId(inactiveUserId),
    name: 'Deactivated User',
    email: 'inactive@example.com',
    isActive: false,
  });

  const allUsers = [member1, member2, nonMember, inactiveUser];

  // Auth tokens
  const tokenMember1 = generateAccessToken({ userId: member1Id });
  const tokenMember2 = generateAccessToken({ userId: member2Id });
  const tokenNonMember = generateAccessToken({ userId: nonMemberId });
  const tokenInactive = generateAccessToken({ userId: inactiveUserId });

  // In-memory data store for Mongoose stubs
  let storeConversations = [];
  let storeMessages = [];

  // Original Mongoose methods
  const origUserFindById = User.findById;
  const origUserFind = User.find;
  const origConvFindOne = Conversation.findOne;
  const origConvFindById = Conversation.findById;
  const origConvCreate = Conversation.create;
  const origConvFindByIdAndUpdate = Conversation.findByIdAndUpdate;
  const origMsgFind = Message.find;
  const origMsgFindById = Message.findById;
  const origMsgFindOne = Message.findOne;
  const origMsgCreate = Message.create;

  function createMockQuery(data) {
    const query = {
      _data: data,
      sort(sortObj) {
        if (Array.isArray(this._data)) {
          this._data.sort((a, b) => {
            const tA = new Date(a.createdAt).getTime();
            const tB = new Date(b.createdAt).getTime();
            return tB - tA; // descending
          });
        }
        return this;
      },
      limit(n) {
        if (Array.isArray(this._data)) {
          this._data = this._data.slice(0, n);
        }
        return this;
      },
      populate(path, select) {
        const populateItem = (doc) => {
          if (!doc) return;
          const targetPath = typeof path === 'object' ? path.path : path;

          if (targetPath === 'members' && Array.isArray(doc.members)) {
            const populatedMembers = doc.members.map((m) => {
              const mId = (m._id || m).toString();
              const u = allUsers.find((user) => user._id.toString() === mId);
              return u
                ? { _id: u._id, name: u.name, email: u.email, avatar: u.avatar, isActive: u.isActive }
                : m;
            });
            if (doc._doc) doc._doc.members = populatedMembers;
            doc.members = populatedMembers;
          }

          if (targetPath === 'senderId') {
            const sId = (doc.senderId?._id || doc.senderId)?.toString();
            const u = allUsers.find((user) => user._id.toString() === sId);
            if (u) {
              const populatedSender = { _id: u._id, name: u.name, email: u.email, avatar: u.avatar };
              if (doc._doc) doc._doc.senderId = populatedSender;
              doc.senderId = populatedSender;
            }
          }

          if (targetPath === 'lastMessage' && doc.lastMessage) {
            const lmId = (doc.lastMessage._id || doc.lastMessage).toString();
            const lm = storeMessages.find((m) => m._id.toString() === lmId);
            if (lm) {
              const sId = (lm.senderId?._id || lm.senderId)?.toString();
              const sender = allUsers.find((u) => u._id.toString() === sId);
              const populatedLastMessage = {
                _id: lm._id,
                text: lm.text,
                type: lm.type,
                senderId: sender ? { _id: sender._id, name: sender.name, avatar: sender.avatar } : lm.senderId,
                createdAt: lm.createdAt,
              };
              if (doc._doc) doc._doc.lastMessage = populatedLastMessage;
              doc.lastMessage = populatedLastMessage;
            }
          }
        };

        if (Array.isArray(this._data)) {
          this._data.forEach(populateItem);
        } else if (this._data) {
          populateItem(this._data);
        }
        return this;
      },
      then(resolve, reject) {
        return Promise.resolve(this._data).then(resolve, reject);
      },
    };
    return query;
  }

  function attachDocHelpers(doc) {
    if (!doc) return doc;
    doc.save = async function () {
      if (typeof this.validate === 'function') {
        await this.validate();
      }
      return this;
    };
    doc.populate = async function (path, select) {
      createMockQuery(this).populate(path, select);
      return this;
    };
    return doc;
  }

  before(() => {
    // Stub User queries
    User.findById = (id) => {
      const u = allUsers.find((user) => user._id.toString() === id?.toString());
      return Promise.resolve(u || null);
    };

    User.find = (criteria) => {
      let filtered = allUsers;
      if (criteria?.isActive) {
        filtered = filtered.filter((u) => u.isActive);
      }
      return {
        select: () => Promise.resolve(filtered),
        then: (resolve) => resolve(filtered),
      };
    };

    // Stub Conversation queries
    Conversation.findOne = (criteria) => {
      let found = null;
      if (criteria?.type === 'group') {
        found = storeConversations.find((c) => c.type === 'group');
      }
      return createMockQuery(found ? attachDocHelpers(found) : null);
    };

    Conversation.findById = (id) => {
      const found = storeConversations.find((c) => c._id.toString() === id?.toString());
      return createMockQuery(found ? attachDocHelpers(found) : null);
    };

    Conversation.create = async (doc) => {
      if (doc.type === 'group') {
        const existing = storeConversations.find((c) => c.type === 'group');
        if (existing) {
          const err = new Error('A group conversation already exists.');
          err.code = 11000;
          err.statusCode = 409;
          throw err;
        }
      }
      const conv = new Conversation({
        ...doc,
        _id: doc._id || new mongoose.Types.ObjectId(),
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      attachDocHelpers(conv);
      storeConversations.push(conv);
      return conv;
    };

    Conversation.findByIdAndUpdate = async (id, update) => {
      const conv = storeConversations.find((c) => c._id.toString() === id.toString());
      if (conv) {
        if (update.lastMessage !== undefined) conv.lastMessage = update.lastMessage;
        if (update.lastMessageAt !== undefined) conv.lastMessageAt = update.lastMessageAt;
      }
      return conv;
    };

    // Stub Message queries
    Message.find = (query) => {
      let result = [...storeMessages];
      if (query.conversationId) {
        result = result.filter(
          (m) => m.conversationId.toString() === query.conversationId.toString()
        );
      }
      if (query.deletedAt === null) {
        result = result.filter((m) => m.deletedAt === null);
      }
      if (query.createdAt && query.createdAt.$lt) {
        const threshold = new Date(query.createdAt.$lt).getTime();
        result = result.filter((m) => new Date(m.createdAt).getTime() < threshold);
      }
      result.forEach(attachDocHelpers);
      return createMockQuery(result);
    };

    Message.findById = (id) => {
      const found = storeMessages.find((m) => m._id.toString() === id?.toString());
      return Promise.resolve(found ? attachDocHelpers(found) : null);
    };

    Message.findOne = (query) => {
      let result = [...storeMessages];
      if (query.conversationId) {
        result = result.filter(
          (m) => m.conversationId.toString() === query.conversationId.toString()
        );
      }
      if (query.deletedAt === null) {
        result = result.filter((m) => m.deletedAt === null);
      }
      result.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      const found = result[0] || null;
      return createMockQuery(found ? attachDocHelpers(found) : null);
    };

    Message.create = async (doc) => {
      const msg = new Message({
        ...doc,
        _id: doc._id || new mongoose.Types.ObjectId(),
        createdAt: doc.createdAt || new Date(),
        updatedAt: doc.updatedAt || new Date(),
        readBy: doc.readBy || [{ userId: doc.senderId, readAt: new Date() }],
        attachments: doc.attachments || [],
      });
      attachDocHelpers(msg);
      storeMessages.push(msg);
      return msg;
    };
  });

  beforeEach(() => {
    // Reset stores and create initial group conversation
    storeConversations = [];
    storeMessages = [];

    const defaultConv = new Conversation({
      _id: new mongoose.Types.ObjectId('60d0fe4f5311236168a109ff'),
      name: 'Our Circle',
      type: 'group',
      members: [member1._id, member2._id],
      lastMessage: null,
      lastMessageAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    attachDocHelpers(defaultConv);
    storeConversations.push(defaultConv);
  });

  after(() => {
    // Restore original methods
    User.findById = origUserFindById;
    User.find = origUserFind;
    Conversation.findOne = origConvFindOne;
    Conversation.findById = origConvFindById;
    Conversation.create = origConvCreate;
    Conversation.findByIdAndUpdate = origConvFindByIdAndUpdate;
    Message.find = origMsgFind;
    Message.findById = origMsgFindById;
    Message.findOne = origMsgFindOne;
    Message.create = origMsgCreate;
  });

  // ----------------------------------------------------
  // 1. Schema, Indexing and Validator Integrity
  // ----------------------------------------------------
  describe('1. Model Schemas & Zod Validators', () => {
    it('Conversation model should define partial unique index on type and index on members', () => {
      const indexes = Conversation.schema.indexes();
      const typeIndex = indexes.find(
        (idx) => idx[0].type === 1 && idx[1]?.unique === true && idx[1]?.partialFilterExpression?.type === 'group'
      );
      assert.ok(typeIndex, 'Partial unique index on type="group" must exist');

      const membersIndex = indexes.find((idx) => idx[0].members === 1);
      assert.ok(membersIndex, 'Index on members must exist');
    });

    it('Message model should define compound index for pagination', () => {
      const indexes = Message.schema.indexes();
      const paginationIndex = indexes.find(
        (idx) => idx[0].conversationId === 1 && idx[0].createdAt === -1
      );
      assert.ok(paginationIndex, 'Compound index on conversationId and createdAt must exist');
    });

    it('Message model should reject empty text for text messages during validation', async () => {
      const msg = new Message({
        conversationId: new mongoose.Types.ObjectId(),
        senderId: member1._id,
        type: 'text',
        text: '   ',
      });
      await assert.rejects(async () => await msg.validate(), /Text message cannot be empty/);
    });

    it('Message model should allow soft-deleted text message with text: null without validation error', async () => {
      const msg = new Message({
        conversationId: new mongoose.Types.ObjectId(),
        senderId: member1._id,
        type: 'text',
        text: null,
        deletedAt: new Date(),
      });
      await assert.doesNotReject(async () => await msg.validate());
    });

    it('Message model should allow soft-deleted media message with empty attachments without validation error', async () => {
      const msg = new Message({
        conversationId: new mongoose.Types.ObjectId(),
        senderId: member1._id,
        type: 'image',
        attachments: [],
        deletedAt: new Date(),
      });
      await assert.doesNotReject(async () => await msg.validate());
    });

    it('Message model toJSON and toObject transforms should redact text and attachments when deletedAt is present', () => {
      const msg = new Message({
        conversationId: new mongoose.Types.ObjectId(),
        senderId: member1._id,
        type: 'text',
        text: 'Secret sensitive message',
        attachments: [
          {
            key: 'media/secret.jpg',
            type: 'image',
            mimeType: 'image/jpeg',
            size: 1024,
          },
        ],
        deletedAt: new Date(),
      });

      const json = msg.toJSON();
      assert.strictEqual(json.text, null);
      assert.deepStrictEqual(json.attachments, []);

      const obj = msg.toObject();
      assert.strictEqual(obj.text, null);
      assert.deepStrictEqual(obj.attachments, []);
    });

    it('Zod validator should reject messages exceeding length limit', () => {
      const longText = 'a'.repeat(5001);
      const res = sendMessageSchema.safeParse({ body: { type: 'text', text: longText } });
      assert.strictEqual(res.success, false);
      assert.ok(res.error.issues.some((i) => i.message.includes('cannot exceed 5000 characters')));
    });

    it('Zod validator should validate attachment metadata correctly', () => {
      const validAttachment = {
        key: 'media/circle-123.jpg',
        type: 'image',
        mimeType: 'image/jpeg',
        size: 204800,
        width: 1920,
        height: 1080,
      };
      assert.strictEqual(attachmentMetadataSchema.safeParse(validAttachment).success, true);

      // Negative size rejected
      const invalidAttachment = { ...validAttachment, size: -10 };
      assert.strictEqual(attachmentMetadataSchema.safeParse(invalidAttachment).success, false);
    });
  });

  // ----------------------------------------------------
  // 2. Authentication & Unauthorized Access Guards
  // ----------------------------------------------------
  describe('2. Authentication & Route Protection', () => {
    it('GET /api/v1/chat/conversation should reject unauthenticated requests with 401', async () => {
      const res = await request(app).get('/api/v1/chat/conversation');
      assert.strictEqual(res.statusCode, 401);
      assert.strictEqual(res.body.success, false);
    });

    it('GET /api/v1/chat/messages should reject unauthenticated requests with 401', async () => {
      const res = await request(app).get('/api/v1/chat/messages');
      assert.strictEqual(res.statusCode, 401);
      assert.strictEqual(res.body.success, false);
    });

    it('POST /api/v1/chat/messages should reject unauthenticated requests with 401', async () => {
      const res = await request(app).post('/api/v1/chat/messages').send({ text: 'Hello' });
      assert.strictEqual(res.statusCode, 401);
      assert.strictEqual(res.body.success, false);
    });

    it('PATCH /api/v1/chat/messages/:id should reject unauthenticated requests with 401', async () => {
      const fakeId = new mongoose.Types.ObjectId().toString();
      const res = await request(app).patch(`/api/v1/chat/messages/${fakeId}`).send({ text: 'Edit' });
      assert.strictEqual(res.statusCode, 401);
      assert.strictEqual(res.body.success, false);
    });

    it('DELETE /api/v1/chat/messages/:id should reject unauthenticated requests with 401', async () => {
      const fakeId = new mongoose.Types.ObjectId().toString();
      const res = await request(app).delete(`/api/v1/chat/messages/${fakeId}`);
      assert.strictEqual(res.statusCode, 401);
      assert.strictEqual(res.body.success, false);
    });

    it('POST /api/v1/chat/messages/:id/read should reject unauthenticated requests with 401', async () => {
      const fakeId = new mongoose.Types.ObjectId().toString();
      const res = await request(app).post(`/api/v1/chat/messages/${fakeId}/read`);
      assert.strictEqual(res.statusCode, 401);
      assert.strictEqual(res.body.success, false);
    });

    it('should reject deactivated user with 403', async () => {
      const res = await request(app)
        .get('/api/v1/chat/conversation')
        .set('Authorization', `Bearer ${tokenInactive}`);
      assert.strictEqual(res.statusCode, 403);
      assert.ok(res.body.message.includes('deactivated'));
    });
  });

  // ----------------------------------------------------
  // 3. Conversation Management & Non-Member Access
  // ----------------------------------------------------
  describe('3. Conversation Retrieval, Creation & Membership', () => {
    it('GET /api/v1/chat/conversation should return circle conversation for member', async () => {
      const res = await request(app)
        .get('/api/v1/chat/conversation')
        .set('Authorization', `Bearer ${tokenMember1}`);

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.data.name, 'Our Circle');
      assert.strictEqual(res.body.data.type, 'group');
      assert.ok(Array.isArray(res.body.data.members));
    });

    it('GET /api/v1/chat/conversation should reject non-members with 403', async () => {
      const res = await request(app)
        .get('/api/v1/chat/conversation')
        .set('Authorization', `Bearer ${tokenNonMember}`);

      assert.strictEqual(res.statusCode, 403);
      assert.strictEqual(res.body.success, false);
      assert.ok(res.body.message.includes('Access denied'));
    });

    it('POST /api/v1/chat/conversation should reject duplicate group conversation with 409', async () => {
      const res = await request(app)
        .post('/api/v1/chat/conversation')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({ name: 'Duplicate Circle' });

      assert.strictEqual(res.statusCode, 409);
      assert.strictEqual(res.body.success, false);
      assert.ok(res.body.message.includes('already exists'));
    });
  });

  // ----------------------------------------------------
  // 4. Message Creation, Validation & Database Consistency
  // ----------------------------------------------------
  describe('4. Message Sending & Consistency', () => {
    it('POST /api/v1/chat/messages should send text message and update conversation lastMessage', async () => {
      const res = await request(app)
        .post('/api/v1/chat/messages')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          type: 'text',
          text: 'Hello circle friends!',
          senderId: 'hacked-sender-id', // Must be ignored
        });

      assert.strictEqual(res.statusCode, 201);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.data.text, 'Hello circle friends!');
      assert.strictEqual(res.body.data.type, 'text');
      // Verify senderId is derived exclusively from token
      const actualSenderId = res.body.data.senderId?._id
        ? res.body.data.senderId._id.toString()
        : res.body.data.senderId?.toString();
      assert.strictEqual(actualSenderId, member1Id);

      // Verify conversation consistency
      const conv = storeConversations[0];
      assert.strictEqual(conv.lastMessage.toString(), res.body.data._id.toString());
      assert.ok(conv.lastMessageAt);
    });

    it('POST /api/v1/chat/messages should reject empty text messages with 400', async () => {
      const res = await request(app)
        .post('/api/v1/chat/messages')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({ type: 'text', text: '   ' });

      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
    });

    it('POST /api/v1/chat/messages should reject media message without attachments with 400', async () => {
      const res = await request(app)
        .post('/api/v1/chat/messages')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({ type: 'image', attachments: [] });

      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
    });

    it('POST /api/v1/chat/messages should reject invalid attachment metadata with 400', async () => {
      const res = await request(app)
        .post('/api/v1/chat/messages')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          type: 'image',
          attachments: [
            {
              key: 'key-123',
              type: 'image',
              // missing mimeType
              size: -100, // invalid negative size
            },
          ],
        });

      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
    });

    it('POST /api/v1/chat/messages should send valid image message with attachment metadata', async () => {
      const res = await request(app)
        .post('/api/v1/chat/messages')
        .set('Authorization', `Bearer ${tokenMember2}`)
        .send({
          type: 'image',
          text: 'Trip photo',
          attachments: [
            {
              key: 'images/trip1.jpg',
              type: 'image',
              mimeType: 'image/jpeg',
              size: 1048576,
              width: 1280,
              height: 720,
            },
          ],
        });

      assert.strictEqual(res.statusCode, 201);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.data.attachments.length, 1);
      assert.strictEqual(res.body.data.attachments[0].key, 'images/trip1.jpg');
    });

    it('POST /api/v1/chat/messages should reject non-member sending messages with 403', async () => {
      const res = await request(app)
        .post('/api/v1/chat/messages')
        .set('Authorization', `Bearer ${tokenNonMember}`)
        .send({ type: 'text', text: 'Sneaking in' });

      assert.strictEqual(res.statusCode, 403);
      assert.strictEqual(res.body.success, false);
    });
  });

  // ----------------------------------------------------
  // 5. Message History & Cursor-Based Pagination
  // ----------------------------------------------------
  describe('5. Message History & Cursor Pagination', () => {
    beforeEach(async () => {
      // Seed 35 messages
      const baseTime = Date.now() - 35 * 60 * 1000;
      for (let i = 1; i <= 35; i++) {
        await Message.create({
          conversationId: storeConversations[0]._id,
          senderId: i % 2 === 0 ? member1._id : member2._id,
          type: 'text',
          text: `Message number ${i}`,
          createdAt: new Date(baseTime + i * 60 * 1000),
        });
      }
    });

    it('GET /api/v1/chat/messages should return paginated messages in chronological order with hasMore and nextCursor', async () => {
      const res = await request(app)
        .get('/api/v1/chat/messages?limit=10')
        .set('Authorization', `Bearer ${tokenMember1}`);

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.data.length, 10);
      assert.strictEqual(res.body.pagination.hasMore, true);
      assert.ok(res.body.pagination.nextCursor);

      // Verify chronological order (oldest to newest within this batch)
      const first = new Date(res.body.data[0].createdAt).getTime();
      const last = new Date(res.body.data[res.body.data.length - 1].createdAt).getTime();
      assert.ok(first < last, 'Batch must be in chronological order');

      // Now fetch next older page using cursor
      const nextRes = await request(app)
        .get(`/api/v1/chat/messages?limit=10&cursor=${encodeURIComponent(res.body.pagination.nextCursor)}`)
        .set('Authorization', `Bearer ${tokenMember1}`);

      assert.strictEqual(nextRes.statusCode, 200);
      assert.strictEqual(nextRes.body.data.length, 10);
      assert.strictEqual(nextRes.body.pagination.hasMore, true);

      // The next page messages must be older than the first message of previous batch
      const nextBatchLast = new Date(nextRes.body.data[nextRes.body.data.length - 1].createdAt).getTime();
      assert.ok(nextBatchLast < first);
    });

    it('GET /api/v1/chat/messages should reject invalid limit with 400', async () => {
      const res = await request(app)
        .get('/api/v1/chat/messages?limit=101')
        .set('Authorization', `Bearer ${tokenMember1}`);

      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
    });

    it('GET /api/v1/chat/messages should reject non-members with 403', async () => {
      const res = await request(app)
        .get('/api/v1/chat/messages')
        .set('Authorization', `Bearer ${tokenNonMember}`);

      assert.strictEqual(res.statusCode, 403);
      assert.strictEqual(res.body.success, false);
    });
  });

  // ----------------------------------------------------
  // 6. Message Editing, Deletion & Permissions
  // ----------------------------------------------------
  describe('6. Message Editing & Deletion Ownership', () => {
    let testMsgId;

    beforeEach(async () => {
      const msg = await Message.create({
        conversationId: storeConversations[0]._id,
        senderId: member1._id,
        type: 'text',
        text: 'Original message text',
      });
      testMsgId = msg._id.toString();
    });

    it('PATCH /api/v1/chat/messages/:id should allow sender to edit own message', async () => {
      const res = await request(app)
        .patch(`/api/v1/chat/messages/${testMsgId}`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({ text: 'Updated message text' });

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.data.text, 'Updated message text');
      assert.ok(res.body.data.editedAt);
    });

    it('PATCH /api/v1/chat/messages/:id should reject editing another member message with 403', async () => {
      const res = await request(app)
        .patch(`/api/v1/chat/messages/${testMsgId}`)
        .set('Authorization', `Bearer ${tokenMember2}`) // Member 2 is not sender
        .send({ text: 'Attempted unauthorized edit' });

      assert.strictEqual(res.statusCode, 403);
      assert.strictEqual(res.body.success, false);
      assert.ok(res.body.message.includes('only edit your own messages'));
    });

    it('PATCH /api/v1/chat/messages/:id should reject empty text edit with 400', async () => {
      const res = await request(app)
        .patch(`/api/v1/chat/messages/${testMsgId}`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({ text: '   ' });

      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
    });

    it('DELETE /api/v1/chat/messages/:id should allow sender to delete own message', async () => {
      const res = await request(app)
        .delete(`/api/v1/chat/messages/${testMsgId}`)
        .set('Authorization', `Bearer ${tokenMember1}`);

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, true);
      assert.ok(res.body.data.deletedAt);

      // Verify soft delete in store
      const msg = storeMessages.find((m) => m._id.toString() === testMsgId);
      assert.ok(msg.deletedAt);
      assert.strictEqual(msg.text, null);
    });

    it('DELETE /api/v1/chat/messages/:id should reject deleting another member message with 403', async () => {
      const res = await request(app)
        .delete(`/api/v1/chat/messages/${testMsgId}`)
        .set('Authorization', `Bearer ${tokenMember2}`);

      assert.strictEqual(res.statusCode, 403);
      assert.strictEqual(res.body.success, false);
      assert.ok(res.body.message.includes('only delete your own messages'));
    });

    it('DELETE /api/v1/chat/messages/:id should update conversation lastMessage when deleted message was lastMessage', async () => {
      // Create older message
      const msg1 = await Message.create({
        conversationId: storeConversations[0]._id,
        senderId: member2._id,
        type: 'text',
        text: 'Previous message',
        createdAt: new Date(Date.now() - 5000),
      });

      // Update conversation lastMessage to point to testMsgId
      storeConversations[0].lastMessage = new mongoose.Types.ObjectId(testMsgId);
      storeConversations[0].lastMessageAt = new Date();

      const res = await request(app)
        .delete(`/api/v1/chat/messages/${testMsgId}`)
        .set('Authorization', `Bearer ${tokenMember1}`);

      assert.strictEqual(res.statusCode, 200);

      // Verify conversation lastMessage updated to msg1
      assert.strictEqual(storeConversations[0].lastMessage.toString(), msg1._id.toString());
    });

    it('DELETE /api/v1/chat/messages/:id should reject already deleted message with 404', async () => {
      // First delete succeeds
      await request(app)
        .delete(`/api/v1/chat/messages/${testMsgId}`)
        .set('Authorization', `Bearer ${tokenMember1}`);

      // Second delete returns 404
      const res = await request(app)
        .delete(`/api/v1/chat/messages/${testMsgId}`)
        .set('Authorization', `Bearer ${tokenMember1}`);

      assert.strictEqual(res.statusCode, 404);
      assert.strictEqual(res.body.success, false);
      assert.ok(res.body.message.includes('Message not found'));
    });

    it('PATCH /api/v1/chat/messages/:id should reject editing an already deleted message with 404', async () => {
      // Delete first
      await request(app)
        .delete(`/api/v1/chat/messages/${testMsgId}`)
        .set('Authorization', `Bearer ${tokenMember1}`);

      // Try editing deleted message
      const res = await request(app)
        .patch(`/api/v1/chat/messages/${testMsgId}`)
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({ text: 'Trying to resurrect message' });

      assert.strictEqual(res.statusCode, 404);
      assert.strictEqual(res.body.success, false);
      assert.ok(res.body.message.includes('Message not found'));
    });

    it('POST /api/v1/chat/messages/:id/read should reject marking an already deleted message as read with 404', async () => {
      // Delete first
      await request(app)
        .delete(`/api/v1/chat/messages/${testMsgId}`)
        .set('Authorization', `Bearer ${tokenMember1}`);

      // Try marking as read
      const res = await request(app)
        .post(`/api/v1/chat/messages/${testMsgId}/read`)
        .set('Authorization', `Bearer ${tokenMember2}`);

      assert.strictEqual(res.statusCode, 404);
      assert.strictEqual(res.body.success, false);
      assert.ok(res.body.message.includes('Message not found'));
    });
  });

  // ----------------------------------------------------
  // 7. Read Receipts
  // ----------------------------------------------------
  describe('7. Read Receipts', () => {
    let testMsgId;

    beforeEach(async () => {
      const msg = await Message.create({
        conversationId: storeConversations[0]._id,
        senderId: member1._id,
        type: 'text',
        text: 'Read receipt test message',
        readBy: [{ userId: member1._id, readAt: new Date() }],
      });
      testMsgId = msg._id.toString();
    });

    it('POST /api/v1/chat/messages/:id/read should add reader to readBy array', async () => {
      const res = await request(app)
        .post(`/api/v1/chat/messages/${testMsgId}/read`)
        .set('Authorization', `Bearer ${tokenMember2}`);

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, true);

      const msg = storeMessages.find((m) => m._id.toString() === testMsgId);
      const member2Read = msg.readBy.find((r) => r.userId.toString() === member2Id);
      assert.ok(member2Read);
      assert.ok(member2Read.readAt);
    });

    it('POST /api/v1/chat/messages/:id/read should be idempotent for already read user', async () => {
      // First read
      await request(app)
        .post(`/api/v1/chat/messages/${testMsgId}/read`)
        .set('Authorization', `Bearer ${tokenMember2}`);

      // Second read
      const res2 = await request(app)
        .post(`/api/v1/chat/messages/${testMsgId}/read`)
        .set('Authorization', `Bearer ${tokenMember2}`);

      assert.strictEqual(res2.statusCode, 200);
      const msg = storeMessages.find((m) => m._id.toString() === testMsgId);
      const readsForMember2 = msg.readBy.filter((r) => r.userId.toString() === member2Id);
      assert.strictEqual(readsForMember2.length, 1);
    });

    it('POST /api/v1/chat/messages/:id/read should reject non-members with 403', async () => {
      const res = await request(app)
        .post(`/api/v1/chat/messages/${testMsgId}/read`)
        .set('Authorization', `Bearer ${tokenNonMember}`);

      assert.strictEqual(res.statusCode, 403);
      assert.strictEqual(res.body.success, false);
    });
  });
});
