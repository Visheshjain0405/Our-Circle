const mongoose = require('mongoose');
const Conversation = require('../models/conversation.model');
const Message = require('../models/message.model');
const User = require('../models/user.model');
const AppError = require('../utils/appError');
const { storageService } = require('./storage.service');
const notificationService = require('./notification.service');

class ChatService {
  /**
   * Helper to retrieve or verify a conversation and check user membership.
   */
  async getVerifiedConversation(conversationId, userId) {
    let conversation;

    if (conversationId) {
      if (!mongoose.Types.ObjectId.isValid(conversationId)) {
        throw new AppError('Invalid conversation ID format.', 400);
      }
      conversation = await Conversation.findById(conversationId);
      if (!conversation) {
        throw new AppError('Conversation not found.', 404);
      }
    } else {
      conversation = await Conversation.findOne({ type: 'group' });
      if (!conversation) {
        // Auto-initialize group conversation for circle if none exists
        conversation = await this.initializeCircleConversation(userId);
        return conversation;
      }
    }

    const isMember = conversation.members.some((m) => {
      const id = m._id ? m._id.toString() : m.toString();
      return id === userId.toString();
    });

    if (!isMember) {
      throw new AppError('Access denied. You are not a member of this conversation.', 403);
    }

    return conversation;
  }

  /**
   * Initialize circle group conversation with active users.
   */
  async initializeCircleConversation(creatorId) {
    const activeUsers = await User.find({ isActive: true }).select('_id');
    const memberSet = new Set([creatorId.toString()]);
    activeUsers.forEach((u) => memberSet.add(u._id.toString()));

    try {
      const conversation = await Conversation.create({
        name: 'Our Circle',
        type: 'group',
        members: Array.from(memberSet),
      });

      return await Conversation.findById(conversation._id).populate(
        'members',
        'name email avatar isActive'
      );
    } catch (err) {
      if (err.code === 11000) {
        // Another concurrent request created it, retrieve it
        return await Conversation.findOne({ type: 'group' }).populate(
          'members',
          'name email avatar isActive'
        );
      }
      throw err;
    }
  }

  /**
   * GET /api/v1/chat/conversation
   */
  async getConversation(userId, conversationId) {
    const conversation = await this.getVerifiedConversation(conversationId, userId);

    return await Conversation.findById(conversation._id)
      .populate('members', 'name email avatar isActive')
      .populate({
        path: 'lastMessage',
        select: 'text type senderId createdAt attachments',
        populate: {
          path: 'senderId',
          select: 'name avatar',
        },
      });
  }

  /**
   * Explicit creation of group conversation (preventing duplicates).
   */
  async createGroupConversation(userId, data = {}) {
    const existing = await Conversation.findOne({ type: 'group' });
    if (existing) {
      throw new AppError('A group conversation already exists.', 409);
    }

    const memberSet = new Set([userId.toString()]);
    if (Array.isArray(data.members)) {
      data.members.forEach((m) => memberSet.add(m.toString()));
    }

    const conversation = await Conversation.create({
      name: data.name || 'Our Circle',
      type: 'group',
      members: Array.from(memberSet),
    });

    return await Conversation.findById(conversation._id).populate(
      'members',
      'name email avatar isActive'
    );
  }

  /**
   * GET /api/v1/chat/messages?limit=30&cursor=...
   */
  async getMessages({ conversationId, userId, limit = 30, cursor }) {
    const conversation = await this.getVerifiedConversation(conversationId, userId);

    const query = {
      conversationId: conversation._id,
      deletedAt: null,
    };

    if (cursor) {
      const cursorDate = new Date(cursor);
      if (!isNaN(cursorDate.getTime())) {
        query.createdAt = { $lt: cursorDate };
      } else if (mongoose.Types.ObjectId.isValid(cursor) && cursor.length === 24) {
        const cursorDoc = await Message.findById(cursor);
        if (cursorDoc) {
          query.createdAt = { $lt: cursorDoc.createdAt };
        } else {
          query._id = { $lt: new mongoose.Types.ObjectId(cursor) };
        }
      }
    }

    // Fetch limit + 1 to detect hasMore
    const rawMessages = await Message.find(query)
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit + 1)
      .populate('senderId', 'name email avatar');

    const hasMore = rawMessages.length > limit;
    const batch = hasMore ? rawMessages.slice(0, limit) : rawMessages;

    const nextCursor =
      hasMore && batch.length > 0 ? batch[batch.length - 1].createdAt.toISOString() : null;

    // Return messages in chronological order (oldest to newest within this batch)
    const chronologicalMessages = [...batch].reverse();

