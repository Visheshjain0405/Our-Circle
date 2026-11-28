const asyncHandler = require('../utils/asyncHandler');
const chatService = require('../services/chat.service');

const getConversation = asyncHandler(async (req, res) => {
  const conversation = await chatService.getConversation(
    req.user._id,
    req.query?.conversationId
  );

  res.status(200).json({
    success: true,
    data: conversation,
  });
});

const createConversation = asyncHandler(async (req, res) => {
  const conversation = await chatService.createGroupConversation(req.user._id, req.body);

  res.status(201).json({
    success: true,
    message: 'Conversation created successfully',
    data: conversation,
  });
});

const getMessages = asyncHandler(async (req, res) => {
  const { limit, cursor, conversationId } = req.query;
  const result = await chatService.getMessages({
    conversationId,
    userId: req.user._id,
    limit: limit !== undefined ? parseInt(limit, 10) : 30,
    cursor,
  });

  res.status(200).json({
    success: true,
    data: result.messages,
    pagination: result.pagination,
  });
});

const sendMessage = asyncHandler(async (req, res) => {
  const { conversationId, type, text, attachments } = req.body;
  const message = await chatService.sendMessage({
    conversationId,
    userId: req.user._id,
    type,
    text,
    attachments,
  });

  res.status(201).json({
    success: true,
    message: 'Message sent successfully',
    data: message,
  });
});

const editMessage = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { text } = req.body;
  const message = await chatService.editMessage({
    messageId: id,
    userId: req.user._id,
    text,
  });

  res.status(200).json({
    success: true,
    message: 'Message updated successfully',
    data: message,
  });
});

const deleteMessage = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const result = await chatService.deleteMessage({
    messageId: id,
    userId: req.user._id,
  });

  res.status(200).json({
    success: true,
    message: 'Message deleted successfully',
    data: result,
  });
});

const markAsRead = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const message = await chatService.markMessageAsRead({
    messageId: id,
    userId: req.user._id,
  });

  res.status(200).json({
    success: true,
    message: 'Message marked as read',
    data: message,
  });
});

const presignUpload = asyncHandler(async (req, res) => {
  const { conversationId, filename, mimeType, size, mediaType } = req.body;
  const result = await chatService.getPresignedUploadUrl({
    conversationId,
    userId: req.user._id,
    filename,
    mimeType,
    size,
    mediaType,
  });

  res.status(200).json({
    success: true,
    data: result,
  });
});

const getAttachmentDownloadUrl = asyncHandler(async (req, res) => {
  const { conversationId, objectKey } = req.body;
  const result = await chatService.getAttachmentDownloadUrl({
    conversationId,
    userId: req.user._id,
    objectKey,
  });

  res.status(200).json({
    success: true,
    data: result,
  });
});

module.exports = {
  getConversation,
  createConversation,
  getMessages,
  sendMessage,
  editMessage,
  deleteMessage,
  markAsRead,
  presignUpload,
  getAttachmentDownloadUrl,
};
