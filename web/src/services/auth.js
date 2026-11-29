import { api, setAccessToken, clearAccessToken } from './api';

export const authService = {
  async signup({ name, email, password }) {
    const res = await api.post('/api/v1/auth/signup', { name, email, password });
    if (res.data?.tokens?.accessToken) {
      setAccessToken(res.data.tokens.accessToken);
    }
    return res.data;
  },

  async login({ email, password }) {
    const res = await api.post('/api/v1/auth/login', { email, password });
    if (res.data?.tokens?.accessToken) {
      setAccessToken(res.data.tokens.accessToken);
    }
    return res.data;
  },

  async getMe() {
    const res = await api.get('/api/v1/auth/me');
    return res.data?.user;
  },

  async refreshToken() {
    const res = await api.post('/api/v1/auth/refresh');
    const newAccessToken = res.data?.tokens?.accessToken;
    if (newAccessToken) {
      setAccessToken(newAccessToken);
    }
    return newAccessToken;
  },

  async logout() {
    try {
      await api.post('/api/v1/auth/logout');
    } catch (err) {
      // Safe cleanup even if network fails
    } finally {
      clearAccessToken();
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
