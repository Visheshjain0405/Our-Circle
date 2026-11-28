import { Platform } from 'react-native';
import Constants from 'expo-constants';
import {
  getAccessToken,
  getRefreshToken,
  setTokens,
  clearAuthStorage,
} from './tokenStorage';
import { socketService } from './socket';

export const getApiBaseUrl = () => {
  if (process.env.EXPO_PUBLIC_API_URL) {
    return process.env.EXPO_PUBLIC_API_URL.replace(/\/+$/, '');
  }
  const hostUri = Constants.expoConfig?.hostUri;
  if (hostUri) {
    const ip = hostUri.split(':')[0];
    return `http://${ip}:5050`;
  }
  if (Platform.OS === 'android') {
    return 'http://10.0.2.2:5050';
  }
  return 'http://localhost:5050';
};

let onUnauthorizedCallback = null;
let isRefreshing = false;
let failedQueue = [];

export const setOnUnauthorized = (callback) => {
  onUnauthorizedCallback = callback;
};

const processQueue = (error, token = null) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  });
  failedQueue = [];
};

/**
 * Universal fetch wrapper with auto-header, auto-refresh on 401, and unified error handling
 */
export async function apiRequest(endpoint, options = {}, isRetry = false) {
  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl}${endpoint}`;

  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };

  // Attach access token if not explicitly provided and authenticated
  const token = await getAccessToken();
  if (token && !headers.Authorization) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response;
  try {
    response = await fetch(url, {
      ...options,
      headers,
    });
  } catch (networkError) {
    throw new Error(
      'Unable to connect to server. Please check your network connection.'
    );
  }

  // Handle 401 Unauthorized (Expired Access Token)
  if (response.status === 401 && !isRetry && !endpoint.includes('/auth/login') && !endpoint.includes('/auth/signup') && !endpoint.includes('/auth/refresh')) {
    if (isRefreshing) {
      return new Promise((resolve, reject) => {
        failedQueue.push({ resolve, reject });
      }).then(() => apiRequest(endpoint, options, true));
    }

    isRefreshing = true;

    try {
      const currentRefreshToken = await getRefreshToken();
      if (!currentRefreshToken) {
        throw new Error('Session expired');
      }

      // Rotate refresh token
      const refreshResponse = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: currentRefreshToken }),
      });

      const refreshData = await refreshResponse.json();

      if (!refreshResponse.ok || !refreshData.data?.tokens) {
        throw new Error('Refresh failed');
      }

      const { accessToken, refreshToken: newRefreshToken } = refreshData.data.tokens;
      await setTokens(accessToken, newRefreshToken);
      socketService.updateToken().catch(() => {});

      processQueue(null, accessToken);

      // Retry original request with fresh token
      headers.Authorization = `Bearer ${accessToken}`;
      return apiRequest(endpoint, { ...options, headers }, true);
    } catch (refreshErr) {
      processQueue(refreshErr, null);
      await clearAuthStorage();
      if (onUnauthorizedCallback) {
        onUnauthorizedCallback();
      }
      throw new Error('Your session has expired. Please log in again.');
    } finally {
      isRefreshing = false;
    }
  }

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const message = data.message || (data.details && data.details[0]?.message) || 'An error occurred';
    const error = new Error(message);
    error.status = response.status;
    error.data = data;
    throw error;
  }

  return data;
}

// Authentication API Services
export const authApi = {
  signup: async ({ name, email, password }) => {
    return apiRequest('/api/v1/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ name, email, password }),
    });
  },

  login: async ({ email, password }) => {
    return apiRequest('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  },

  refresh: async (refreshToken) => {
    return apiRequest('/api/v1/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
    });
  },

  logout: async (refreshToken) => {
    return apiRequest('/api/v1/auth/logout', {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
    });
  },

  getMe: async () => {
    return apiRequest('/api/v1/auth/me', {
      method: 'GET',
    });
  },

  changePassword: async ({ currentPassword, newPassword }) => {
    return apiRequest('/api/v1/auth/change-password', {
      method: 'PATCH',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
  },
};

// Chat API Services
export const chatApi = {
  getConversation: async (conversationId) => {
    const query = conversationId ? `?conversationId=${conversationId}` : '';
    return apiRequest(`/api/v1/chat/conversation${query}`, {
      method: 'GET',
    });
  },

  getMessages: async ({ limit = 30, cursor, conversationId } = {}) => {
    const queryParts = [];
    if (limit) queryParts.push(`limit=${encodeURIComponent(limit)}`);
    if (cursor) queryParts.push(`cursor=${encodeURIComponent(cursor)}`);
    if (conversationId) queryParts.push(`conversationId=${encodeURIComponent(conversationId)}`);
    const queryString = queryParts.length > 0 ? `?${queryParts.join('&')}` : '';

    return apiRequest(`/api/v1/chat/messages${queryString}`, {
      method: 'GET',
    });
  },

  sendMessage: async ({ conversationId, type = 'text', text, attachments }) => {
    return apiRequest('/api/v1/chat/messages', {
      method: 'POST',
      body: JSON.stringify({ conversationId, type, text, attachments }),
    });
  },

  editMessage: async ({ messageId, text }) => {
    return apiRequest(`/api/v1/chat/messages/${messageId}`, {
      method: 'PATCH',
      body: JSON.stringify({ text }),
    });
  },

  deleteMessage: async (messageId) => {
    return apiRequest(`/api/v1/chat/messages/${messageId}`, {
      method: 'DELETE',
    });
  },

  markRead: async (messageId) => {
    return apiRequest(`/api/v1/chat/messages/${messageId}/read`, {
      method: 'POST',
    });
  },

  presignUpload: async ({ conversationId, filename, mimeType, size, mediaType = 'image' }) => {
    return apiRequest('/api/v1/chat/uploads/presign', {
      method: 'POST',
      body: JSON.stringify({ conversationId, filename, mimeType, size, mediaType }),
    });
  },

  getAttachmentDownloadUrl: async ({ conversationId, objectKey }) => {
    return apiRequest('/api/v1/chat/attachments/download-url', {
      method: 'POST',
      body: JSON.stringify({ conversationId, objectKey }),
    });
  },
};

// Gallery & Album API Services
export const galleryApi = {
  getAlbums: async () => {
    return apiRequest('/api/v1/gallery/albums', {
      method: 'GET',
    });
  },

  createAlbum: async ({ name, description = '', coverImage = null }) => {
    return apiRequest('/api/v1/gallery/albums', {
      method: 'POST',
      body: JSON.stringify({ name, description, coverImage }),
    });
  },

  getAlbumById: async (albumId) => {
    return apiRequest(`/api/v1/gallery/albums/${albumId}`, {
      method: 'GET',
    });
  },

  updateAlbum: async (albumId, { name, description, coverImage }) => {
    return apiRequest(`/api/v1/gallery/albums/${albumId}`, {
      method: 'PATCH',
      body: JSON.stringify({ name, description, coverImage }),
    });
  },

  deleteAlbum: async (albumId) => {
    return apiRequest(`/api/v1/gallery/albums/${albumId}`, {
      method: 'DELETE',
    });
  },

  presignUpload: async ({ albumId, filename, mimeType, size }) => {
    return apiRequest('/api/v1/gallery/uploads/presign', {
      method: 'POST',
      body: JSON.stringify({ albumId, filename, mimeType, size }),
    });
  },

  addPhotos: async ({ albumId, photos }) => {
    return apiRequest(`/api/v1/gallery/albums/${albumId}/photos`, {
      method: 'POST',
      body: JSON.stringify({ photos }),
    });
  },

  deletePhoto: async ({ albumId, photoId }) => {
    return apiRequest(`/api/v1/gallery/albums/${albumId}/photos/${photoId}`, {
      method: 'DELETE',
    });
  },

  getPhotoDownloadUrl: async ({ albumId, objectKey }) => {
    return apiRequest('/api/v1/gallery/photos/download-url', {
      method: 'POST',
      body: JSON.stringify({ albumId, objectKey }),
    });
  },
};

// Dashboard API Service
export const dashboardApi = {
  getDashboardData: async () => {
    return apiRequest('/api/v1/dashboard', {
      method: 'GET',
    });
  },
};

// Notification API Service
export const notificationApi = {
  getNotifications: async ({ limit = 20, cursor } = {}) => {
    let endpoint = `/api/v1/notifications?limit=${limit}`;
    if (cursor) {
      endpoint += `&cursor=${encodeURIComponent(cursor)}`;
    }
    return apiRequest(endpoint, {
      method: 'GET',
    });
  },

  getUnreadCount: async () => {
    return apiRequest('/api/v1/notifications/unread-count', {
      method: 'GET',
    });
  },

  markAsRead: async (notificationId) => {
    return apiRequest(`/api/v1/notifications/${notificationId}/read`, {
      method: 'PATCH',
    });
  },

  markAllAsRead: async () => {
    return apiRequest('/api/v1/notifications/read-all', {
      method: 'PATCH',
    });
  },

  deleteNotification: async (notificationId) => {
    return apiRequest(`/api/v1/notifications/${notificationId}`, {
      method: 'DELETE',
    });
  },

  registerPushToken: async ({ expoPushToken, deviceId, platform }) => {
    return apiRequest('/api/v1/notifications/push-token', {
      method: 'POST',
      body: JSON.stringify({ expoPushToken, deviceId, platform }),
    });
  },

  deactivatePushToken: async ({ expoPushToken }) => {
    return apiRequest('/api/v1/notifications/push-token', {
      method: 'DELETE',
      body: JSON.stringify({ expoPushToken }),
    });
  },

  getPreferences: async () => {
    return apiRequest('/api/v1/notifications/preferences', {
      method: 'GET',
    });
  },

  updatePreferences: async (preferences) => {
    return apiRequest('/api/v1/notifications/preferences', {
      method: 'PATCH',
      body: JSON.stringify(preferences),
    });
  },
};
