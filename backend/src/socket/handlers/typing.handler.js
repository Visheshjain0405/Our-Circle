const chatService = require('../../services/chat.service');
const { getConversationRoom } = require('../room.utils');

/**
 * Register Typing Indicator Handlers
 * @param {import('socket.io').Server} io
 * @param {import('socket.io').Socket} socket
 */
const registerTypingHandlers = (io, socket) => {
  const user = socket.data?.user;

  /**
   * typing_start
   * Emits typing indicator to other members in the conversation
   */
  socket.on('typing_start', async (data = {}, callback) => {
    const payload = data && typeof data === 'object' ? data : {};

    try {
      if (!user || !user._id) {
        throw new Error('Unauthorized: Missing authenticated user.');
      }

      const conversationId = payload.conversationId;
      // Verify conversation membership without saving any database records
      const conversation = await chatService.getVerifiedConversation(
        conversationId,
        user._id
      );

      const roomName = getConversationRoom(conversation._id);
      // socket.to excludes the sender's own socket
      socket.to(roomName).emit('typing_start', {
        conversationId: conversation._id.toString(),
        user: {
          _id: user._id,
          name: user.name,
          avatar: user.avatar,
        },
      });

      if (typeof callback === 'function') {
        callback({ success: true });
      }
    } catch (err) {
      if (typeof callback === 'function') {
        callback({
          success: false,
          error: err.message || 'Unauthorized typing event.',
        });
      }
      socket.emit('typing_error', {
        error: err.message || 'Unauthorized typing event.',
      });
    }
  });

  /**
   * typing_stop
   * Emits typing stop indicator to other members in the conversation
   */
  socket.on('typing_stop', async (data = {}, callback) => {
    const payload = data && typeof data === 'object' ? data : {};

    try {
      if (!user || !user._id) {
        throw new Error('Unauthorized: Missing authenticated user.');
      }

      const conversationId = payload.conversationId;
      const conversation = await chatService.getVerifiedConversation(
        conversationId,
        user._id
      );

      const roomName = getConversationRoom(conversation._id);
      // socket.to excludes the sender's own socket
      socket.to(roomName).emit('typing_stop', {
        conversationId: conversation._id.toString(),
        user: {
          _id: user._id,
          name: user.name,
        },
      });

      if (typeof callback === 'function') {
        callback({ success: true });
      }
    } catch (err) {
      if (typeof callback === 'function') {
        callback({
          success: false,
          error: err.message || 'Unauthorized typing event.',
        });
      }
      socket.emit('typing_error', {
        error: err.message || 'Unauthorized typing event.',
      });
    }
  });
};

module.exports = {
  registerTypingHandlers,
};
