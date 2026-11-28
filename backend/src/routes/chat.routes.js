const express = require('express');
const chatController = require('../controllers/chat.controller');
const { authenticate } = require('../middleware/auth.middleware');
const validate = require('../middleware/validate.middleware');
const {
  getConversationSchema,
  createConversationSchema,
  getMessagesSchema,
  sendMessageSchema,
  editMessageSchema,
  deleteMessageSchema,
  readReceiptSchema,
  presignUploadSchema,
  downloadUrlSchema,
} = require('../validators/chat.validator');

const router = express.Router();

// All chat routes strictly require authentication
router.use(authenticate);

// 1. Conversation routes
router.get('/conversation', validate(getConversationSchema), chatController.getConversation);
router.post('/conversation', validate(createConversationSchema), chatController.createConversation);

// 2. Message routes
router.get('/messages', validate(getMessagesSchema), chatController.getMessages);
router.post('/messages', validate(sendMessageSchema), chatController.sendMessage);
router.patch('/messages/:id', validate(editMessageSchema), chatController.editMessage);
router.delete('/messages/:id', validate(deleteMessageSchema), chatController.deleteMessage);
router.post('/messages/:id/read', validate(readReceiptSchema), chatController.markAsRead);

// 3. Backblaze B2 Media Storage routes
router.post('/uploads/presign', validate(presignUploadSchema), chatController.presignUpload);
router.post('/attachments/download-url', validate(downloadUrlSchema), chatController.getAttachmentDownloadUrl);

module.exports = router;
