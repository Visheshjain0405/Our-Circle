/**
 * Socket Room Utilities
 * Provides consistent room naming conventions across all socket handlers.
 */

const CIRCLE_ROOM = 'our-circle';

/**
 * Returns canonical room name for a conversation
 * @param {string|import('mongoose').Types.ObjectId} conversationId
 * @returns {string}
 */
const getConversationRoom = (conversationId) => {
  const idStr = conversationId?._id ? conversationId._id.toString() : conversationId?.toString();
  return `conversation:${idStr}`;
};

/**
 * Returns canonical room name for the private circle
 * @returns {string}
 */
const getCircleRoom = () => CIRCLE_ROOM;

/**
 * Returns canonical room name for a specific user (for multi-device private delivery)
 * @param {string|import('mongoose').Types.ObjectId} userId
 * @returns {string}
 */
const getUserRoom = (userId) => {
  const idStr = userId?._id ? userId._id.toString() : userId?.toString();
  return `user:${idStr}`;
};

module.exports = {
  CIRCLE_ROOM,
  getConversationRoom,
  getCircleRoom,
  getUserRoom,
};
