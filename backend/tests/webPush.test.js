const { test, describe, before, after } = require('node:test');
const assert = require('node:assert');
const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../src/app');
const User = require('../src/models/user.model');
const notificationService = require('../src/services/notification.service');
const WebPushSubscription = require('../src/models/webPushSubscription.model');
const { generateAccessToken } = require('../src/utils/jwt');

describe('Web Push & Cookie Authentication Integration Tests', () => {
  const mockUserId = '507f1f77bcf86cd799439011';
  let token;
  let origUserFindById;

  const mockUser = new User({
    _id: new mongoose.Types.ObjectId(mockUserId),
    name: 'Vishesh Jain',
    email: 'vishesh@example.com',
    isActive: true,
  });

  before(() => {
    token = generateAccessToken({ userId: mockUserId });
    origUserFindById = User.findById;
    User.findById = (id) => {
      const idStr = id?.toString();
      if (idStr === mockUserId) {
        return {
          select: () => Promise.resolve(mockUser),
          then: (resolve) => resolve(mockUser),
        };
      }
      return {
        select: () => Promise.resolve(null),
        then: (resolve) => resolve(null),
      };
    };
  });

  after(() => {
    User.findById = origUserFindById;
  });

  test('GET /api/v1/notifications/web-push/vapid-key requires authentication', async () => {
    const res = await request(app).get('/api/v1/notifications/web-push/vapid-key');
    assert.strictEqual(res.status, 401);
  });

  test('GET /api/v1/notifications/web-push/vapid-key returns VAPID public key for authenticated user', async () => {
    const origMethod = notificationService.getVapidPublicKey;
    notificationService.getVapidPublicKey = () => 'test_vapid_public_key_123';

    try {
      const res = await request(app)
        .get('/api/v1/notifications/web-push/vapid-key')
        .set('Authorization', `Bearer ${token}`);

      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.data.publicKey, 'test_vapid_public_key_123');
    } finally {
      notificationService.getVapidPublicKey = origMethod;
    }
  });

  test('notificationService.getVapidPublicKey returns non-empty string', () => {
    const key = notificationService.getVapidPublicKey();
    assert.ok(typeof key === 'string' && key.length > 0);
  });

  test('notificationService.registerWebPushSubscription validates required fields', async () => {
    await assert.rejects(
      async () => {
        await notificationService.registerWebPushSubscription({
          userId: mockUserId,
          endpoint: '',
          keys: { p256dh: 'p', auth: 'a' },
        });
      },
      { message: /Valid push subscription endpoint is required/ }
    );

    await assert.rejects(
      async () => {
        await notificationService.registerWebPushSubscription({
          userId: mockUserId,
          endpoint: 'https://push.example.com/sub/1',
          keys: null,
        });
      },
      { message: /Subscription keys/ }
    );
  });

  test('notificationService.deactivateWebPushSubscription validates endpoint', async () => {
    await assert.rejects(
      async () => {
        await notificationService.deactivateWebPushSubscription({
          userId: mockUserId,
          endpoint: '',
        });
      },
      { message: /endpoint is required/ }
    );
  });
});
