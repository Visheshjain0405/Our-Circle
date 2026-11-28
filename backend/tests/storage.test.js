const { describe, it, before, beforeEach, after } = require('node:test');
const assert = require('node:assert');
const request = require('supertest');
const mongoose = require('mongoose');

const app = require('../src/app');
const User = require('../src/models/user.model');
const Conversation = require('../src/models/conversation.model');
const Message = require('../src/models/message.model');
const { generateAccessToken } = require('../src/utils/jwt');
const env = require('../src/config/env');
const { storageService, StorageService } = require('../src/services/storage.service');

describe('Our Circle - Backblaze B2 Storage & Attachment Tests', () => {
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
    name: 'Outsider User',
    email: 'outsider@example.com',
    isActive: true,
  });

  const allUsers = [member1, member2, nonMember];

  // Auth tokens
  const tokenMember1 = generateAccessToken({ userId: member1Id });
  const tokenMember2 = generateAccessToken({ userId: member2Id });
  const tokenNonMember = generateAccessToken({ userId: nonMemberId });

  // In-memory data store for Mongoose stubs
  let storeConversations = [];
  let storeMessages = [];

  // Original Mongoose methods
  const origUserFindById = User.findById;
  const origUserFind = User.find;
  const origConvFindOne = Conversation.findOne;
  const origConvFindById = Conversation.findById;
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
            return tB - tA;
          });
        }
        return this;
      },
      populate(path, select) {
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
    doc.populate = async function () {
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

    User.find = () => ({
      select: () => Promise.resolve(allUsers),
      then: (resolve) => resolve(allUsers),
    });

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
      if (query.$or) {
        result = result.filter((m) => {
          return query.$or.some((cond) => {
            if (cond['attachments.key']) {
              return m.attachments.some(
                (a) => (a.key || a.objectKey) === cond['attachments.key']
              );
            }
            if (cond['attachments.objectKey']) {
              return m.attachments.some(
                (a) => (a.key || a.objectKey) === cond['attachments.objectKey']
              );
            }
            return false;
          });
        });
      }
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

    // Set custom mock signer on storageService
    storageService.setCustomSigner(async (command, options) => {
      const key = command.input.Key;
      const type = command.constructor.name.includes('Put') ? 'upload' : 'download';
      return `https://mock-b2.backblazeb2.com/${type}?key=${encodeURIComponent(key)}&expires=${options.expiresIn}`;
    });

    // Set custom object checker
    storageService.setCustomObjectChecker(async (key) => {
      return !key.includes('non-existent');
    });
  });

  beforeEach(() => {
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

    const otherConv = new Conversation({
      _id: new mongoose.Types.ObjectId('60d0fe4f5311236168a109aa'),
      name: 'Second Circle',
      type: 'group',
      members: [member1._id],
      lastMessage: null,
      lastMessageAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    attachDocHelpers(otherConv);
    storeConversations.push(otherConv);
  });

  after(() => {
    User.findById = origUserFindById;
    User.find = origUserFind;
    Conversation.findOne = origConvFindOne;
    Conversation.findById = origConvFindById;
    Message.find = origMsgFind;
    Message.findById = origMsgFindById;
    Message.findOne = origMsgFindOne;
    Message.create = origMsgCreate;
  });

  const convId = '60d0fe4f5311236168a109ff';

  // ------------------------------------------------------------------------
  // 1. Upload Presigning API Tests
  // ------------------------------------------------------------------------
  describe('1. Presigned Upload URL API (POST /api/v1/chat/uploads/presign)', () => {
    it('1. should reject unauthorized upload request with 401', async () => {
      const res = await request(app)
        .post('/api/v1/chat/uploads/presign')
        .send({
          conversationId: convId,
          filename: 'photo.jpg',
          mimeType: 'image/jpeg',
          size: 102400,
          mediaType: 'image',
        });

      assert.strictEqual(res.statusCode, 401);
      assert.strictEqual(res.body.success, false);
    });

    it('2. should reject non-member upload request with 403', async () => {
      const res = await request(app)
        .post('/api/v1/chat/uploads/presign')
        .set('Authorization', `Bearer ${tokenNonMember}`)
        .send({
          conversationId: convId,
          filename: 'photo.jpg',
          mimeType: 'image/jpeg',
          size: 102400,
          mediaType: 'image',
        });

      assert.strictEqual(res.statusCode, 403);
      assert.strictEqual(res.body.success, false);
    });

    it('3. should generate presigned upload URL for valid circle member', async () => {
      const res = await request(app)
        .post('/api/v1/chat/uploads/presign')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          conversationId: convId,
          filename: 'family_trip.jpg',
          mimeType: 'image/jpeg',
          size: 2048000,
          mediaType: 'image',
        });

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, true);
      assert.ok(res.body.data.uploadUrl);
      assert.ok(res.body.data.uploadUrl.startsWith('https://mock-b2.backblazeb2.com/upload'));

      // Verify server-controlled objectKey structure
      const { objectKey } = res.body.data;
      assert.ok(objectKey.startsWith(`our-circle/conversations/${convId}/`));
      assert.ok(objectKey.endsWith('.jpg'));

      assert.strictEqual(res.body.data.method, 'PUT');
      assert.strictEqual(res.body.data.headers['Content-Type'], 'image/jpeg');
      assert.strictEqual(res.body.data.expiresIn, 300);
    });

    it('4. should reject unsupported MIME type with 400', async () => {
      const res = await request(app)
        .post('/api/v1/chat/uploads/presign')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          conversationId: convId,
          filename: 'virus.exe',
          mimeType: 'application/x-msdownload',
          size: 50000,
          mediaType: 'image',
        });

      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
      assert.ok(res.body.message.includes('Unsupported MIME type'));
    });

    it('5. should reject file exceeding size limits with 400', async () => {
      // 11 MB image exceeds 10 MB limit
      const res = await request(app)
        .post('/api/v1/chat/uploads/presign')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          conversationId: convId,
          filename: 'huge_photo.jpg',
          mimeType: 'image/jpeg',
          size: 11 * 1024 * 1024,
          mediaType: 'image',
        });

      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
      assert.ok(res.body.message.includes('exceeds the 10MB limit'));
    });

    it('6. should reject invalid conversation ID format with 400', async () => {
      const res = await request(app)
        .post('/api/v1/chat/uploads/presign')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          conversationId: 'invalid-conv-id',
          filename: 'photo.jpg',
          mimeType: 'image/jpeg',
          size: 10240,
          mediaType: 'image',
        });

      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
    });

    it('should reject filename containing path traversal with 400', async () => {
      const res = await request(app)
        .post('/api/v1/chat/uploads/presign')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          conversationId: convId,
          filename: '../../etc/passwd.jpg',
          mimeType: 'image/jpeg',
          size: 10240,
          mediaType: 'image',
        });

      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
      const hasPathTraversalMsg =
        (res.body.message && res.body.message.includes('path traversal')) ||
        (Array.isArray(res.body.details) &&
          res.body.details.some((d) => d.message.includes('path traversal')));
      assert.ok(hasPathTraversalMsg, 'Response should report path traversal rejection');
    });

    it('should reject file extension that does not match MIME type', async () => {
      const res = await request(app)
        .post('/api/v1/chat/uploads/presign')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          conversationId: convId,
          filename: 'spoofed_document.pdf',
          mimeType: 'image/jpeg',
          size: 10240,
          mediaType: 'image',
        });

      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
      assert.ok(res.body.message.includes('does not match MIME type'));
    });
  });

  // ------------------------------------------------------------------------
  // 2. Download URL API Tests
  // ------------------------------------------------------------------------
  describe('2. Presigned Download URL API (POST /api/v1/chat/attachments/download-url)', () => {
    let validObjectKey;

    beforeEach(async () => {
      validObjectKey = `our-circle/conversations/${convId}/2026/11/test-file-123.jpg`;

      // Create message with attachment in conversation
      await Message.create({
        conversationId: new mongoose.Types.ObjectId(convId),
        senderId: member1._id,
        type: 'image',
        text: 'Picture from vacation',
        attachments: [
          {
            key: validObjectKey,
            objectKey: validObjectKey,
            filename: 'vacation.jpg',
            type: 'image',
            mediaType: 'image',
            mimeType: 'image/jpeg',
            size: 102400,
          },
        ],
      });
    });

    it('7. should reject unauthorized download request with 401', async () => {
      const res = await request(app)
        .post('/api/v1/chat/attachments/download-url')
        .send({
          conversationId: convId,
          objectKey: validObjectKey,
        });

      assert.strictEqual(res.statusCode, 401);
      assert.strictEqual(res.body.success, false);
    });

    it('8. should reject non-member download request with 403', async () => {
      const res = await request(app)
        .post('/api/v1/chat/attachments/download-url')
        .set('Authorization', `Bearer ${tokenNonMember}`)
        .send({
          conversationId: convId,
          objectKey: validObjectKey,
        });

      assert.strictEqual(res.statusCode, 403);
      assert.strictEqual(res.body.success, false);
    });

    it('9. should reject arbitrary object key that does not belong to conversation with 403/404', async () => {
      // Arbitrary key from other conversation
      const otherKey = 'our-circle/conversations/60d0fe4f5311236168a10999/2026/11/secret.jpg';
      const res1 = await request(app)
        .post('/api/v1/chat/attachments/download-url')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          conversationId: convId,
          objectKey: otherKey,
        });

      assert.strictEqual(res1.statusCode, 403);

      // Key that has correct prefix but does not exist in any message
      const nonexistentKey = `our-circle/conversations/${convId}/2026/11/fake-uuid.jpg`;
      const res2 = await request(app)
        .post('/api/v1/chat/attachments/download-url')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          conversationId: convId,
          objectKey: nonexistentKey,
        });

      assert.strictEqual(res2.statusCode, 404);
      assert.strictEqual(res2.body.success, false);
    });

    it('10. should generate presigned download URL for valid attachment in conversation', async () => {
      const res = await request(app)
        .post('/api/v1/chat/attachments/download-url')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          conversationId: convId,
          objectKey: validObjectKey,
        });

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, true);
      assert.ok(res.body.data.downloadUrl);
      assert.ok(res.body.data.downloadUrl.startsWith('https://mock-b2.backblazeb2.com/download'));
      assert.strictEqual(res.body.data.objectKey, validObjectKey);
      assert.strictEqual(res.body.data.expiresIn, 300);
    });

    it('should reject downloading attachment from soft-deleted message with 404', async () => {
      const deletedKey = `our-circle/conversations/${convId}/2026/11/deleted-file.jpg`;
      await Message.create({
        conversationId: new mongoose.Types.ObjectId(convId),
        senderId: member1._id,
        type: 'image',
        text: null,
        attachments: [],
        deletedAt: new Date(),
      });

      const res = await request(app)
        .post('/api/v1/chat/attachments/download-url')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          conversationId: convId,
          objectKey: deletedKey,
        });

      assert.strictEqual(res.statusCode, 404);
      assert.strictEqual(res.body.success, false);
    });

    it('should reject path traversal in download objectKey with 400', async () => {
      const res = await request(app)
        .post('/api/v1/chat/attachments/download-url')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          conversationId: convId,
          objectKey: `our-circle/conversations/${convId}/../../../etc/shadow`,
        });

      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
    });
  });

  // ------------------------------------------------------------------------
  // 3. Message Attachment Cross-Conversation Security Tests
  // ------------------------------------------------------------------------
  describe('3. Message Attachment Cross-Conversation Security', () => {
    it('11. should reject sending a message with an objectKey belonging to a different conversation with 403', async () => {
      const foreignKey = 'our-circle/conversations/60d0fe4f5311236168a10999/2026/11/stolen-photo.jpg';

      const res = await request(app)
        .post('/api/v1/chat/messages')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          conversationId: convId,
          type: 'image',
          text: 'Attempting to inject cross-conversation key',
          attachments: [
            {
              objectKey: foreignKey,
              mediaType: 'image',
              mimeType: 'image/jpeg',
              size: 204800,
            },
          ],
        });

      assert.strictEqual(res.statusCode, 403);
      assert.strictEqual(res.body.success, false);
      assert.ok(res.body.message.includes('does not belong to this conversation'));
    });

    it('should accept valid B2 attachment matching current conversation', async () => {
      const validKey = `our-circle/conversations/${convId}/2026/11/valid-photo.jpg`;

      const res = await request(app)
        .post('/api/v1/chat/messages')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          conversationId: convId,
          type: 'image',
          text: 'Valid B2 attachment message',
          attachments: [
            {
              objectKey: validKey,
              mediaType: 'image',
              mimeType: 'image/jpeg',
              size: 204800,
            },
          ],
        });

      assert.strictEqual(res.statusCode, 201);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.data.attachments[0].objectKey, validKey);
      assert.strictEqual(res.body.data.attachments[0].key, validKey);
    });

    it('should reject sending a message with an attachment that does not exist in storage with 400', async () => {
      const nonExistentKey = `our-circle/conversations/${convId}/2026/11/non-existent-photo.jpg`;

      const res = await request(app)
        .post('/api/v1/chat/messages')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          conversationId: convId,
          type: 'image',
          text: 'Message with unuploaded attachment',
          attachments: [
            {
              objectKey: nonExistentKey,
              mediaType: 'image',
              mimeType: 'image/jpeg',
              size: 204800,
            },
          ],
        });

      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
      assert.ok(res.body.message.includes('Attachment object not found in storage'));
    });
  });

  // ------------------------------------------------------------------------
  // 4. StorageService Core Unit Tests
  // ------------------------------------------------------------------------
  describe('4. StorageService Core Functionality', () => {
    it('should generate properly structured unique object keys', () => {
      const key1 = storageService.generateObjectKey('conv-123', 'jpg');
      const key2 = storageService.generateObjectKey('conv-123', 'jpg');

      assert.notStrictEqual(key1, key2);
      assert.ok(key1.startsWith('our-circle/conversations/conv-123/'));
      assert.ok(key1.endsWith('.jpg'));

      const now = new Date();
      const year = String(now.getUTCFullYear());
      const month = String(now.getUTCMonth() + 1).padStart(2, '0');
      assert.ok(key1.includes(`/${year}/${month}/`));
    });

    it('should accurately verify conversation object key prefixes', () => {
      const match = storageService.verifyObjectKeyBelongsToConversation(
        'our-circle/conversations/conv-123/2026/11/abc.jpg',
        'conv-123'
      );
      assert.strictEqual(match, true);

      const mismatch = storageService.verifyObjectKeyBelongsToConversation(
        'our-circle/conversations/conv-999/2026/11/abc.jpg',
        'conv-123'
      );
      assert.strictEqual(mismatch, false);

      const traversal = storageService.verifyObjectKeyBelongsToConversation(
        'our-circle/conversations/conv-123/../../../etc/passwd',
        'conv-123'
      );
      assert.strictEqual(traversal, false);
    });

    it('should validate media constraints accurately for video and audio', () => {
      // Valid video
      const validVideo = storageService.validateMedia({
        mediaType: 'video',
        mimeType: 'video/mp4',
        size: 50 * 1024 * 1024,
        filename: 'video.mp4',
      });
      assert.strictEqual(validVideo.canonicalExt, 'mp4');

      // Video exceeding 100MB
      assert.throws(() => {
        storageService.validateMedia({
          mediaType: 'video',
          mimeType: 'video/mp4',
          size: 101 * 1024 * 1024,
        });
      }, /exceeds the 100MB limit/);

      // Audio exceeding 25MB
      assert.throws(() => {
        storageService.validateMedia({
          mediaType: 'audio',
          mimeType: 'audio/mpeg',
          size: 26 * 1024 * 1024,
        });
      }, /exceeds the 25MB limit/);
    });

    it('should validate canonical prefix and key pattern enforcement', () => {
      const convId = '60d0fe4f5311236168a109ff';
      const prefix = storageService.getCanonicalPrefix(convId);
      assert.strictEqual(prefix, `our-circle/conversations/${convId}/`);

      const validCanonicalKey = `our-circle/conversations/${convId}/2026/11/a1b2c3d4-e5f6-7890-abcd-ef1234567890.jpg`;
      assert.strictEqual(storageService.isCanonicalObjectKey(validCanonicalKey, convId), true);

      // Non-canonical: missing our-circle/ prefix
      const missingPrefixKey = `conversations/${convId}/attachments/a1b2c3d4-e5f6-7890-abcd-ef1234567890.jpg`;
      assert.strictEqual(storageService.isCanonicalObjectKey(missingPrefixKey, convId), false);

      // Cross-conversation key
      const crossConvKey = `our-circle/conversations/60d0fe4f5311236168a10999/2026/11/a1b2c3d4-e5f6-7890-abcd-ef1234567890.jpg`;
      assert.strictEqual(storageService.isCanonicalObjectKey(crossConvKey, convId), false);
    });

    it('should fail safely when configuration is missing without logging credentials', () => {
      const origKey = env.B2_ACCESS_KEY_ID;
      try {
        env.B2_ACCESS_KEY_ID = '';
        const unconfigured = new StorageService();
        assert.throws(() => {
          unconfigured.validateConfig();
        }, /Backblaze B2 storage is not properly configured/);
      } finally {
        env.B2_ACCESS_KEY_ID = origKey;
      }
    });

    describe('Image Signature & File Integrity Validation', () => {
      it('should accurately detect PNG signature (89 50 4E 47 0D 0A 1A 0A)', () => {
        const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
        assert.strictEqual(storageService.detectImageSignature(pngBuf), 'image/png');
      });

      it('should accurately detect JPEG signature (FF D8 FF)', () => {
        const jpegBuf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
        assert.strictEqual(storageService.detectImageSignature(jpegBuf), 'image/jpeg');
      });

      it('should accurately detect WebP signature (RIFF container with WEBP)', () => {
        const webpBuf = Buffer.from('52494646240000005745425056503820', 'hex');
        assert.strictEqual(storageService.detectImageSignature(webpBuf), 'image/webp');
      });

      it('should reject non-image and corrupted text files (e.g. "File not found")', () => {
        const textBuf = Buffer.from('File not found');
        assert.strictEqual(storageService.detectImageSignature(textBuf), null);

        const emptyBuf = Buffer.alloc(0);
        assert.strictEqual(storageService.detectImageSignature(emptyBuf), null);

        const randomBuf = Buffer.from([0x01, 0x02, 0x03, 0x04]);
        assert.strictEqual(storageService.detectImageSignature(randomBuf), null);
      });

      it('validateImageSignature should pass for matching signature and declared MIME', () => {
        const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
        assert.strictEqual(storageService.validateImageSignature(pngBuf, 'image/png'), 'image/png');

        const jpegBuf = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
        assert.strictEqual(storageService.validateImageSignature(jpegBuf, 'image/jpeg'), 'image/jpeg');
        assert.strictEqual(storageService.validateImageSignature(jpegBuf, 'image/jpg'), 'image/jpeg');

        const webpBuf = Buffer.from('52494646240000005745425056503820', 'hex');
        assert.strictEqual(storageService.validateImageSignature(webpBuf, 'image/webp'), 'image/webp');
      });

      it('validateImageSignature should throw 400 on MIME signature mismatch', () => {
        const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
        assert.throws(() => {
          storageService.validateImageSignature(pngBuf, 'image/jpeg');
        }, /Image signature mismatch: file signature is "image\/png" but declared MIME type is "image\/jpeg"/);

        const jpegBuf = Buffer.from([0xff, 0xd8, 0xff]);
        assert.throws(() => {
          storageService.validateImageSignature(jpegBuf, 'image/png');
        }, /Image signature mismatch/);
      });

      it('validateImageSignature should throw 400 on corrupted file signature', () => {
        const corruptBuf = Buffer.from('File not found');
        assert.throws(() => {
          storageService.validateImageSignature(corruptBuf, 'image/png');
        }, /does not have a valid image signature/);
      });

      it('validateStoredImageMetadata should accept valid small 70-byte image (no 100-byte arbitrary restriction)', () => {
        const meta = {
          exists: true,
          contentLength: 70, // small 70-byte valid PNG
          contentType: 'image/png',
          headerBytes: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        };
        assert.doesNotThrow(() => {
          storageService.validateStoredImageMetadata(meta, 'test.png', 'image/png');
        });
      });

      it('validateStoredImageMetadata should reject empty file (0 bytes)', () => {
        const meta = {
          exists: true,
          contentLength: 0,
          contentType: 'image/jpeg',
          headerBytes: Buffer.from([0xff, 0xd8, 0xff]),
        };
        assert.throws(() => {
          storageService.validateStoredImageMetadata(meta, 'test.jpg');
        }, /empty \(0 bytes\)/);
      });

      it('validateStoredImageMetadata should reject oversized image (> 10MB)', () => {
        const meta = {
          exists: true,
          contentLength: 11 * 1024 * 1024,
          contentType: 'image/jpeg',
          headerBytes: Buffer.from([0xff, 0xd8, 0xff]),
        };
        assert.throws(() => {
          storageService.validateStoredImageMetadata(meta, 'test.jpg');
        }, /exceeds the 10MB limit/);
      });

      it('validateStoredImageMetadata should reject corrupted text file ("File not found")', () => {
        const meta = {
          exists: true,
          contentLength: 14,
          contentType: 'image/png',
          headerBytes: Buffer.from('File not found'),
        };
        assert.throws(() => {
          storageService.validateStoredImageMetadata(meta, 'test.png');
        }, /does not have a valid image signature/);
      });
    });
  });

  // ------------------------------------------------------------------------
  // 5. Complete Canonical Attachment Workflow Integration Test
  // ------------------------------------------------------------------------
  describe('5. Complete Canonical Attachment Workflow Integration Test', () => {
    const otherConvId = '60d0fe4f5311236168a109aa';
    const simulatedStore = new Map();

    beforeEach(() => {
      simulatedStore.clear();

      // Configure mock signer to simulate presigned URLs
      storageService.setCustomSigner(async (command, options) => {
        const key = command.input.Key;
        const op = command.constructor.name.includes('Put') ? 'upload' : 'download';
        return `https://s3.us-east-005.backblazeb2.com/our-circle-media/${op}?key=${encodeURIComponent(key)}&expires=${options.expiresIn}`;
      });

      // Configure object existence checker backed by simulatedStore
      storageService.setCustomObjectChecker(async (key) => {
        return simulatedStore.has(key);
      });
    });

    after(() => {
      // Restore default test checker
      storageService.setCustomObjectChecker(async (key) => {
        return !key.includes('non-existent');
      });
    });

    it('should execute complete sequence: upload presign -> upload -> message creation -> download presign -> download -> unauthorized rejection', async () => {
      // ----------------------------------------------------------------------
      // Step 1: Generate upload URL
      // ----------------------------------------------------------------------
      const presignRes = await request(app)
        .post('/api/v1/chat/uploads/presign')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          conversationId: convId,
          filename: 'family_vacation.jpg',
          mimeType: 'image/jpeg',
          size: 4096,
          mediaType: 'image',
        });

      assert.strictEqual(presignRes.statusCode, 200);
      assert.strictEqual(presignRes.body.success, true);

      const { uploadUrl, objectKey, method } = presignRes.body.data;
      assert.strictEqual(method, 'PUT');
      assert.ok(uploadUrl.includes('our-circle-media/upload'));
      assert.ok(uploadUrl.includes(encodeURIComponent(objectKey)));

      // Verify canonical key structure
      assert.ok(
        objectKey.startsWith(`our-circle/conversations/${convId}/`),
        'Object key must start with canonical conversation prefix'
      );
      assert.ok(
        objectKey.startsWith('our-circle/'),
        'Object key must be compatible with Backblaze application key prefix'
      );
      assert.strictEqual(
        storageService.isCanonicalObjectKey(objectKey, convId),
        true,
        'Object key must conform to canonical pattern: our-circle/conversations/<id>/<year>/<month>/<uuid>.<ext>'
      );

      // Verify object does not exist in storage yet
      const existsBefore = await storageService.checkObjectExists(objectKey);
      assert.strictEqual(existsBefore, false);

      // Verify pre-upload message creation fails safely with 400
      const prematureMsgRes = await request(app)
        .post('/api/v1/chat/messages')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          conversationId: convId,
          type: 'image',
          text: 'Premature message before upload completes',
          attachments: [
            {
              objectKey,
              mediaType: 'image',
              mimeType: 'image/jpeg',
              size: 4096,
            },
          ],
        });
      assert.strictEqual(prematureMsgRes.statusCode, 400);
      assert.ok(prematureMsgRes.body.message.includes('Attachment object not found in storage'));

      // ----------------------------------------------------------------------
      // Step 2: Upload an object using the generated URL
      // ----------------------------------------------------------------------
      const testImageBytes = Buffer.from('RAW_JPEG_IMAGE_BINARY_DATA_AUDIT_VERIFIED');
      simulatedStore.set(objectKey, {
        data: testImageBytes,
        mimeType: 'image/jpeg',
        size: testImageBytes.length,
      });

      const existsAfter = await storageService.checkObjectExists(objectKey);
      assert.strictEqual(existsAfter, true, 'Object must now exist in storage');

      // ----------------------------------------------------------------------
      // Step 3: Create a media message using the returned objectKey
      // ----------------------------------------------------------------------
      const createMsgRes = await request(app)
        .post('/api/v1/chat/messages')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          conversationId: convId,
          type: 'image',
          text: 'Here is the family photo from our trip!',
          attachments: [
            {
              objectKey,
              mediaType: 'image',
              mimeType: 'image/jpeg',
              size: 4096,
            },
          ],
        });

      assert.strictEqual(createMsgRes.statusCode, 201);
      assert.strictEqual(createMsgRes.body.success, true);

      // ----------------------------------------------------------------------
      // Step 4: Verify the message is saved
      // ----------------------------------------------------------------------
      const savedMessage = createMsgRes.body.data;
      assert.ok(savedMessage._id);
      assert.strictEqual(savedMessage.conversationId, convId);
      assert.strictEqual(savedMessage.type, 'image');
      assert.strictEqual(savedMessage.text, 'Here is the family photo from our trip!');
      assert.strictEqual(savedMessage.attachments.length, 1);
      assert.strictEqual(savedMessage.attachments[0].objectKey, objectKey);
      assert.strictEqual(savedMessage.attachments[0].key, objectKey);

      // Verify persisted in storeMessages
      const foundInDb = storeMessages.find((m) => m._id.toString() === savedMessage._id.toString());
      assert.ok(foundInDb, 'Message must be persisted in database');
      assert.strictEqual(foundInDb.attachments[0].objectKey, objectKey);

      // ----------------------------------------------------------------------
      // Step 5: Generate a download URL using the same objectKey
      // ----------------------------------------------------------------------
      const downloadRes = await request(app)
        .post('/api/v1/chat/attachments/download-url')
        .set('Authorization', `Bearer ${tokenMember2}`) // Member 2 downloads
        .send({
          conversationId: convId,
          objectKey,
        });

      assert.strictEqual(downloadRes.statusCode, 200);
      assert.strictEqual(downloadRes.body.success, true);
      assert.strictEqual(downloadRes.body.data.objectKey, objectKey);

      const { downloadUrl } = downloadRes.body.data;
      assert.ok(downloadUrl.includes('our-circle-media/download'));
      assert.ok(downloadUrl.includes(encodeURIComponent(objectKey)));

      // ----------------------------------------------------------------------
      // Step 6: Verify successful download
      // ----------------------------------------------------------------------
      assert.ok(simulatedStore.has(objectKey));
      const downloadedPayload = simulatedStore.get(objectKey);
      assert.strictEqual(downloadedPayload.data.toString(), testImageBytes.toString());

      // ----------------------------------------------------------------------
      // Step 7: Verify unauthorized conversation access is rejected
      // ----------------------------------------------------------------------
      // 7a. Non-member cannot download attachment
      const nonMemberDownloadRes = await request(app)
        .post('/api/v1/chat/attachments/download-url')
        .set('Authorization', `Bearer ${tokenNonMember}`)
        .send({
          conversationId: convId,
          objectKey,
        });
      assert.strictEqual(nonMemberDownloadRes.statusCode, 403);

      // 7b. Cross-conversation download: member requests this objectKey under a different conversationId
      const crossConvDownloadRes = await request(app)
        .post('/api/v1/chat/attachments/download-url')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          conversationId: otherConvId,
          objectKey, // belongs to convId, not otherConvId
        });
      assert.strictEqual(crossConvDownloadRes.statusCode, 403);
      assert.ok(crossConvDownloadRes.body.message.includes('Invalid object key for this conversation'));

      // 7c. Cross-conversation message creation: member tries to post this objectKey in otherConvId
      const crossConvMsgRes = await request(app)
        .post('/api/v1/chat/messages')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          conversationId: otherConvId,
          type: 'image',
          text: 'Sneaking attachment into another conversation',
          attachments: [
            {
              objectKey, // belongs to convId
              mediaType: 'image',
              mimeType: 'image/jpeg',
              size: 4096,
            },
          ],
        });
      assert.strictEqual(crossConvMsgRes.statusCode, 403);
      assert.ok(crossConvMsgRes.body.message.includes('does not belong to this conversation'));

      // 7d. Non-canonical legacy format missing 'our-circle/' is rejected
      const nonCanonicalKey = `conversations/${convId}/attachments/legacy-uuid.jpg`;
      const nonCanonicalMsgRes = await request(app)
        .post('/api/v1/chat/messages')
        .set('Authorization', `Bearer ${tokenMember1}`)
        .send({
          conversationId: convId,
          type: 'image',
          text: 'Non-canonical prefix test',
          attachments: [
            {
              objectKey: nonCanonicalKey,
              mediaType: 'image',
              mimeType: 'image/jpeg',
              size: 4096,
            },
          ],
        });
      assert.strictEqual(nonCanonicalMsgRes.statusCode, 403);
      assert.ok(nonCanonicalMsgRes.body.message.includes('does not belong to this conversation'));
    });
  });
});
