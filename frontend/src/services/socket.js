import { io } from 'socket.io-client';
import { getApiBaseUrl } from './apiUrl';
import { getAccessToken } from './tokenStorage';

class SocketService {
  constructor() {
    this.socket = null;
    this.currentConversationId = null;
    this.listeners = new Map(); // eventName -> Set of callback handlers
    this.isConnecting = false;
  }

  /**
   * Initializes or returns the existing Socket.IO connection
   */
  async connect() {
    const token = await getAccessToken();
    if (!token) {
      this.disconnect();
      return null;
    }

    // Reuse existing healthy socket
    if (this.socket && this.socket.connected) {
      return this.socket;
    }

    if (this.socket && this.isConnecting) {
      return this.socket;
    }

    this.isConnecting = true;
    const baseUrl = getApiBaseUrl();

    // Clean up any stale or closed instance
    if (this.socket) {
      try {
        this.socket.disconnect();
        this.socket.removeAllListeners();
      } catch (err) {
        // Safe cleanup
      }
      this.socket = null;
    }

    this.socket = io(baseUrl, {
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      timeout: 20000,
    });

    this.socket.on('connect', () => {
      this.isConnecting = false;
      // Automatically rejoin active conversation room on connect / reconnect
      if (this.currentConversationId) {
        this.joinConversation(this.currentConversationId);
      }
    });

    this.socket.on('connect_error', (err) => {
      this.isConnecting = false;
      // Never log sensitive credentials or tokens
      console.warn('[Socket] Connection error:', err.message);
    });

    this.socket.on('disconnect', (reason) => {
      this.isConnecting = false;
    });

    // Reattach all registered application listeners to the new socket instance
    this._rebindListeners();

    return this.socket;
  }

  /**
   * Joins a conversation room
   */
  joinConversation(conversationId) {
    this.currentConversationId = conversationId;
    if (this.socket && this.socket.connected && conversationId) {
      return new Promise((resolve) => {
        this.socket.emit('join_conversation', { conversationId }, (response) => {
          resolve(response || { success: false });
        });
      });
    }
    return Promise.resolve({ success: false, error: 'Socket not connected' });
  }

  /**
   * Leaves a conversation room
   */
  leaveConversation(conversationId) {
    if (this.socket && this.socket.connected && conversationId) {
      this.socket.emit('leave_conversation', { conversationId });
    }
    if (this.currentConversationId === conversationId) {
      this.currentConversationId = null;
    }
  }

  /**
   * Sends a real-time message with client-side unique idempotency ID
   */
  sendMessage({ conversationId, text, type = 'text', attachments = [], clientMsgId }) {
    if (!this.socket || !this.socket.connected) {
      return Promise.reject(new Error('Socket is disconnected. Please check your connection.'));
    }

    return new Promise((resolve, reject) => {
      this.socket.emit(
        'send_message',
        { conversationId, text, type, attachments, clientMsgId },
        (response) => {
          if (response?.success) {
            resolve(response.data);
          } else {
            reject(new Error(response?.error || 'Failed to send message'));
          }
        }
      );
    });
  }

  /**
   * Emits typing indicator start
   */
  startTyping(conversationId) {
    if (this.socket && this.socket.connected && conversationId) {
      this.socket.emit('typing_start', { conversationId });
    }
  }

  /**
   * Emits typing indicator stop
   */
  stopTyping(conversationId) {
    if (this.socket && this.socket.connected && conversationId) {
      this.socket.emit('typing_stop', { conversationId });
    }
  }

  /**
   * Marks a message as read
   */
  markRead(messageId) {
    if (this.socket && this.socket.connected && messageId) {
      return new Promise((resolve) => {
        this.socket.emit('mark_read', { messageId }, (response) => {
          resolve(response || { success: false });
        });
      });
    }
    return Promise.resolve({ success: false });
  }

  /**
   * Edits own message
   */
  editMessage(messageId, text) {
    if (!this.socket || !this.socket.connected) {
      return Promise.reject(new Error('Socket is disconnected.'));
    }

    return new Promise((resolve, reject) => {
      this.socket.emit('edit_message', { messageId, text }, (response) => {
        if (response?.success) {
          resolve(response.data);
        } else {
          reject(new Error(response?.error || 'Failed to edit message'));
        }
      });
    });
  }

  /**
   * Deletes own message
   */
  deleteMessage(messageId) {
    if (!this.socket || !this.socket.connected) {
      return Promise.reject(new Error('Socket is disconnected.'));
    }

    return new Promise((resolve, reject) => {
      this.socket.emit('delete_message', { messageId }, (response) => {
        if (response?.success) {
          resolve(response.data);
        } else {
          reject(new Error(response?.error || 'Failed to delete message'));
        }
      });
    });
  }

  /**
   * Queries online circle members
   */
  getOnlineUsers() {
    if (!this.socket || !this.socket.connected) {
      return Promise.resolve([]);
    }

    return new Promise((resolve) => {
      this.socket.emit('get_online_users', (response) => {
        if (response?.success && Array.isArray(response.onlineUserIds)) {
          resolve(response.onlineUserIds);
        } else {
          resolve([]);
        }
      });
    });
  }

  /**
   * Subscribes to an event safely without duplicate bindings
   * @param {string} event
   * @param {Function} handler
   * @returns {Function} Unsubscribe cleanup function
   */
  on(event, handler) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event).add(handler);

    if (this.socket) {
      this.socket.on(event, handler);
    }

    return () => {
      this.off(event, handler);
    };
  }

  /**
   * Unsubscribes from an event
   */
  off(event, handler) {
    if (this.listeners.has(event)) {
      this.listeners.get(event).delete(handler);
      if (this.listeners.get(event).size === 0) {
        this.listeners.delete(event);
      }
    }
    if (this.socket) {
      this.socket.off(event, handler);
    }
  }

  _rebindListeners() {
    if (!this.socket) return;
    for (const [event, handlers] of this.listeners.entries()) {
      for (const handler of handlers) {
        this.socket.off(event, handler);
        this.socket.on(event, handler);
      }
    }
  }

  /**
   * Updates auth token and reconnects if active
   */
  async updateToken() {
    const token = await getAccessToken();
    if (!token) {
      this.disconnect();
      return;
    }
    if (this.socket) {
      this.socket.auth = { token };
      if (!this.socket.connected) {
        this.socket.connect();
      }
    }
  }

  /**
   * Disconnects and cleans up socket connection
   */
  disconnect() {
    this.currentConversationId = null;
    this.isConnecting = false;
    if (this.socket) {
      try {
        this.socket.disconnect();
        this.socket.removeAllListeners();
      } catch (err) {
        // Safe cleanup
      }
      this.socket = null;
    }
  }
}

export const socketService = new SocketService();
