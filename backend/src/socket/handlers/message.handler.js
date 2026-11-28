const chatService = require('../../services/chat.service');
const { getConversationRoom } = require('../room.utils');

/**
 * In-memory idempotency cache for duplicate message prevention:
 * key (`userId:clientMsgId`) -> { status: 'in_flight' | 'completed', message, promise, timestamp }
 *
 * NOTE ON LIMITATION:
 * This in-memory idempotency cache is strictly local to the current Node.js process.
 * It does not survive server restarts, nor does it coordinate across multiple
 * backend server instances/cluster workers without a distributed store (e.g., Redis).
 */
const idempotencyCache = new Map();
const IDEMPOTENCY_TTL_MS = 10 * 60 * 1000; // 10 minutes

/**
 * Clean up expired idempotency entries
 */
const cleanupIdempotencyCache = () => {
  const now = Date.now();
  for (const [key, entry] of idempotencyCache.entries()) {
    if (now - entry.timestamp > IDEMPOTENCY_TTL_MS) {
      idempotencyCache.delete(key);
    }
  }
};

/**
 * Clears idempotency cache (for tests and lifecycle management)
 */
const resetIdempotencyCache = () => {
  idempotencyCache.clear();
};

/**
 * Register Message Socket Event Handlers
 * @param {import('socket.io').Server} io
 * @param {import('socket.io').Socket} socket
 */
