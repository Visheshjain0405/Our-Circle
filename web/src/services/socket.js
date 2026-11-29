import { io } from 'socket.io-client';
import { getApiBaseUrl, getAccessToken } from './api';

class SocketService {
  constructor() {
    this.socket = null;
    this.currentConversationId = null;
    this.listeners = new Map();
    this.isConnecting = false;
  }

  getSocketUrl() {
    const url = import.meta.env.VITE_SOCKET_URL || getApiBaseUrl();
    return url.replace(/\/+$/, '');
  }

  connect() {
    const token = getAccessToken();
    if (!token) {
      this.disconnect();
      return null;
    }

    if (this.socket?.connected) {
      return this.socket;
    }

    if (this.socket && this.isConnecting) {
      return this.socket;
    }

    this.isConnecting = true;
    const socketUrl = this.getSocketUrl();

    if (this.socket) {
      try {
        this.socket.disconnect();
        this.socket.removeAllListeners();
      } catch (err) {
        // Safe disconnect
      }
      this.socket = null;
    }

    this.socket = io(socketUrl, {
      auth: { token },
      withCredentials: true,
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      timeout: 20000,
    });

    this.socket.on('connect', () => {
      this.isConnecting = false;
      if (this.currentConversationId) {
        this.joinConversation(this.currentConversationId);
      }
    });

    this.socket.on('connect_error', (err) => {
      this.isConnecting = false;
      console.warn('[Socket] Connection warning:', err.message);
    });

    this.socket.on('disconnect', () => {
      this.isConnecting = false;
    });

    this._rebindListeners();
    return this.socket;
  }

  disconnect() {
    this.currentConversationId = null;
    this.isConnecting = false;
    if (this.socket) {
      try {
        this.socket.disconnect();
      } catch (err) {
        // Safe disconnect
      }
      this.socket = null;
    }
  }

  async updateToken() {
    const token = getAccessToken();
    if (!token) {
      this.disconnect();
      return;
    }
    if (this.socket) {
      this.socket.auth = { token };
      if (!this.socket.connected && !this.isConnecting) {
        this.socket.connect();
      }
    } else {
      this.connect();
    }
  }

  on(eventName, callback) {
    if (!this.listeners.has(eventName)) {
      this.listeners.set(eventName, new Set());
    }
    this.listeners.get(eventName).add(callback);

    if (this.socket) {
      this.socket.on(eventName, callback);
    }

    return () => this.off(eventName, callback);
  }

  off(eventName, callback) {
    if (this.listeners.has(eventName)) {
      this.listeners.get(eventName).delete(callback);
      if (this.listeners.get(eventName).size === 0) {
        this.listeners.delete(eventName);
      }
    }
    if (this.socket) {
      this.socket.off(eventName, callback);
    }
  }

  _rebindListeners() {
    if (!this.socket) return;
    for (const [eventName, callbacks] of this.listeners.entries()) {
      for (const cb of callbacks) {
        this.socket.off(eventName, cb);
        this.socket.on(eventName, cb);
      }
    }
  }

  joinConversation(conversationId) {
    this.currentConversationId = conversationId;
    if (this.socket?.connected && conversationId) {
      return new Promise((resolve) => {
        this.socket.emit('join_conversation', { conversationId }, (res) => {
          resolve(res || { success: false });
        });
      });
    }
    return Promise.resolve({ success: false });
  }

  leaveConversation(conversationId) {
    if (this.socket?.connected && conversationId) {
      this.socket.emit('leave_conversation', { conversationId });
    }
    if (this.currentConversationId === conversationId) {
      this.currentConversationId = null;
    }
  }

  sendMessage({ conversationId, text, type = 'text', attachments = [], clientMsgId }) {
    if (!this.socket?.connected) {
      return Promise.reject(new Error('Socket disconnected. Reconnecting...'));
    }
    return new Promise((resolve, reject) => {
      this.socket.emit(
        'send_message',
        { conversationId, text, type, attachments, clientMsgId },
        (res) => {
          if (res?.success) {
            resolve(res.data);
          } else {
            reject(new Error(res?.error || 'Failed to send message'));
          }
        }
      );
    });
  }

  startTyping(conversationId) {
    if (this.socket?.connected && conversationId) {
      this.socket.emit('typing_start', { conversationId });
    }
  }

  stopTyping(conversationId) {
    if (this.socket?.connected && conversationId) {
      this.socket.emit('typing_stop', { conversationId });
    }
  }

  markAsRead(conversationId, messageId) {
    if (this.socket?.connected && conversationId && messageId) {
      this.socket.emit('mark_message_read', { conversationId, messageId });
    }
  }
}

export const socketService = new SocketService();
