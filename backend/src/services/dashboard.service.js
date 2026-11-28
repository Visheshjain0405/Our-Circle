const mongoose = require('mongoose');
const Conversation = require('../models/conversation.model');
const Message = require('../models/message.model');
const Album = require('../models/album.model');
const AppError = require('../utils/appError');
const { isUserOnline } = require('../socket/handlers/presence.handler');

class DashboardService {
  /**
   * Retrieves consolidated dashboard data derived strictly from real database records.
   * Enforces circle membership and provides real-time online presence statuses.
   *
   * @param {string|mongoose.Types.ObjectId} userId
   * @returns {Promise<object>}
   */
  async getDashboardData(userId) {
    if (!userId) {
      throw new AppError('Authentication required.', 401);
    }

    // 1. Fetch group conversation (The Circle)
    const conversation = await Conversation.findOne({ type: 'group' })
      .populate('members', 'name email avatar isActive createdAt');

    if (conversation) {
      const isMember = conversation.members.some((m) => {
        const mId = m._id ? m._id.toString() : m.toString();
        return mId === userId.toString();
      });

      if (!isMember) {
        throw new AppError('Access denied. You are not a member of this circle.', 403);
      }
    }

    // Map members and assign real online presence
    const members = (conversation?.members || []).map((m) => {
      const idStr = m._id ? m._id.toString() : m.toString();
      const online = isUserOnline(idStr);
      return {
        _id: idStr,
        name: m.name || 'Friend',
        email: m.email || '',
        avatar: m.avatar || null,
        isActive: m.isActive !== false,
        isOnline: online,
      };
    });

    const onlineCount = members.filter((m) => m.isOnline).length;

    const circle = {
      _id: conversation?._id?.toString() || null,
      name: conversation?.name || 'Our Circle',
      memberCount: members.length,
      onlineCount,
    };

    // 2. Query real albums & extract real recent photos
    const albums = await Album.find()
      .sort({ lastPhotoAddedAt: -1, createdAt: -1 })
      .populate('createdBy', 'name email avatar')
      .populate('photos.uploadedBy', 'name email avatar')
      .lean();

    const totalAlbums = albums.length;
    let totalPhotos = 0;
    const allPhotos = [];

    for (const alb of albums) {
      const photoList = Array.isArray(alb.photos) ? alb.photos : [];
      totalPhotos += photoList.length;

      for (const p of photoList) {
        allPhotos.push({
          _id: p._id?.toString(),
          albumId: alb._id?.toString(),
          albumName: alb.name,
          objectKey: p.objectKey || p.key,
          filename: p.filename || 'photo.jpg',
          mimeType: p.mimeType || 'image/jpeg',
          caption: p.caption || null,
          uploadedBy: p.uploadedBy
            ? {
                _id: p.uploadedBy._id?.toString(),
                name: p.uploadedBy.name,
                avatar: p.uploadedBy.avatar,
              }
            : null,
          createdAt: p.createdAt || alb.createdAt,
        });
      }
    }

    // Sort all real photos newest first
    allPhotos.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const recentPhotos = allPhotos.slice(0, 6);

    // 3. Query real recent messages from the group conversation
    let recentMessages = [];
    let totalMessages = 0;

    if (conversation) {
      const [messages, msgCount] = await Promise.all([
        Message.find({ conversationId: conversation._id, deletedAt: null })
          .sort({ createdAt: -1 })
          .limit(5)
          .populate('senderId', 'name email avatar')
          .lean(),
        Message.countDocuments({ conversationId: conversation._id, deletedAt: null }),
      ]);

      totalMessages = msgCount;

      recentMessages = messages.map((m) => {
        const hasImages = Array.isArray(m.attachments) && m.attachments.some((a) => a.type === 'image');
        return {
          _id: m._id?.toString(),
          sender: m.senderId
            ? {
                _id: m.senderId._id?.toString(),
                name: m.senderId.name,
                avatar: m.senderId.avatar,
              }
            : null,
          text: m.text || null,
          hasImages,
          attachmentsCount: Array.isArray(m.attachments) ? m.attachments.length : 0,
          createdAt: m.createdAt,
        };
      });
    }

    // 4. Synthesize real activities from real database records (albums, uploads, messages)
    const activities = [];

    // Recent album creations
    for (const alb of albums.slice(0, 5)) {
      if (alb.createdAt) {
        activities.push({
          id: `act-alb-${alb._id}`,
          type: 'album_created',
          actor: alb.createdBy
            ? {
                _id: alb.createdBy._id?.toString(),
                name: alb.createdBy.name,
                avatar: alb.createdBy.avatar,
              }
            : null,
          action: 'created album',
          target: alb.name,
          timestamp: alb.createdAt,
          navigation: { tab: 'gallery', albumId: alb._id?.toString() },
        });
      }

      // Recent photos added to this album
      if (Array.isArray(alb.photos) && alb.photos.length > 0) {
        const latestPhoto = alb.photos[alb.photos.length - 1];
        activities.push({
          id: `act-photo-${latestPhoto._id || alb._id}`,
          type: 'photos_added',
          actor: latestPhoto.uploadedBy
            ? {
                _id: latestPhoto.uploadedBy._id?.toString(),
                name: latestPhoto.uploadedBy.name,
                avatar: latestPhoto.uploadedBy.avatar,
              }
            : alb.createdBy
            ? {
                _id: alb.createdBy._id?.toString(),
                name: alb.createdBy.name,
                avatar: alb.createdBy.avatar,
              }
            : null,
          action: 'added photos to',
          target: alb.name,
          timestamp: latestPhoto.createdAt || alb.lastPhotoAddedAt || alb.createdAt,
          navigation: { tab: 'gallery', albumId: alb._id?.toString() },
        });
      }
    }

    // Recent message activities
    for (const msg of recentMessages) {
      if (msg.createdAt) {
        activities.push({
          id: `act-msg-${msg._id}`,
          type: 'message_sent',
          actor: msg.sender,
          action: msg.hasImages ? 'shared a photo in' : 'sent a message in',
          target: 'Group Chat',
          timestamp: msg.createdAt,
          navigation: { tab: 'chat' },
        });
      }
    }

    // Deduplicate by ID and sort chronologically descending
    const uniqueActivities = Array.from(
      new Map(activities.map((item) => [item.id, item])).values()
    );
    uniqueActivities.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    const recentActivities = uniqueActivities.slice(0, 6);

    return {
      circle,
      members,
      stats: {
        totalAlbums,
        totalPhotos,
        totalMessages,
      },
      recentPhotos,
      recentMessages: recentMessages.slice(0, 3),
      recentActivities,
    };
  }
}

module.exports = new DashboardService();
