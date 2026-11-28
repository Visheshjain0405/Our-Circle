const { getUserRoom } = require('../room.utils');

/**
 * Helper to emit a notification event to all connected sockets/devices of a specific user
 * @param {string|import('mongoose').Types.ObjectId} userId
 * @param {string} eventName
 * @param {object} payload
 */
const emitNotificationToUser = (userId, eventName, payload) => {
  if (!userId) return;
  try {
    const { getIO } = require('../index');
    const io = getIO();
    if (io) {
      io.to(getUserRoom(userId)).emit(eventName, payload);
    }
  } catch (err) {
    console.warn(`[NotificationSocket] Failed to emit ${eventName} to user ${userId}:`, err.message);
  }
};

/**
 * Helper to broadcast updated unread count to all connected devices of a specific user
 * @param {string|import('mongoose').Types.ObjectId} userId
 * @param {number} unreadCount
 */
const broadcastUnreadCount = (userId, unreadCount) => {
  emitNotificationToUser(userId, 'notification:unread_count', { unreadCount });
};

/**
 * Registers notification socket event handlers.
 * Enforces that clients cannot emit server-authoritative notification events directly.
 * @param {import('socket.io').Server} io
 * @param {import('socket.io').Socket} socket
 */
const registerNotificationHandlers = (io, socket) => {
  const disallowedEvents = [
    'notification:new',
    'notification:read',
    'notification:read_all',
    'notification:deleted',
    'notification:unread_count',
  ];

  for (const eventName of disallowedEvents) {
    socket.on(eventName, () => {
      console.warn(
        `[NotificationSocket] Blocked unauthorized client emission of authoritative event '${eventName}' from socket ${socket.id}`
      );
      socket.emit('error', {
        code: 'UNAUTHORIZED_EVENT',
        message: `Client is not authorized to emit '${eventName}'.`,
      });
    });
  }
};

module.exports = {
  emitNotificationToUser,
  broadcastUnreadCount,
  registerNotificationHandlers,
};
