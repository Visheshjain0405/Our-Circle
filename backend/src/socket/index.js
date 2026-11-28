const { Server } = require('socket.io');
const socketAuth = require('./socketAuth');
const env = require('../config/env');
const Conversation = require('../models/conversation.model');
const { registerConversationHandlers } = require('./handlers/conversation.handler');
const {
  registerMessageHandlers,
  resetIdempotencyCache,
} = require('./handlers/message.handler');
const { registerTypingHandlers } = require('./handlers/typing.handler');
const {
  handleUserConnect,
  handleUserDisconnect,
  registerPresenceHandlers,
  resetPresence,
} = require('./handlers/presence.handler');
const { registerGalleryHandlers } = require('./handlers/gallery.handler');
const { registerNotificationHandlers } = require('./handlers/notification.handler');
const { getUserRoom } = require('./room.utils');

let io = null;

/**
 * Initializes and configures Socket.IO server with authentication and modular event handlers
 * @param {import('http').Server} httpServer
 */
const initSocket = (httpServer) => {
  io = new Server(httpServer, {
    cors: {
      origin: env.CORS_ORIGIN === '*' ? true : env.CORS_ORIGIN,
      methods: ['GET', 'POST'],
      credentials: true,
    },
    pingTimeout: 30000,
    pingInterval: 25000,
  });

  // Register JWT authentication middleware for all incoming socket connections
  io.use(socketAuth);

  io.on('connection', async (socket) => {
    const user = socket.data?.user;
    if (user) {
      console.log(`[Socket] User connected: ${user.name} (${user._id}) | Socket ID: ${socket.id}`);
    }

    // Determine circle membership to securely isolate presence and room broadcasts
    try {
      const circleConv = await Conversation.findOne({ type: 'group' });
      if (circleConv && circleConv.isMember(user?._id)) {
        socket.data.isCircleMember = true;
        socket.join('our-circle');
      } else {
        socket.data.isCircleMember = false;
      }
    } catch {
      socket.data.isCircleMember = false;
    }

    // Private user room for targeted notifications and multi-device sync
    if (user && user._id) {
      socket.join(getUserRoom(user._id));
    }

    // 1. Online Presence: track connection and emit user_online on initial device connection
    handleUserConnect(io, socket);

    // 2. Register modular handlers for rooms, messaging, typing, presence, gallery, and notifications
    registerConversationHandlers(io, socket);
    registerMessageHandlers(io, socket);
    registerTypingHandlers(io, socket);
    registerPresenceHandlers(io, socket);
    registerGalleryHandlers(io, socket);
    registerNotificationHandlers(io, socket);

    // 3. Handle disconnection
    socket.on('disconnect', (reason) => {
      if (user) {
        console.log(`[Socket] User disconnected: ${user.name} (${user._id}) | Reason: ${reason}`);
      }
      handleUserDisconnect(io, socket);
    });

    socket.on('error', (err) => {
      console.error(`[Socket] Error on socket ${socket.id}:`, err.message);
    });
  });

  return io;
};

/**
 * Returns the initialized Socket.IO server instance
 */
const getIO = () => {
  if (!io) {
    throw new Error('Socket.IO has not been initialized. Please call initSocket first.');
  }
  return io;
};

/**
 * Closes Socket.IO server connections gracefully and resets presence & idempotency caches
 */
const closeSocket = async () => {
  if (io) {
    resetPresence();
    resetIdempotencyCache();
    await new Promise((resolve) => {
      io.close(() => {
        console.log('[Socket] Socket.IO server closed.');
        resolve();
      });
    });
    io = null;
  }
};

module.exports = {
  initSocket,
  getIO,
  closeSocket,
};
