const { verifyAccessToken } = require('../utils/jwt');
const User = require('../models/user.model');

/**
 * Socket.IO Authentication Middleware
 * Validates JWT access token on connection handshake and attaches authenticated user to socket.data.user
 */
const socketAuth = async (socket, next) => {
  try {
    let token = socket.handshake.auth?.token;

    // Optional fallback to Authorization header if not provided in auth payload
    if (!token && socket.handshake.headers?.authorization) {
      const authHeader = socket.handshake.headers.authorization;
      if (authHeader.startsWith('Bearer ')) {
        token = authHeader.split(' ')[1];
      } else {
        token = authHeader;
      }
    }

    if (!token || typeof token !== 'string') {
      return next(new Error('Authentication error: Missing token.'));
    }

    let decoded;
    try {
      decoded = verifyAccessToken(token);
    } catch (err) {
      if (err.name === 'TokenExpiredError') {
        return next(new Error('Authentication error: Token expired.'));
      }
      return next(new Error('Authentication error: Invalid token.'));
    }

    if (!decoded || !decoded.userId) {
      return next(new Error('Authentication error: Invalid token payload.'));
    }

    // Always fetch user from database based on decoded token; never trust arbitrary payload
    const user = await User.findById(decoded.userId);
    if (!user) {
      return next(new Error('Authentication error: User not found.'));
    }

    if (!user.isActive) {
      return next(new Error('Authentication error: Account deactivated.'));
    }

    // Attach verified user information to socket data
    socket.data.user = user.toJSON();
    next();
  } catch (err) {
    console.error('Socket authentication exception:', err.message);
    next(new Error('Authentication error: Connection unauthorized.'));
  }
};

module.exports = socketAuth;
