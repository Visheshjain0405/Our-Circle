import { api } from './api';
import { tokenStorage } from './tokenStorage';

export const authService = {
  async signup({ name, email, password }) {
    const res = await api.post('/api/v1/auth/signup', { name, email, password });
    const data = res.data || res;
    const user = data.user;
    const tokens = data.tokens;
    if (tokens?.accessToken) {
      tokenStorage.setTokens(tokens.accessToken, tokens.refreshToken);
    }
    if (user) {
      tokenStorage.setUserData(user);
    }
    return data;
  },

  async login({ email, password }) {
    const res = await api.post('/api/v1/auth/login', { email, password });
    const data = res.data || res;
    const user = data.user;
    const tokens = data.tokens;
    if (tokens?.accessToken) {
      tokenStorage.setTokens(tokens.accessToken, tokens.refreshToken);
    }
    if (user) {
      tokenStorage.setUserData(user);
    }
    return data;
  },

  async getMe() {
    const res = await api.get('/api/v1/auth/me');
    const user = res.data?.user || res.user;
    if (user) {
      tokenStorage.setUserData(user);
    }
    return user;
  },

  async refreshToken() {
    const currentRefreshToken = tokenStorage.getRefreshToken();
    const res = await api.post('/api/v1/auth/refresh', {
      refreshToken: currentRefreshToken || undefined,
    });
    const tokens = res.data?.tokens || res.tokens;
    const newAccessToken = tokens?.accessToken;
    const newRefreshToken = tokens?.refreshToken || currentRefreshToken;
    if (newAccessToken) {
      tokenStorage.setTokens(newAccessToken, newRefreshToken);
    }
    return newAccessToken;
  },

  async logout() {
    const currentRefreshToken = tokenStorage.getRefreshToken();
    try {
      await api.post('/api/v1/auth/logout', {
        refreshToken: currentRefreshToken || undefined,
      });
    } catch (err) {
      // Safe cleanup even if network fails
    } finally {
      tokenStorage.clearAuthStorage();
    }
  },

  async changePassword({ currentPassword, newPassword }) {
    const res = await api.patch('/api/v1/auth/change-password', {
      currentPassword,
      newPassword,
    });
    return res;
  },
};
