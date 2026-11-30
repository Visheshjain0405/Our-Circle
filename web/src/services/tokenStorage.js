const ACCESS_TOKEN_KEY = 'our_circle_access_token';
const REFRESH_TOKEN_KEY = 'our_circle_refresh_token';
const USER_DATA_KEY = 'our_circle_user_data';

// Fast in-memory cache for synchronous token retrieval
let inMemoryAccessToken = null;

export const tokenStorage = {
  getAccessToken() {
    if (inMemoryAccessToken) return inMemoryAccessToken;
    try {
      const token = localStorage.getItem(ACCESS_TOKEN_KEY);
      inMemoryAccessToken = token || null;
      return inMemoryAccessToken;
    } catch {
      return inMemoryAccessToken;
    }
  },

  getRefreshToken() {
    try {
      return localStorage.getItem(REFRESH_TOKEN_KEY) || null;
    } catch {
      return null;
    }
  },

  getUserData() {
    try {
      const raw = localStorage.getItem(USER_DATA_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },

  setTokens(accessToken, refreshToken) {
    inMemoryAccessToken = accessToken || null;
    try {
      if (accessToken) {
        localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
      } else {
        localStorage.removeItem(ACCESS_TOKEN_KEY);
      }

      if (refreshToken) {
        localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
      } else if (refreshToken === null) {
        localStorage.removeItem(REFRESH_TOKEN_KEY);
      }
    } catch (err) {
      console.warn('[tokenStorage] Error saving tokens to localStorage:', err);
    }
  },

  setUserData(user) {
    try {
      if (user) {
        localStorage.setItem(USER_DATA_KEY, JSON.stringify(user));
      } else {
        localStorage.removeItem(USER_DATA_KEY);
      }
    } catch (err) {
      console.warn('[tokenStorage] Error saving user data to localStorage:', err);
    }
  },

  clearAuthStorage() {
    inMemoryAccessToken = null;
    try {
      localStorage.removeItem(ACCESS_TOKEN_KEY);
      localStorage.removeItem(REFRESH_TOKEN_KEY);
      localStorage.removeItem(USER_DATA_KEY);
    } catch (err) {
      console.warn('[tokenStorage] Error clearing auth storage:', err);
    }
  },
};
