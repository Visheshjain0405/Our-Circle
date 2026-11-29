import { api } from './api';

export const notificationService = {
  async getNotifications({ limit = 20, cursor = null } = {}) {
    const params = new URLSearchParams();
    if (limit) params.append('limit', limit);
    if (cursor) params.append('cursor', cursor);

    const res = await api.get(`/api/v1/notifications?${params.toString()}`);
    return res;
  },

  async getUnreadCount() {
    const res = await api.get('/api/v1/notifications/unread-count');
    return res.data?.unreadCount || 0;
  },

  async markAsRead(notificationId) {
    const res = await api.patch(`/api/v1/notifications/${notificationId}/read`);
    return res.data;
  },

  async markAllAsRead() {
    const res = await api.patch('/api/v1/notifications/read-all');
    return res.data;
  },

  async deleteNotification(notificationId) {
    const res = await api.delete(`/api/v1/notifications/${notificationId}`);
    return res;
  },

  async getPreferences() {
    const res = await api.get('/api/v1/notifications/preferences');
    return res.data;
  },

  async updatePreferences(preferences) {
    const res = await api.patch('/api/v1/notifications/preferences', preferences);
    return res.data;
  },

  async getVapidKey() {
    const res = await api.get('/api/v1/notifications/web-push/vapid-key');
    return res.data?.publicKey;
  },

  async subscribeWebPush(subscription, platform = 'unknown') {
    const res = await api.post('/api/v1/notifications/web-push/subscribe', {
      endpoint: subscription.endpoint,
      keys: {
        p256dh: subscription.keys.p256dh,
        auth: subscription.keys.auth,
      },
      platform,
    });
    return res.data;
  },

  async unsubscribeWebPush(endpoint) {
    const res = await api.delete('/api/v1/notifications/web-push/unsubscribe', {
      data: { endpoint },
    });
    return res;
  },
};
