const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('http');
const request = require('supertest');
const { io: ioClient } = require('socket.io-client');
const jwt = require('jsonwebtoken');

const app = require('../src/app');
const { initSocket, closeSocket } = require('../src/socket');
const { generateAccessToken } = require('../src/utils/jwt');
const env = require('../src/config/env');
const User = require('../src/models/user.model');

describe('Our Circle - Socket.IO Foundation & Authentication Tests', () => {
  let server;
  let serverPort;
  let testUrl;

  const activeUserId = '60d0fe4f5311236168a109ca';
  const inactiveUserId = '60d0fe4f5311236168a109cb';

  const mockActiveUser = new User({
    _id: activeUserId,
    name: 'Vishesh Jain',
    email: 'visheshj865@gmail.com',
    isActive: true,
  });

  const mockInactiveUser = new User({
    _id: inactiveUserId,
    name: 'Inactive Member',
    email: 'inactive@example.com',
    isActive: false,
  });

  let originalFindById;

  before(async () => {
    // Stub User.findById
    originalFindById = User.findById;
    User.findById = (id) => {
      const idStr = id?.toString();
      if (idStr === activeUserId) {
        return Promise.resolve(mockActiveUser);
      }
      if (idStr === inactiveUserId) {
        return Promise.resolve(mockInactiveUser);
      }
      return Promise.resolve(null);
    };

    // Spin up test server with Socket.IO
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
    User.findById = originalFindById;
    await closeSocket();
    await new Promise((resolve) => {
      server.close(resolve);
    });
  });

  describe('1. HTTP Server & Health Endpoints', () => {
    it('should preserve REST health check functionality on HTTP server', async () => {
      const res = await request(server).get('/api/health');
      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.message, 'Our Circle API is running');
    });

    it('should serve V1 health check endpoint', async () => {
      const res = await request(server).get('/api/v1/health');
      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, true);
    });
  });

  describe('2. Socket.IO Authentication Guard', () => {
    it('should reject connection when no token is provided', (t, done) => {
      const client = ioClient(testUrl, {
        auth: {},
        reconnection: false,
        transports: ['websocket'],
      });

      client.on('connect_error', (err) => {
        assert.strictEqual(err.message, 'Authentication error: Missing token.');
        client.close();
        done();
      });

      client.on('connect', () => {
        client.close();
        done(new Error('Connection should not have succeeded without token'));
      });
    });

    it('should reject connection with invalid or malformed token', (t, done) => {
      const client = ioClient(testUrl, {
        auth: { token: 'invalid.tampered.token' },
        reconnection: false,
        transports: ['websocket'],
      });

      client.on('connect_error', (err) => {
        assert.strictEqual(err.message, 'Authentication error: Invalid token.');
        client.close();
        done();
      });

      client.on('connect', () => {
        client.close();
        done(new Error('Connection should not have succeeded with invalid token'));
      });
    });

    it('should reject connection when token is expired', (t, done) => {
      // Generate expired token (-10 seconds expiry)
      const expiredToken = jwt.sign(
        { userId: activeUserId },
        env.JWT_ACCESS_SECRET,
        { expiresIn: -10 }
      );

      const client = ioClient(testUrl, {
        auth: { token: expiredToken },
        reconnection: false,
        transports: ['websocket'],
      });

      client.on('connect_error', (err) => {
        assert.strictEqual(err.message, 'Authentication error: Token expired.');
        client.close();
        done();
      });

      client.on('connect', () => {
        client.close();
        done(new Error('Connection should not have succeeded with expired token'));
      });
    });

    it('should reject connection when user does not exist in database', (t, done) => {
      const nonExistentToken = generateAccessToken({ userId: '60d0fe4f5311236168a10999' });

      const client = ioClient(testUrl, {
        auth: { token: nonExistentToken },
        reconnection: false,
        transports: ['websocket'],
      });

      client.on('connect_error', (err) => {
        assert.strictEqual(err.message, 'Authentication error: User not found.');
        client.close();
        done();
      });

      client.on('connect', () => {
        client.close();
        done(new Error('Connection should not have succeeded for non-existent user'));
      });
    });

    it('should reject connection when user account is deactivated', (t, done) => {
      const inactiveToken = generateAccessToken({ userId: inactiveUserId });

      const client = ioClient(testUrl, {
        auth: { token: inactiveToken },
        reconnection: false,
        transports: ['websocket'],
      });

      client.on('connect_error', (err) => {
        assert.strictEqual(err.message, 'Authentication error: Account deactivated.');
        client.close();
        done();
      });

      client.on('connect', () => {
        client.close();
        done(new Error('Connection should not have succeeded for deactivated user'));
      });
    });

    it('should allow valid authenticated user to connect and disconnect cleanly', (t, done) => {
      const validToken = generateAccessToken({ userId: activeUserId });

      const client = ioClient(testUrl, {
        auth: { token: validToken },
        reconnection: false,
        transports: ['websocket'],
      });

      client.on('connect', () => {
        assert.strictEqual(client.connected, true);

        client.on('disconnect', (reason) => {
          assert.ok(reason);
          done();
        });

        // Trigger clean disconnect
        client.disconnect();
      });

      client.on('connect_error', (err) => {
        done(new Error(`Valid connection failed unexpectedly: ${err.message}`));
      });
    });
  });
});
