/**
 * Online Presence Handler
 * Tracks connected sockets per user to support multi-device sessions and accurate online/offline events.
 * Presence events are strictly restricted to authorized circle members and excluded from self-echoing.
 */

// Map of userId string -> Set of socket IDs
const onlineUsers = new Map();

/**
 * Handle new socket connection for presence tracking
 * @param {import('socket.io').Server} io
 * @param {import('socket.io').Socket} socket
 */
const handleUserConnect = (io, socket) => {
  const user = socket.data?.user;
  if (!user || !user._id) return;

  // Security Check: Only track and announce presence for authorized circle members
  if (!socket.data?.isCircleMember) return;

  const userId = user._id.toString();
  const existingSockets = onlineUsers.get(userId);

  if (!existingSockets || existingSockets.size === 0) {
    // User is coming online for the first time
    onlineUsers.set(userId, new Set([socket.id]));
    // Strictly broadcast only to other circle members (excluding connecting socket)
    socket.to('our-circle').emit('user_online', {
      userId,
      user: {
        _id: user._id,
        name: user.name,
        avatar: user.avatar,
      },
    });
  } else {
    // Additional device/tab connected; add to set without duplicate online broadcast
    existingSockets.add(socket.id);
  }
};

/**
 * Handle socket disconnection for presence tracking
 * @param {import('socket.io').Server} io
 * @param {import('socket.io').Socket} socket
 */
const handleUserDisconnect = (io, socket) => {
  const user = socket.data?.user;
  if (!user || !user._id) return;

  if (!socket.data?.isCircleMember) return;

  const userId = user._id.toString();
  const existingSockets = onlineUsers.get(userId);

  if (existingSockets) {
    existingSockets.delete(socket.id);

    // If no sockets remain, user is officially offline
    if (existingSockets.size === 0) {
      onlineUsers.delete(userId);
      // Strictly broadcast only to circle members
      socket.to('our-circle').emit('user_offline', {
        userId,
      });
    }
  }
};

/**
 * Returns array of currently online user IDs
 */
const getOnlineUserIds = () => Array.from(onlineUsers.keys());

/**
 * Checks if a specific user is currently online
 */
const isUserOnline = (userId) => {
  if (!userId) return false;
  const sockets = onlineUsers.get(userId.toString());
  return !!sockets && sockets.size > 0;
};

/**
 * Resets presence state (used in testing and graceful shutdown)
 */
const resetPresence = () => {
  onlineUsers.clear();
};

/**
 * Register presence socket events
 * @param {import('socket.io').Server} io
 * @param {import('socket.io').Socket} socket
 */
const registerPresenceHandlers = (io, socket) => {
  socket.on('get_online_users', (callback) => {
    if (typeof callback !== 'function') return;

    // Security: Unrelated authenticated users cannot query private circle presence
    if (!socket.data?.isCircleMember) {
      return callback({
        success: false,
        error: 'Access denied: You are not an authorized circle member.',
      });
    }

    callback({
      success: true,
      onlineUserIds: getOnlineUserIds(),
    });
  });
};

module.exports = {
  handleUserConnect,
  handleUserDisconnect,
  getOnlineUserIds,
  isUserOnline,
  resetPresence,
  registerPresenceHandlers,
};