const registerMessageHandlers = (io, socket) => {
  const user = socket.data?.user;

  /**
   * send_message
   * Persists message in MongoDB and broadcasts new_message to authorized conversation room.
   * Employs in-flight concurrency locks to prevent race-condition duplicate inserts.
   */
  socket.on('send_message', async (data = {}, callback) => {
    const payload = data && typeof data === 'object' ? data : {};
    const clientMsgId = payload.clientMsgId || payload.tempId;

    try {
      if (!user || !user._id) {
        throw new Error('Unauthorized: Missing authenticated user.');
      }

      // Concurrency-safe idempotency check
      if (clientMsgId) {
        const cacheKey = `${user._id.toString()}:${clientMsgId}`;
        cleanupIdempotencyCache();

        if (idempotencyCache.has(cacheKey)) {
          const entry = idempotencyCache.get(cacheKey);
          let messageData;

          if (entry.status === 'in_flight') {
            // A concurrent duplicate request is currently being persisted; await its completion
            try {
              messageData = await entry.promise;
            } catch (err) {
              if (typeof callback === 'function') {
                callback({
                  success: false,
                  error: err.message || 'Failed to send message.',
                  clientMsgId,
                });
              }
              return;
            }
          } else {
            messageData = entry.message;
          }

          if (typeof callback === 'function') {
            callback({
              success: true,
              data: messageData,
              clientMsgId,
              duplicate: true,
            });
          }
          return;
        }

        // Atomically lock the cacheKey with an in-flight promise before async DB operations
        let resolveInFlight, rejectInFlight;
        const inFlightPromise = new Promise((resolve, reject) => {
          resolveInFlight = resolve;
          rejectInFlight = reject;
        });

        idempotencyCache.set(cacheKey, {
          status: 'in_flight',
          promise: inFlightPromise,
          timestamp: Date.now(),
        });

        try {
          const { conversationId, type = 'text', text, attachments } = payload;

          if (type === 'text') {
            if (!text || typeof text !== 'string' || text.trim().length === 0) {
              throw new Error('Message text cannot be empty.');
            }
            if (text.length > 5000) {
              throw new Error('Message cannot exceed 5000 characters.');
            }
          } else {
            if (!attachments || !Array.isArray(attachments) || attachments.length === 0) {
              throw new Error(`Attachments are required for ${type} messages.`);
            }
          }

          // Persist in MongoDB before broadcasting; verifies membership and derives senderId from user
          const message = await chatService.sendMessage({
            conversationId,
            userId: user._id,
            type,
            text,
            attachments,
          });

          const messagePayload = message.toJSON ? message.toJSON() : message;

          idempotencyCache.set(cacheKey, {
            status: 'completed',
            message: messagePayload,
            timestamp: Date.now(),
          });
          resolveInFlight(messagePayload);

          const roomName = getConversationRoom(message.conversationId);

          // Broadcast to all sockets in conversation room (including sender's other devices)
          io.to(roomName).emit('new_message', {
            ...messagePayload,
            clientMsgId,
          });

          // Acknowledge delivery to sender socket
          if (typeof callback === 'function') {
            callback({
              success: true,
              data: messagePayload,
              clientMsgId,
            });
          }
          return;
        } catch (err) {
          idempotencyCache.delete(cacheKey);
          rejectInFlight(err);
          throw err;
        }
      }

      // If no clientMsgId was provided, validate and send directly
      const { conversationId, type = 'text', text, attachments } = payload;

      if (type === 'text') {
        if (!text || typeof text !== 'string' || text.trim().length === 0) {
          throw new Error('Message text cannot be empty.');
        }
        if (text.length > 5000) {
          throw new Error('Message cannot exceed 5000 characters.');
        }
      } else {
        if (!attachments || !Array.isArray(attachments) || attachments.length === 0) {
          throw new Error(`Attachments are required for ${type} messages.`);
        }
      }

      const message = await chatService.sendMessage({
        conversationId,
        userId: user._id,
        type,
        text,
        attachments,
      });

      const roomName = getConversationRoom(message.conversationId);
      const messagePayload = message.toJSON ? message.toJSON() : message;

      io.to(roomName).emit('new_message', messagePayload);

      if (typeof callback === 'function') {
        callback({
          success: true,
          data: messagePayload,
        });
      }
    } catch (err) {
      if (typeof callback === 'function') {
        callback({
          success: false,
          error: err.message || 'Failed to send message.',
          clientMsgId,
        });
      }
      socket.emit('message_error', {
        error: err.message || 'Failed to send message.',
        clientMsgId,
      });
    }
  });

  /**
   * edit_message
   * Updates message text and broadcasts message_updated to room
   */
  socket.on('edit_message', async (data = {}, callback) => {
    const payload = data && typeof data === 'object' ? data : {};

    try {
      if (!user || !user._id) {
        throw new Error('Unauthorized: Missing authenticated user.');
      }

      const { messageId, text } = payload;
      if (!messageId) {
        throw new Error('Message ID is required.');
      }
      if (!text || typeof text !== 'string' || text.trim().length === 0) {
        throw new Error('Message text cannot be empty.');
      }

      const updated = await chatService.editMessage({
        messageId,
        userId: user._id,
        text,
      });

      const roomName = getConversationRoom(updated.conversationId);
      const resPayload = updated.toJSON ? updated.toJSON() : updated;

      io.to(roomName).emit('message_updated', resPayload);

      if (typeof callback === 'function') {
        callback({
          success: true,
          data: resPayload,
        });
      }
    } catch (err) {
      if (typeof callback === 'function') {
        callback({
          success: false,
          error: err.message || 'Failed to edit message.',
        });
      }
      socket.emit('message_error', {
        error: err.message || 'Failed to edit message.',
      });
    }
  });

  /**
   * delete_message
   * Soft-deletes message and broadcasts message_deleted to room
   */
  socket.on('delete_message', async (data = {}, callback) => {
    const payload = data && typeof data === 'object' ? data : {};

    try {
      if (!user || !user._id) {
        throw new Error('Unauthorized: Missing authenticated user.');
      }

      const { messageId } = payload;
      if (!messageId) {
        throw new Error('Message ID is required.');
      }

      const result = await chatService.deleteMessage({
        messageId,
        userId: user._id,
      });

      const roomName = getConversationRoom(result.conversationId);
      const resPayload = {
        messageId: result._id.toString(),
        conversationId: result.conversationId.toString(),
        deletedAt: result.deletedAt,
      };

      io.to(roomName).emit('message_deleted', resPayload);

      if (typeof callback === 'function') {
        callback({
          success: true,
          data: resPayload,
        });
      }
    } catch (err) {
      if (typeof callback === 'function') {
        callback({
          success: false,
          error: err.message || 'Failed to delete message.',
        });
      }
      socket.emit('message_error', {
        error: err.message || 'Failed to delete message.',
      });
    }
  });

  /**
   * mark_read
   * Updates read receipt and broadcasts message_read to room
   */
  socket.on('mark_read', async (data = {}, callback) => {
    const payload = data && typeof data === 'object' ? data : {};

    try {
      if (!user || !user._id) {
        throw new Error('Unauthorized: Missing authenticated user.');
      }

      const { messageId } = payload;
      if (!messageId) {
        throw new Error('Message ID is required.');
      }

      const message = await chatService.markMessageAsRead({
        messageId,
        userId: user._id,
      });

      const roomName = getConversationRoom(message.conversationId);
      const readPayload = {
        messageId: message._id.toString(),
        conversationId: message.conversationId.toString(),
        reader: {
          _id: user._id,
          name: user.name,
        },
        readAt: new Date(),
      };

      io.to(roomName).emit('message_read', readPayload);

      if (typeof callback === 'function') {
        callback({
          success: true,
          data: readPayload,
        });
      }
    } catch (err) {
      if (typeof callback === 'function') {
        callback({
          success: false,
          error: err.message || 'Failed to mark message as read.',
        });
      }
      socket.emit('message_error', {
        error: err.message || 'Failed to mark message as read.',
      });
    }
  });
};

module.exports = {
  registerMessageHandlers,
  resetIdempotencyCache,
  cleanupIdempotencyCache,
};
