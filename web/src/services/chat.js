import { api } from './api';

export const chatService = {
  async getConversation(conversationId = null) {
    const url = conversationId
      ? `/api/v1/chat/conversation?conversationId=${conversationId}`
      : '/api/v1/chat/conversation';
    const res = await api.get(url);
    return res.data;
  },

  async getMessages({ conversationId, limit = 30, cursor = null } = {}) {
    const params = new URLSearchParams();
    if (conversationId) params.append('conversationId', conversationId);
    if (limit) params.append('limit', limit);
    if (cursor) params.append('cursor', cursor);

    const res = await api.get(`/api/v1/chat/messages?${params.toString()}`);
    return res;
  },

  async sendMessage({ conversationId, type = 'text', text, attachments = [] }) {
    const res = await api.post('/api/v1/chat/messages', {
      conversationId,
      type,
      text,
      attachments,
    });
    return res.data;
  },

  async editMessage({ messageId, text }) {
    const res = await api.patch(`/api/v1/chat/messages/${messageId}`, { text });
    return res.data;
  },

  async deleteMessage(messageId) {
    const res = await api.delete(`/api/v1/chat/messages/${messageId}`);
    return res;
  },

  async markAsRead(messageId) {
    const res = await api.post(`/api/v1/chat/messages/${messageId}/read`);
    return res;
  },

  async presignUpload({ conversationId, filename, mimeType, size, mediaType = 'image' }) {
    const res = await api.post('/api/v1/chat/uploads/presign', {
      conversationId,
      filename,
      mimeType,
      size,
      mediaType,
    });
    return res.data;
  },

  async getAttachmentDownloadUrl({ conversationId, objectKey }) {
    const res = await api.post('/api/v1/chat/attachments/download-url', {
      conversationId,
      objectKey,
    });
    return res.data;
  },
};
