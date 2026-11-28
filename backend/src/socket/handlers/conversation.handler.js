const chatService = require('../../services/chat.service');
const { getConversationRoom } = require('../room.utils');

/**
 * Register Conversation Room Handlers
 * @param {import('socket.io').Server} io
 * @param {import('socket.io').Socket} socket
 */
const registerConversationHandlers = (io, socket) => {
  const user = socket.data?.user;

  /**
   * join_conversation
   * Authenticates membership via database lookup before subscribing socket to the room
   */
  socket.on('join_conversation', async (data = {}, callback) => {
    const payload = data && typeof data === 'object' ? data : {};

    try {
      if (!user || !user._id) {
        throw new Error('Unauthorized: Missing authenticated user.');
      }

      // If conversationId is omitted, defaults to circle group conversation
      const conversationId = payload.conversationId;

      // Database verification: checks existence and membership
      const conversation = await chatService.getVerifiedConversation(
        conversationId,
        user._id
      );

      const roomName = getConversationRoom(conversation._id);
      socket.join(roomName);

      if (typeof callback === 'function') {
        callback({
          success: true,
          conversationId: conversation._id.toString(),
          room: roomName,
        });
      }
    } catch (err) {
      if (typeof callback === 'function') {
        callback({
          success: false,
          error: err.message || 'Failed to join conversation room.',
        });
      }
      socket.emit('conversation_error', {
        error: err.message || 'Unauthorized conversation subscription.',
      });
    }
  });

  /**
   * leave_conversation
   * Unsubscribes socket from conversation room with membership verification
   */
  socket.on('leave_conversation', async (data = {}, callback) => {
    const payload = data && typeof data === 'object' ? data : {};

    try {
      if (!user || !user._id) {
        throw new Error('Unauthorized: Missing authenticated user.');
      }

      const conversation = await chatService.getVerifiedConversation(
        payload.conversationId,
        user._id
      );

      const roomName = getConversationRoom(conversation._id);
      socket.leave(roomName);

      if (typeof callback === 'function') {
        callback({
          success: true,
          conversationId: conversation._id.toString(),
        });
      }
    } catch (err) {
      if (typeof callback === 'function') {
        callback({
          success: false,
          error: err.message || 'Failed to leave conversation room.',
        });
      }
      socket.emit('conversation_error', {
        error: err.message || 'Unauthorized conversation operation.',
      });
    }
  });
};

module.exports = {
  registerConversationHandlers,
};
