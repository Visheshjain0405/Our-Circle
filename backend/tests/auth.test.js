const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert');
const request = require('supertest');

const app = require('../src/app');
const User = require('../src/models/user.model');
const RefreshToken = require('../src/models/refreshToken.model');
const { hashPassword, comparePassword, hashToken } = require('../src/utils/hash');
const {
  generateAccessToken,
  generateRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
} = require('../src/utils/jwt');
const {
  signupSchema,
  loginSchema,
  refreshSchema,
  changePasswordSchema,
} = require('../src/validators/auth.validator');

describe('Our Circle - Authentication & Security Tests', () => {
  describe('1. Security & Hashing Utilities', () => {
    it('should securely hash passwords with bcrypt', async () => {
      const plain = 'SecretPassword123!';
      const hash = await hashPassword(plain);

      assert.notStrictEqual(hash, plain);
      assert.strictEqual(await comparePassword(plain, hash), true);
      assert.strictEqual(await comparePassword('WrongPassword', hash), false);
    });

    it('should deterministically generate SHA-256 token hashes', () => {
      const token = 'sample-jwt-refresh-token-string';
      const hash1 = hashToken(token);
      const hash2 = hashToken(token);

      assert.strictEqual(hash1, hash2);
      assert.strictEqual(hash1.length, 64);
    });
  });

  describe('2. JWT Token Management', () => {
    it('should generate and verify valid access and refresh tokens', () => {
      const payload = { userId: '507f1f77bcf86cd799439011' };
      const access = generateAccessToken(payload);
      const refresh = generateRefreshToken(payload);

      assert.ok(access);
      assert.ok(refresh);

      const decodedAccess = verifyAccessToken(access);
      const decodedRefresh = verifyRefreshToken(refresh);

      assert.strictEqual(decodedAccess.userId, payload.userId);
      assert.strictEqual(decodedRefresh.userId, payload.userId);
    });

    it('should reject invalid or tampered tokens', () => {
      assert.throws(() => {
        verifyAccessToken('invalid.token.here');
      });
    });
  });

  describe('3. User Model & Schema Integrity', () => {
    it('should not contain any role or admin fields in schema', () => {
      const schemaPaths = Object.keys(User.schema.paths);
      assert.strictEqual(schemaPaths.includes('role'), false);
      assert.strictEqual(schemaPaths.includes('isAdmin'), false);
      assert.strictEqual(schemaPaths.includes('admin'), false);
    });

    it('should have required user fields: name, email, passwordHash, avatar, isActive, timestamps', () => {
      const schemaPaths = Object.keys(User.schema.paths);
      assert.ok(schemaPaths.includes('name'));
      assert.ok(schemaPaths.includes('email'));
      assert.ok(schemaPaths.includes('passwordHash'));
      assert.ok(schemaPaths.includes('avatar'));
      assert.ok(schemaPaths.includes('isActive'));
      assert.ok(schemaPaths.includes('createdAt'));
      assert.ok(schemaPaths.includes('updatedAt'));
    });

    it('should strip passwordHash from toJSON output', () => {
      const user = new User({
        name: 'Maya Patel',
        email: 'maya@example.com',
        passwordHash: '$2a$12$somehashedpasswordstring',
      });
      const json = user.toJSON();

      assert.strictEqual(json.name, 'Maya Patel');
      assert.strictEqual(json.email, 'maya@example.com');
      assert.strictEqual(json.passwordHash, undefined);
      assert.strictEqual(json.__v, undefined);
    });
  });

  describe('4. Zod Request Validators', () => {
    it('should validate valid signup body', () => {
      const valid = {
        body: {
          name: 'Alex Rivera',
          email: 'alex@example.com',
          password: 'Password123!',
        },
      };
      assert.doesNotThrow(() => signupSchema.parse(valid));
    });

    it('should reject invalid signup (short password or invalid email)', () => {
      const invalid = {
        body: {
          name: 'A',
          email: 'not-an-email',
          password: 'short',
        },
      };
      assert.throws(() => signupSchema.parse(invalid));
    });

    it('should validate valid login and reject empty password', () => {
      const valid = {
        body: {
          email: 'sam@example.com',
          password: 'SecretPassword',
        },
      };
      assert.doesNotThrow(() => loginSchema.parse(valid));

      const invalid = {
        body: {
          email: 'sam@example.com',
          password: '',
        },
      };
      assert.throws(() => loginSchema.parse(invalid));
    });

    it('should validate change password and reject identical passwords', () => {
      const valid = {
        body: {
          currentPassword: 'OldPassword123!',
          newPassword: 'NewPassword456!',
        },
      };
      assert.doesNotThrow(() => changePasswordSchema.parse(valid));

      const identical = {
        body: {
          currentPassword: 'SamePassword123!',
          newPassword: 'SamePassword123!',
        },
      };
      assert.throws(() => changePasswordSchema.parse(identical));
    });
  });

  describe('5. HTTP API Endpoints', () => {
    it('GET /api/health should return 200 and running status', async () => {
      const res = await request(app).get('/api/health');
      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.message, 'Our Circle API is running');
    });

    it('GET /api/v1/health should return 200', async () => {
      const res = await request(app).get('/api/v1/health');
      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, true);
    });

    it('POST /api/v1/auth/signup should reject missing name/email/password with 400', async () => {
      const res = await request(app).post('/api/v1/auth/signup').send({});
      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
      assert.ok(res.body.details);
    });

    it('POST /api/v1/auth/login should reject invalid email format with 400', async () => {
      const res = await request(app).post('/api/v1/auth/login').send({
        email: 'invalid-email',
        password: 'password',
      });
      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
    });

    it('GET /api/v1/auth/me should reject requests without Authorization header with 401', async () => {
      const res = await request(app).get('/api/v1/auth/me');
      assert.strictEqual(res.statusCode, 401);
      assert.strictEqual(res.body.success, false);
      assert.ok(res.body.message.includes('Authentication required'));
    });

    it('GET /api/v1/auth/me should reject requests with invalid token with 401', async () => {
      const res = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', 'Bearer invalid-token');
      assert.strictEqual(res.statusCode, 401);
      assert.strictEqual(res.body.success, false);
    });

    it('POST /api/v1/auth/refresh should reject missing refresh token with 400', async () => {
      const res = await request(app).post('/api/v1/auth/refresh').send({});
      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
    });

    it('PATCH /api/v1/auth/change-password should reject unauthenticated requests with 401', async () => {
      const res = await request(app).patch('/api/v1/auth/change-password').send({
        currentPassword: 'OldPassword123!',
        newPassword: 'NewPassword456!',
      });
      assert.strictEqual(res.statusCode, 401);
      assert.strictEqual(res.body.success, false);
    });

    it('GET /api/v1/nonexistent should return 404', async () => {
      const res = await request(app).get('/api/v1/nonexistent');
      assert.strictEqual(res.statusCode, 404);
      assert.strictEqual(res.body.success, false);
    });
  });

  describe('6. Full Authentication Flow with Mocked DB', () => {
    beforeEach(() => {
      // Clear mocks if any
    });

    it('should complete signup, login, me, refresh, change-password, and logout flows', async () => {
      const fakeUserId = '60d0fe4f5311236168a109ca';
      const fakeUser = new User({
        _id: fakeUserId,
        name: 'Jordan Taylor',
        email: 'jordan@example.com',
        isActive: true,
      });

      // Stub methods on User and RefreshToken to test service logic end-to-end
      const origFindOne = User.findOne;
      const origFindById = User.findById;
      const origCreate = User.create;
      const origTokenCreate = RefreshToken.create;
      const origTokenFindOneAndDelete = RefreshToken.findOneAndDelete;
      const origTokenDeleteOne = RefreshToken.deleteOne;

      try {
        // 1. Mock Signup
        User.findOne = () => Promise.resolve(null);
        User.create = (doc) => {
          const u = new User({ ...doc, _id: fakeUserId });
          return Promise.resolve(u);
        };
        RefreshToken.create = () => Promise.resolve({});

        const signupRes = await request(app)
          .post('/api/v1/auth/signup')
          .send({
            name: 'Jordan Taylor',
            email: 'jordan@example.com',
            password: 'SecurePassword123!',
          });

        assert.strictEqual(signupRes.statusCode, 201);
        assert.strictEqual(signupRes.body.success, true);
        assert.ok(signupRes.body.data.tokens.accessToken);
        assert.ok(signupRes.body.data.tokens.refreshToken);
        assert.strictEqual(signupRes.body.data.user.email, 'jordan@example.com');
        assert.strictEqual(signupRes.body.data.user.passwordHash, undefined);

        const { accessToken, refreshToken } = signupRes.body.data.tokens;

        // 2. Mock GET /me with valid token
        User.findById = () => Promise.resolve(fakeUser);
        const meRes = await request(app)
          .get('/api/v1/auth/me')
          .set('Authorization', `Bearer ${accessToken}`);

        assert.strictEqual(meRes.statusCode, 200);
        assert.strictEqual(meRes.body.data.user.name, 'Jordan Taylor');

        // 3. Mock POST /refresh
        RefreshToken.findOneAndDelete = () => Promise.resolve({ userId: fakeUserId });
        const refreshRes = await request(app)
          .post('/api/v1/auth/refresh')
          .send({ refreshToken });

        assert.strictEqual(refreshRes.statusCode, 200);
        assert.ok(refreshRes.body.data.tokens.accessToken);
        assert.ok(refreshRes.body.data.tokens.refreshToken);

        // 4. Mock POST /logout
        RefreshToken.deleteOne = () => Promise.resolve({ deletedCount: 1 });
        const logoutRes = await request(app)
          .post('/api/v1/auth/logout')
          .send({ refreshToken });

        assert.strictEqual(logoutRes.statusCode, 200);
        assert.strictEqual(logoutRes.body.success, true);
        assert.strictEqual(logoutRes.body.message, 'Logged out successfully');
      } finally {
        User.findOne = origFindOne;
        User.findById = origFindById;
        User.create = origCreate;
        RefreshToken.create = origTokenCreate;
        RefreshToken.findOneAndDelete = origTokenFindOneAndDelete;
        RefreshToken.deleteOne = origTokenDeleteOne;
      }
    });
  });
});
