const { describe, it, before, beforeEach, after } = require('node:test');
const assert = require('node:assert');
const request = require('supertest');
const mongoose = require('mongoose');

const app = require('../src/app');
const User = require('../src/models/user.model');
const Notification = require('../src/models/notification.model');
const PushToken = require('../src/models/pushToken.model');
const Conversation = require('../src/models/conversation.model');
const notificationService = require('../src/services/notification.service');
const chatService = require('../src/services/chat.service');
const { generateAccessToken } = require('../src/utils/jwt');
const { emitNotificationToUser } = require('../src/socket/handlers/notification.handler');

describe('Our Circle - Notifications System Backend Tests', () => {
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
    notificationPreferences: {
      pushEnabled: true,
      chatPush: true,
      galleryPush: true,
    },
  });

  const member2 = new User({
    _id: new mongoose.Types.ObjectId(member2Id),
    name: 'Sarah Connor',
    email: 'sarah@example.com',
    isActive: true,
    notificationPreferences: {
      pushEnabled: true,
      chatPush: true,
      galleryPush: true,
    },
  });

  const member3 = new User({
    _id: new mongoose.Types.ObjectId(member3Id),
    name: 'Alex Rivera',
    email: 'alex@example.com',
    isActive: true,
    notificationPreferences: {
      pushEnabled: true,
      chatPush: false, // chat notifications disabled
      galleryPush: true,
    },
  });

  const member4 = new User({
    _id: new mongoose.Types.ObjectId(member4Id),
    name: 'Jordan Taylor',
    email: 'jordan@example.com',
    isActive: true,
    notificationPreferences: {
      pushEnabled: false, // push completely disabled
      chatPush: true,
      galleryPush: true,
    },
  });

  const nonMember = new User({
    _id: new mongoose.Types.ObjectId(nonMemberId),
    name: 'Outsider User',
    email: 'outsider@example.com',
    isActive: true,
  });

  const allUsers = [member1, member2, member3, member4, nonMember];
  allUsers.forEach((u) => {
    u.save = async () => u;
  });

  const tokenMember1 = generateAccessToken({ userId: member1Id });
  const tokenMember2 = generateAccessToken({ userId: member2Id });
  const tokenNonMember = generateAccessToken({ userId: nonMemberId });

  let storeNotifications = [];
  let storePushTokens = [];
  let storeConversations = [];

  const origUserFindById = User.findById;
  const origNotificationFind = Notification.find;
  const origNotificationFindOne = Notification.findOne;
  const origNotificationFindById = Notification.findById;
  const origNotificationCreate = Notification.create;
  const origNotificationCountDocuments = Notification.countDocuments;
  const origNotificationUpdateMany = Notification.updateMany;
  const origNotificationFindOneAndDelete = Notification.findOneAndDelete;

  const origPushTokenFind = PushToken.find;
  const origPushTokenFindOne = PushToken.findOne;
  const origPushTokenFindOneAndUpdate = PushToken.findOneAndUpdate;
  const origPushTokenUpdateMany = PushToken.updateMany;

  const origConvFindOne = Conversation.findOne;

  before(() => {
    // Mock User.findById
    User.findById = (id) => {
      const idStr = id?.toString();
      const u = allUsers.find((user) => user._id.toString() === idStr);
      return {
        select: (fields) => {
          if (!u) return Promise.resolve(null);
          return Promise.resolve(u);
        },
        then: (resolve) => resolve(u || null),
      };
    };

    // Mock Conversation.findOne
    Conversation.findOne = (query) => {
      const conv = storeConversations.find((c) => {
        if (query?.type && c.type !== query.type) return false;
        return true;
      });
      return Promise.resolve(conv || null);
    };

    // Mock Notification.create
    Notification.create = async (docData) => {
      const _id = new mongoose.Types.ObjectId();
      const doc = {
        _id,
        createdAt: new Date(),
        updatedAt: new Date(),
        isRead: false,
        readAt: null,
        metadata: {},
        ...docData,
        populate: async (path, fields) => {
          if (path === 'actorId') {
            const actor = allUsers.find((u) => u._id.toString() === (doc.actorId?._id || doc.actorId)?.toString());
            doc.actorId = actor
              ? { _id: actor._id, name: actor.name, email: actor.email, avatar: actor.avatar }
              : doc.actorId;
          }
          return doc;
        },
        toJSON: () => ({ ...doc }),
        save: async () => doc,
      };
      storeNotifications.push(doc);
      return doc;
    };

    // Mock Notification.find
    Notification.find = (query = {}) => {
      let filtered = storeNotifications.filter((n) => {
        if (query.recipientId && n.recipientId.toString() !== query.recipientId.toString()) return false;
        if (query.createdAt?.$lt) {
          if (new Date(n.createdAt) >= new Date(query.createdAt.$lt)) return false;
        }
        if (query._id?.$lt) {
          if (n._id.toString() >= query._id.$lt.toString()) return false;
        }
        return true;
      });

      return {
        sort: (sortObj) => {
          filtered.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
          return {
            limit: (num) => {
              const res = filtered.slice(0, num).map((item) => ({
                ...item,
                populate: async () => item,
              }));
              return {
                populate: async (path, fields) => {
                  return res.map((r) => {
                    const actor = allUsers.find((u) => u._id.toString() === (r.actorId?._id || r.actorId)?.toString());
                    return {
                      ...r,
                      actorId: actor
                        ? { _id: actor._id, name: actor.name, email: actor.email, avatar: actor.avatar }
                        : r.actorId,
                    };
                  });
                },
                then: (resolve) => resolve(res),
              };
            },
          };
        },
      };
    };

    // Mock Notification.findOne
    Notification.findOne = (query = {}) => {
      const found = storeNotifications.find((n) => {
        if (query._id && n._id.toString() !== query._id.toString()) return false;
        if (query.recipientId && n.recipientId.toString() !== query.recipientId.toString()) return false;
        if (query.deduplicationKey && n.deduplicationKey !== query.deduplicationKey) return false;
        return true;
      });

      if (!found) {
        return {
          populate: async () => null,
          then: (resolve) => resolve(null),
        };
      }

      const doc = {
        ...found,
        save: async () => {
          const idx = storeNotifications.findIndex((item) => item._id.toString() === found._id.toString());
          if (idx !== -1) storeNotifications[idx] = { ...storeNotifications[idx], ...doc };
          return doc;
        },
        populate: async (path, fields) => {
          if (path === 'actorId') {
            const actor = allUsers.find((u) => u._id.toString() === (doc.actorId?._id || doc.actorId)?.toString());
            doc.actorId = actor
              ? { _id: actor._id, name: actor.name, email: actor.email, avatar: actor.avatar }
              : doc.actorId;
          }
          return doc;
        },
        toJSON: function () {
          return { ...this };
        },
      };

      return {
        populate: async (path, fields) => {
          await doc.populate(path, fields);
          return doc;
        },
        then: (resolve) => resolve(doc),
      };
    };

    // Mock Notification.countDocuments
    Notification.countDocuments = async (query = {}) => {
      return storeNotifications.filter((n) => {
        if (query.recipientId && n.recipientId.toString() !== query.recipientId.toString()) return false;
        if (query.isRead !== undefined && n.isRead !== query.isRead) return false;
        return true;
      }).length;
    };

    // Mock Notification.updateMany
    Notification.updateMany = async (query = {}, update = {}) => {
      let count = 0;
      storeNotifications.forEach((n) => {
        if (query.recipientId && n.recipientId.toString() !== query.recipientId.toString()) return;
        if (query.isRead !== undefined && n.isRead !== query.isRead) return;
        if (update.$set) {
          Object.assign(n, update.$set);
          count++;
        }
      });
      return { modifiedCount: count };
    };

    // Mock Notification.findOneAndDelete
    Notification.findOneAndDelete = async (query = {}) => {
      const idx = storeNotifications.findIndex((n) => {
        if (query._id && n._id.toString() !== query._id.toString()) return false;
        if (query.recipientId && n.recipientId.toString() !== query.recipientId.toString()) return false;
        return true;
      });
      if (idx === -1) return null;
      const [removed] = storeNotifications.splice(idx, 1);
      return removed;
    };

    // Mock PushToken methods
    PushToken.find = (query = {}) => {
      const filtered = storePushTokens.filter((t) => {
        if (query.userId && t.userId.toString() !== query.userId.toString()) return false;
        if (query.isActive !== undefined && t.isActive !== query.isActive) return false;
        return true;
      });
      return {
        select: () => Promise.resolve(filtered),
        then: (resolve) => resolve(filtered),
      };
    };

    PushToken.findOneAndUpdate = async (query, update, options) => {
      let found = storePushTokens.find(
        (t) => t.userId.toString() === query.userId.toString() && t.expoPushToken === query.expoPushToken
      );
      if (!found && options?.upsert) {
        found = {
          _id: new mongoose.Types.ObjectId(),
          userId: query.userId,
          expoPushToken: query.expoPushToken,
          isActive: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        storePushTokens.push(found);
      }
      if (found && update.$set) {
        Object.assign(found, update.$set);
      }
      return found;
    };

    PushToken.updateMany = async (query, update) => {
      let count = 0;
      storePushTokens.forEach((t) => {
        if (query.expoPushToken && t.expoPushToken !== query.expoPushToken) return;
        if (query.userId?.$ne && t.userId.toString() === query.userId.$ne.toString()) return;
        if (update.$set) {
          Object.assign(t, update.$set);
          count++;
        }
      });
      return { modifiedCount: count };
    };
  });

  after(() => {
    User.findById = origUserFindById;
    Notification.find = origNotificationFind;
    Notification.findOne = origNotificationFindOne;
    Notification.findById = origNotificationFindById;
    Notification.create = origNotificationCreate;
    Notification.countDocuments = origNotificationCountDocuments;
    Notification.updateMany = origNotificationUpdateMany;
    Notification.findOneAndDelete = origNotificationFindOneAndDelete;

    PushToken.find = origPushTokenFind;
    PushToken.findOne = origPushTokenFindOne;
    PushToken.findOneAndUpdate = origPushTokenFindOneAndUpdate;
    PushToken.updateMany = origPushTokenUpdateMany;

    Conversation.findOne = origConvFindOne;
  });

  beforeEach(() => {
    storeNotifications = [];
    storePushTokens = [];
    storeConversations = [
      {
        _id: new mongoose.Types.ObjectId('60d0fe4f5311236168a109bf'),
        name: 'Our Circle',
        type: 'group',
        members: [member1._id, member2._id, member3._id, member4._id],
        isMember: (uid) =>
          [member1Id, member2Id, member3Id, member4Id].includes(uid?.toString()),
      },
    ];
  });

  // 1. Notification Creation & Actor Exclusion
  it('1. should create notification and exclude actor from circle broadcast', async () => {
    const created = await notificationService.notifyCircleMembers({
      actorId: member1Id,
      type: 'chat_message',
      title: 'New message',
      body: 'Vishesh Jain: Hey friends!',
      entityType: 'message',
      entityId: new mongoose.Types.ObjectId(),
    });

    assert.strictEqual(created.length, 3);
    const recipients = created.map((n) => n.recipientId.toString());
    assert.ok(!recipients.includes(member1Id), 'Actor must be strictly excluded');
    assert.ok(recipients.includes(member2Id));
    assert.ok(recipients.includes(member3Id));
    assert.ok(recipients.includes(member4Id));
  });

  // 2. Direct createNotification rejects self-notification
  it('2. createNotification should return null when recipientId equals actorId', async () => {
    const res = await notificationService.createNotification({
      recipientId: member1Id,
      actorId: member1Id,
      type: 'chat_message',
      title: 'Self message',
      body: 'Test',
      entityType: 'message',
      entityId: new mongoose.Types.ObjectId(),
    });
    assert.strictEqual(res, null);
  });

  // 3. Recipient Privacy: Users only see their own notifications
  it('3. GET /api/v1/notifications should return only authenticated user notifications', async () => {
    // Create one notification for member1 and one for member2
    await notificationService.createNotification({
      recipientId: member1Id,
      actorId: member2Id,
      type: 'chat_message',
      title: 'Message for Member 1',
      body: 'Hello Vishesh',
      entityType: 'message',
      entityId: new mongoose.Types.ObjectId(),
    });

    await notificationService.createNotification({
      recipientId: member2Id,
      actorId: member1Id,
      type: 'chat_message',
      title: 'Message for Member 2',
      body: 'Hello Sarah',
      entityType: 'message',
      entityId: new mongoose.Types.ObjectId(),
    });

    const res1 = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${tokenMember1}`);

    assert.strictEqual(res1.status, 200);
    assert.strictEqual(res1.body.data.length, 1);
    assert.strictEqual(res1.body.data[0].title, 'Message for Member 1');

    const res2 = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${tokenMember2}`);

    assert.strictEqual(res2.status, 200);
    assert.strictEqual(res2.body.data.length, 1);
    assert.strictEqual(res2.body.data[0].title, 'Message for Member 2');
  });

  // 4. Duplicate Prevention with deduplicationKey
  it('4. should prevent duplicate notifications with same deduplicationKey', async () => {
    const key = 'test_dedup_123';
    const first = await notificationService.createNotification({
      recipientId: member1Id,
      actorId: member2Id,
      type: 'album_created',
      title: 'New album created',
      body: 'Album 1',
      entityType: 'album',
      entityId: 'album_123',
      deduplicationKey: key,
    });

    const second = await notificationService.createNotification({
      recipientId: member1Id,
      actorId: member2Id,
      type: 'album_created',
      title: 'New album created',
      body: 'Album 1 Duplicate',
      entityType: 'album',
      entityId: 'album_123',
      deduplicationKey: key,
    });

    assert.strictEqual(storeNotifications.length, 1);
    assert.strictEqual(first._id.toString(), second._id.toString());
  });

  // 5. Unread Count Endpoint
  it('5. GET /api/v1/notifications/unread-count should return accurate unread count', async () => {
    await notificationService.createNotification({
      recipientId: member1Id,
      actorId: member2Id,
      type: 'chat_message',
      title: 'Unread 1',
      body: 'Test 1',
      entityType: 'message',
      entityId: 'msg_1',
    });

    await notificationService.createNotification({
      recipientId: member1Id,
      actorId: member2Id,
      type: 'chat_message',
      title: 'Unread 2',
      body: 'Test 2',
      entityType: 'message',
      entityId: 'msg_2',
    });

    const res = await request(app)
      .get('/api/v1/notifications/unread-count')
      .set('Authorization', `Bearer ${tokenMember1}`);

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.data.unreadCount, 2);
  });

  // 6. Mark specific notification as read
  it('6. PATCH /api/v1/notifications/:id/read should mark notification as read', async () => {
    const notif = await notificationService.createNotification({
      recipientId: member1Id,
      actorId: member2Id,
      type: 'chat_message',
      title: 'To Read',
      body: 'Test',
      entityType: 'message',
      entityId: 'msg_1',
    });

    const res = await request(app)
      .patch(`/api/v1/notifications/${notif._id}/read`)
      .set('Authorization', `Bearer ${tokenMember1}`);

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.data.isRead, true);
    assert.ok(res.body.data.readAt);

    // Verify unread count is now 0
    const count = await notificationService.getUnreadCount(member1Id);
    assert.strictEqual(count, 0);
  });

  // 7. Enforce Ownership on Mark Read: Cannot mark another user's notification as read
  it('7. PATCH /api/v1/notifications/:id/read should reject marking another user notification with 404', async () => {
    const notifForMember2 = await notificationService.createNotification({
      recipientId: member2Id,
      actorId: member1Id,
      type: 'chat_message',
      title: 'For Sarah',
      body: 'Test',
      entityType: 'message',
      entityId: 'msg_1',
    });

    // Member 1 attempts to mark Member 2's notification as read
    const res = await request(app)
      .patch(`/api/v1/notifications/${notifForMember2._id}/read`)
      .set('Authorization', `Bearer ${tokenMember1}`);

    assert.strictEqual(res.status, 404);
  });

  // 8. Mark All As Read
  it('8. PATCH /api/v1/notifications/read-all should mark all user notifications as read', async () => {
    await notificationService.createNotification({
      recipientId: member1Id,
      actorId: member2Id,
      type: 'photos_added',
      title: 'Photos Added',
      body: 'Sarah added 3 photos',
      entityType: 'album',
      entityId: 'album_1',
    });
    await notificationService.createNotification({
      recipientId: member1Id,
      actorId: member3Id,
      type: 'chat_message',
      title: 'New message',
      body: 'Hello',
      entityType: 'message',
      entityId: 'msg_2',
    });

    const res = await request(app)
      .patch('/api/v1/notifications/read-all')
      .set('Authorization', `Bearer ${tokenMember1}`);

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.data.unreadCount, 0);

    const count = await notificationService.getUnreadCount(member1Id);
    assert.strictEqual(count, 0);
  });

  // 9. Delete Notification Ownership
  it('9. DELETE /api/v1/notifications/:id should delete own notification and reject deleting another', async () => {
    const notif1 = await notificationService.createNotification({
      recipientId: member1Id,
      actorId: member2Id,
      type: 'chat_message',
      title: 'Delete me',
      body: 'Test',
      entityType: 'message',
      entityId: 'msg_1',
    });

    const notif2 = await notificationService.createNotification({
      recipientId: member2Id,
      actorId: member1Id,
      type: 'chat_message',
      title: 'Sarah notif',
      body: 'Test',
      entityType: 'message',
      entityId: 'msg_2',
    });

    // Attempt deleting notif2 as member1 -> 404
    const rejectRes = await request(app)
      .delete(`/api/v1/notifications/${notif2._id}`)
      .set('Authorization', `Bearer ${tokenMember1}`);
    assert.strictEqual(rejectRes.status, 404);

    // Deleting own notif1 as member1 -> 200
    const successRes = await request(app)
      .delete(`/api/v1/notifications/${notif1._id}`)
      .set('Authorization', `Bearer ${tokenMember1}`);
    assert.strictEqual(successRes.status, 200);
  });

  // 10. Push Token Registration & Multiple Devices
  it('10. POST /api/v1/notifications/push-token should register and support multiple active tokens', async () => {
    const token1 = 'ExponentPushToken[device_phone_12345]';
    const token2 = 'ExponentPushToken[device_tablet_67890]';

    const res1 = await request(app)
      .post('/api/v1/notifications/push-token')
      .set('Authorization', `Bearer ${tokenMember1}`)
      .send({ expoPushToken: token1, platform: 'ios', deviceId: 'iPhone 15' });

    assert.strictEqual(res1.status, 200);
    assert.strictEqual(res1.body.data.expoPushToken, token1);

    const res2 = await request(app)
      .post('/api/v1/notifications/push-token')
      .set('Authorization', `Bearer ${tokenMember1}`)
      .send({ expoPushToken: token2, platform: 'android', deviceId: 'Pixel 8' });

    assert.strictEqual(res2.status, 200);
    assert.strictEqual(storePushTokens.length, 2);
    assert.strictEqual(storePushTokens.filter((t) => t.isActive).length, 2);
  });

  // 11. Invalid Push Token Handling
  it('11. POST /api/v1/notifications/push-token should reject invalid token format with 400', async () => {
    const res = await request(app)
      .post('/api/v1/notifications/push-token')
      .set('Authorization', `Bearer ${tokenMember1}`)
      .send({ expoPushToken: 'invalid-token-string' });

    assert.strictEqual(res.status, 400);
  });

  // 12. Deactivate Push Token (Logout)
  it('12. DELETE /api/v1/notifications/push-token should deactivate push token', async () => {
    const token = 'ExponentPushToken[device_logout_test]';
    await notificationService.registerPushToken({
      userId: member1Id,
      expoPushToken: token,
      platform: 'ios',
    });

    const res = await request(app)
      .delete('/api/v1/notifications/push-token')
      .set('Authorization', `Bearer ${tokenMember1}`)
      .set('Content-Type', 'application/json')
      .send({ expoPushToken: token });

    assert.strictEqual(res.status, 200);
    const found = storePushTokens.find((t) => t.expoPushToken === token);
    assert.strictEqual(found.isActive, false);
  });

  // 13. Notification Preferences (GET and PATCH)
  it('13. should retrieve and update user notification preferences', async () => {
    const getRes = await request(app)
      .get('/api/v1/notifications/preferences')
      .set('Authorization', `Bearer ${tokenMember1}`);

    assert.strictEqual(getRes.status, 200);
    assert.strictEqual(getRes.body.data.pushEnabled, true);

    const patchRes = await request(app)
      .patch('/api/v1/notifications/preferences')
      .set('Authorization', `Bearer ${tokenMember1}`)
      .send({ pushEnabled: false, chatPush: false });

    assert.strictEqual(patchRes.status, 200);
    assert.strictEqual(patchRes.body.data.pushEnabled, false);
    assert.strictEqual(patchRes.body.data.chatPush, false);
    assert.strictEqual(patchRes.body.data.galleryPush, true);
  });

  // 14. Unauthenticated Rejection (401)
  it('14. should reject unauthenticated requests with 401', async () => {
    const resGet = await request(app).get('/api/v1/notifications');
    assert.strictEqual(resGet.status, 401);

    const resUnread = await request(app).get('/api/v1/notifications/unread-count');
    assert.strictEqual(resUnread.status, 401);

    const resPost = await request(app).post('/api/v1/notifications/push-token');
    assert.strictEqual(resPost.status, 401);
  });

  // 15. Cursor Pagination
  it('15. should correctly paginate notifications with limit and cursor', async () => {
    const baseTime = Date.now();
    for (let i = 0; i < 5; i++) {
      const n = await notificationService.createNotification({
        recipientId: member1Id,
        actorId: member2Id,
        type: 'chat_message',
        title: `Message ${i + 1}`,
        body: `Text ${i + 1}`,
        entityType: 'message',
        entityId: `msg_${i + 1}`,
      });
      n.createdAt = new Date(baseTime + i * 1000);
    }

    const firstPage = await notificationService.getNotifications({
      userId: member1Id,
      limit: 2,
    });

    assert.strictEqual(firstPage.notifications.length, 2);
    assert.strictEqual(firstPage.pagination.hasMore, true);
    assert.ok(firstPage.pagination.nextCursor);

    const secondPage = await notificationService.getNotifications({
      userId: member1Id,
      limit: 2,
      cursor: firstPage.pagination.nextCursor,
    });

    assert.strictEqual(secondPage.notifications.length, 2);
  });

  // 16. Push Notification Failure Does Not Crash or Rollback
  it('16. sendExpoPushNotifications network error should fail safely without throwing', async () => {
    const origFetch = global.fetch;
    global.fetch = async () => {
      throw new Error('Push notification gateway connection timed out');
    };

    try {
      const result = await notificationService.sendExpoPushNotifications([
        {
          to: 'ExponentPushToken[mock_fail_test]',
          title: 'Test',
          body: 'Test',
          data: {},
        },
      ]);
      assert.strictEqual(result.success, false);
      assert.ok(result.error);
    } finally {
      global.fetch = origFetch;
    }
  });

  // 17. Cross-Account Push Token Leakage Prevention
  it('17. should deactivate previous user token when re-registered by another user on a shared device', async () => {
    const sharedToken = 'ExponentPushToken[shared_family_ipad]';

    // Member 1 registers token on the iPad
    await notificationService.registerPushToken({
      userId: member1Id,
      expoPushToken: sharedToken,
      platform: 'ios',
    });

    const m1Initial = storePushTokens.find(
      (t) => t.userId.toString() === member1Id && t.expoPushToken === sharedToken
    );
    assert.strictEqual(m1Initial.isActive, true);

    // Member 2 logs in on the SAME iPad and registers the token
    await notificationService.registerPushToken({
      userId: member2Id,
      expoPushToken: sharedToken,
      platform: 'ios',
    });

    // Verify Member 1's association with this token is now deactivated!
    const m1After = storePushTokens.find(
      (t) => t.userId.toString() === member1Id && t.expoPushToken === sharedToken
    );
    assert.strictEqual(m1After.isActive, false, 'Member 1 token must be deactivated to prevent leak');

    // Member 2 is active
    const m2Current = storePushTokens.find(
      (t) => t.userId.toString() === member2Id && t.expoPushToken === sharedToken
    );
    assert.strictEqual(m2Current.isActive, true);
  });

  // 18. Expo Push Receipts Processing & Invalid Device Deactivation
  it('18. fetchExpoPushReceipts should deactivate tokens reporting DeviceNotRegistered', async () => {
    const deadToken = 'ExponentPushToken[device_uninstalled_app]';
    await notificationService.registerPushToken({
      userId: member1Id,
      expoPushToken: deadToken,
      platform: 'android',
    });

    const ticketId = 'ticket_12345';
    const origFetch = global.fetch;
    global.fetch = async (url) => {
      if (url.includes('/getReceipts')) {
        return {
          ok: true,
          json: async () => ({
            data: {
              [ticketId]: {
                status: 'error',
                message: 'The device cannot receive push notifications',
                details: { error: 'DeviceNotRegistered' },
              },
            },
          }),
        };
      }
      return { ok: true, json: async () => ({}) };
    };

    try {
      await notificationService.fetchExpoPushReceipts([
        { id: ticketId, token: deadToken },
      ]);

      const found = storePushTokens.find((t) => t.expoPushToken === deadToken);
      assert.strictEqual(found.isActive, false, 'Token with DeviceNotRegistered receipt must be deactivated');
    } finally {
      global.fetch = origFetch;
    }
  });

  // 19. Lock Screen Privacy: Safe Description vs In-App Preview
  it('19. should keep chat message descriptions safe on lock screens while preserving previewText in metadata', async () => {
    const notifs = await notificationService.notifyCircleMembers({
      actorId: member1Id,
      type: 'chat_message',
      title: 'New message',
      body: 'Vishesh Jain sent you a message.',
      entityType: 'message',
      entityId: new mongoose.Types.ObjectId(),
      metadata: {
        senderName: 'Vishesh Jain',
        previewText: 'Vishesh Jain: Top secret message',
      },
    });

    assert.ok(notifs.length > 0);
    const notif = notifs[0];

    // Lock screen body is safe and generic
    assert.strictEqual(notif.body, 'Vishesh Jain sent you a message.');
    assert.strictEqual(notif.title, 'New message');

    // In-app previewText is preserved inside metadata
    assert.strictEqual(notif.metadata.previewText, 'Vishesh Jain: Top secret message');
  });
});
