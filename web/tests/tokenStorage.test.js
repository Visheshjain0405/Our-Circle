import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// Mock localStorage for Node.js environment
const store = new Map();
global.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, val) => store.set(key, String(val)),
  removeItem: (key) => store.delete(key),
  clear: () => store.clear(),
};

const { tokenStorage } = await import('../src/services/tokenStorage.js');

describe('Web tokenStorage & Session Persistence', () => {
  beforeEach(() => {
    tokenStorage.clearAuthStorage();
    store.clear();
  });

  test('should store and retrieve access and refresh tokens across simulated refreshes', () => {
    tokenStorage.setTokens('access-token-123', 'refresh-token-456');

    assert.equal(tokenStorage.getAccessToken(), 'access-token-123');
    assert.equal(tokenStorage.getRefreshToken(), 'refresh-token-456');
    assert.equal(store.get('our_circle_access_token'), 'access-token-123');
    assert.equal(store.get('our_circle_refresh_token'), 'refresh-token-456');
  });

  test('should persist user profile across simulated refreshes', () => {
    const mockUser = {
      _id: 'user-001',
      name: 'Alex Rivera',
      email: 'alex@example.com',
    };

    tokenStorage.setUserData(mockUser);
    const retrieved = tokenStorage.getUserData();

    assert.deepEqual(retrieved, mockUser);
    assert.equal(typeof store.get('our_circle_user_data'), 'string');
  });

  test('should rotate refresh token without losing access token', () => {
    tokenStorage.setTokens('access-token-1', 'refresh-token-1');
    tokenStorage.setTokens('access-token-2', 'refresh-token-2');

    assert.equal(tokenStorage.getAccessToken(), 'access-token-2');
    assert.equal(tokenStorage.getRefreshToken(), 'refresh-token-2');
  });

  test('clearAuthStorage should wipe all tokens and user data', () => {
    tokenStorage.setTokens('access-token-1', 'refresh-token-1');
    tokenStorage.setUserData({ name: 'Alex' });

    tokenStorage.clearAuthStorage();

    assert.equal(tokenStorage.getAccessToken(), null);
    assert.equal(tokenStorage.getRefreshToken(), null);
    assert.equal(tokenStorage.getUserData(), null);
    assert.equal(store.size, 0);
  });
});