    return {
      messages: chronologicalMessages,
      pagination: {
        limit,
        hasMore,
        nextCursor,
      },
    };
  }

  /**
   * POST /api/v1/chat/messages
   */
  async sendMessage({ conversationId, userId, type = 'text', text, attachments }) {
    const conversation = await this.getVerifiedConversation(conversationId, userId);

    // Business validation
    if (type === 'text') {
      if (!text || text.trim().length === 0) {
        throw new AppError('Message text cannot be empty.', 400);
      }
    } else {
      if (!attachments || attachments.length === 0) {
        throw new AppError(`At least one attachment is required for ${type} messages.`, 400);
      }

      for (const att of attachments) {
        const attKey = att.objectKey || att.key;
        if (!attKey) {
          throw new AppError('Attachment key is required.', 400);
        }

        if (attKey.includes('..')) {
          throw new AppError('Invalid attachment key: path traversal not allowed.', 400);
        }

        const mType = att.mediaType || att.type;

        // Verify that keys following conversation prefixes strictly belong to this conversation
        if (attKey.startsWith('our-circle/conversations/') || attKey.startsWith('conversations/')) {
          const belongs = storageService.verifyObjectKeyBelongsToConversation(
            attKey,
            conversation._id
          );
          if (!belongs) {
            throw new AppError('Attachment object key does not belong to this conversation.', 403);
          }

          // Verify the uploaded object actually exists before its metadata is accepted
          const meta = await storageService.getObjectMetadata(attKey);
          if (!meta.exists) {
            throw new AppError(
              'Attachment object not found in storage. Please upload the file before sending.',
              400
            );
          }
          if (mType === 'image') {
            storageService.validateStoredImageMetadata(meta, attKey);
            att.size = meta.contentLength;
          }
        }

        if (mType && storageService.isMediaTypeSupported(mType)) {
          storageService.validateMedia({
            mediaType: mType,
            mimeType: att.mimeType,
            size: att.size,
            filename: att.filename,
          });
        }
      }
    }

    // 1. Save Message
    const message = await Message.create({
      conversationId: conversation._id,
      senderId: userId, // derived strictly from authenticated user
      type,
      text: text ? text.trim() : null,
      attachments: attachments || [],
      readBy: [{ userId, readAt: new Date() }],
    });

    // 2. Update Conversation lastMessage & lastMessageAt for consistency
    await Conversation.findByIdAndUpdate(conversation._id, {
      lastMessage: message._id,
      lastMessageAt: message.createdAt,
    });

    // Populate sender details for immediate frontend rendering
    await message.populate('senderId', 'name email avatar');

    // 3. Dispatch persistent in-app and push notification to circle members (non-blocking)
    try {
      const senderName = message.senderId?.name || 'A circle member';
      const hasImages = (message.attachments || []).some(
        (a) => (a.mediaType || a.type) === 'image'
      );
      let previewText = '';
      if (message.text && message.text.trim().length > 0) {
        previewText =
          message.text.length > 80 ? `${message.text.substring(0, 80)}…` : message.text;
      } else if (hasImages) {
        previewText = '📷 Sent a photo';
      } else {
        previewText = 'Sent an attachment';
      }

      const safeDescription = hasImages
        ? `${senderName} shared a photo.`
        : `${senderName} sent you a message.`;

      notificationService.notifyCircleMembers({
        actorId: userId,
        type: 'chat_message',
        title: 'New message',
        body: safeDescription,
        entityType: 'message',
        entityId: message._id,
        metadata: {
          messageId: message._id,
          conversationId: conversation._id,
          hasAttachments: (message.attachments || []).length > 0,
          hasImages,
          senderName,
          previewText: `${senderName}: ${previewText}`,
        },
        deduplicationKeyPrefix: `msg_${message._id}`,
      }).catch((notifErr) => {
        console.warn('[Chat] Failed to dispatch chat notification:', notifErr.message);
      });
    } catch (notifErr) {
      console.warn('[Chat] Notification dispatch error:', notifErr.message);
    }

    return message;
  }

  /**
   * PATCH /api/v1/chat/messages/:id
   */
  async editMessage({ messageId, userId, text }) {
    if (!mongoose.Types.ObjectId.isValid(messageId)) {
      throw new AppError('Invalid message ID format.', 400);
    }

    const message = await Message.findById(messageId);
    if (!message || message.deletedAt) {
      throw new AppError('Message not found.', 404);
    }

    // Verify conversation membership
    await this.getVerifiedConversation(message.conversationId, userId);

    // Verify ownership
    if (message.senderId.toString() !== userId.toString()) {
      throw new AppError('You can only edit your own messages.', 403);
    }

    if (!text || text.trim().length === 0) {
      throw new AppError('Message text cannot be empty.', 400);
    }

    message.text = text.trim();
    message.editedAt = new Date();
    await message.save();

    await message.populate('senderId', 'name email avatar');
    return message;
  }

  /**
   * DELETE /api/v1/chat/messages/:id
   */
  async deleteMessage({ messageId, userId }) {
    if (!mongoose.Types.ObjectId.isValid(messageId)) {
      throw new AppError('Invalid message ID format.', 400);
    }

    const message = await Message.findById(messageId);
    if (!message || message.deletedAt) {
      throw new AppError('Message not found.', 404);
    }

    // Verify conversation membership
    await this.getVerifiedConversation(message.conversationId, userId);

    // Verify ownership
    if (message.senderId.toString() !== userId.toString()) {
      throw new AppError('You can only delete your own messages.', 403);
    }

    // Soft delete: clear sensitive body and mark timestamp
    message.deletedAt = new Date();
    message.text = null;
    message.attachments = [];
    await message.save();

    // Maintain conversation consistency: if this was lastMessage, update conversation
    const conversation = await Conversation.findById(message.conversationId);
    const lastMsgId = conversation?.lastMessage?._id || conversation?.lastMessage;
    if (conversation && lastMsgId && lastMsgId.toString() === message._id.toString()) {
      const latestMessage = await Message.findOne({
        conversationId: message.conversationId,
        deletedAt: null,
      }).sort({ createdAt: -1 });

      await Conversation.findByIdAndUpdate(message.conversationId, {
        lastMessage: latestMessage ? latestMessage._id : null,
        lastMessageAt: latestMessage ? latestMessage.createdAt : null,
      });
    }

    return {
      _id: message._id,
      conversationId: message.conversationId,
      deletedAt: message.deletedAt,
    };
  }

  /**
   * POST /api/v1/chat/messages/:id/read
   */
  async markMessageAsRead({ messageId, userId }) {
    if (!mongoose.Types.ObjectId.isValid(messageId)) {
      throw new AppError('Invalid message ID format.', 400);
    }

    const message = await Message.findById(messageId);
    if (!message || message.deletedAt) {
      throw new AppError('Message not found.', 404);
    }

    // Verify conversation membership
    await this.getVerifiedConversation(message.conversationId, userId);

    const alreadyRead = message.readBy.some(
      (r) => r.userId.toString() === userId.toString()
    );

    if (!alreadyRead) {
      message.readBy.push({
        userId,
        readAt: new Date(),
      });
      await message.save();
    }

    await message.populate('senderId', 'name email avatar');
    return message;
  }

  /**
   * POST /api/v1/chat/uploads/presign
   * Generate short-lived presigned PUT upload URL for an attachment.
   */
  async getPresignedUploadUrl({ conversationId, userId, filename, mimeType, size, mediaType }) {
    // 1. Verify user belongs to conversation
    const conversation = await this.getVerifiedConversation(conversationId, userId);

    // 2. Validate media parameters & size limits
    storageService.validateMedia({ mediaType, mimeType, size, filename });

    // 3. Generate presigned upload URL
    const presignedData = await storageService.generatePresignedUploadUrl({
      conversationId: conversation._id.toString(),
      filename,
      mimeType,
      size,
      mediaType,
    });

    return presignedData;
  }

  /**
   * POST /api/v1/chat/attachments/download-url
   * Generate short-lived presigned GET download URL for an attachment in an existing message.
   */
  async getAttachmentDownloadUrl({ conversationId, userId, objectKey }) {
    // 1. Verify user belongs to conversation
    const conversation = await this.getVerifiedConversation(conversationId, userId);

    // 2. Verify object key belongs to this conversation
    const belongsToConversation = storageService.verifyObjectKeyBelongsToConversation(
      objectKey,
      conversation._id
    );
    if (!belongsToConversation) {
      throw new AppError('Invalid object key for this conversation.', 403);
    }

    // 3. Verify requested object key belongs to an attachment in an existing message in that conversation
    const message = await Message.findOne({
      conversationId: conversation._id,
      deletedAt: null,
      $or: [
        { 'attachments.key': objectKey },
        { 'attachments.objectKey': objectKey },
      ],
    });

    if (!message) {
      throw new AppError('Attachment not found or message was deleted.', 404);
    }

    // 4. Generate presigned download URL
    const presignedData = await storageService.generatePresignedDownloadUrl({
      objectKey,
    });

    return presignedData;
  }
}

module.exports = new ChatService();
