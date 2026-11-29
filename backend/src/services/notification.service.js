const mongoose = require('mongoose');
const webpush = require('web-push');
const Notification = require('../models/notification.model');
const PushToken = require('../models/pushToken.model');
const WebPushSubscription = require('../models/webPushSubscription.model');
const User = require('../models/user.model');
const Conversation = require('../models/conversation.model');
const AppError = require('../utils/appError');
const env = require('../config/env');
const {
  emitNotificationToUser,
  broadcastUnreadCount,
} = require('../socket/handlers/notification.handler');

// Configure VAPID details for Web Push
if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) {
  try {
    webpush.setVapidDetails(
      env.VAPID_SUBJECT,
      env.VAPID_PUBLIC_KEY,
      env.VAPID_PRIVATE_KEY
    );
  } catch (err) {
    console.warn('[NotificationService] Failed to initialize VAPID details:', err.message);
  }
}

class NotificationService {
  /**
   * Safe helper to send push notifications via Expo's HTTP push API
   * @param {Array<{ to: string, title: string, body: string, data: object }>} pushMessages
   */
  async sendExpoPushNotifications(pushMessages) {
    if (!Array.isArray(pushMessages) || pushMessages.length === 0) {
      return { success: true, sentCount: 0 };
    }

    try {
      const response = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Accept-Encoding': 'gzip, deflate',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(pushMessages),
        signal: AbortSignal.timeout(8000), // 8-second network timeout
      });

      if (!response.ok) {
        console.warn(`[PushService] Expo push endpoint returned status ${response.status}`);
        return { success: false, status: response.status };
      }

      const result = await response.json();
      const tickets = result?.data || [];

      // Process tickets for invalid/unregistered devices
      const okTicketIds = [];
      for (let i = 0; i < tickets.length; i++) {
        const ticket = tickets[i];
        if (ticket.status === 'ok' && ticket.id) {
          okTicketIds.push({ id: ticket.id, token: pushMessages[i]?.to });
        } else if (ticket.status === 'error') {
          console.warn(`[PushService] Push ticket error:`, ticket.message, ticket.details);
          if (ticket.details?.error === 'DeviceNotRegistered') {
            const tokenToDeactivate = pushMessages[i]?.to;
            if (tokenToDeactivate) {
              await PushToken.updateMany(
                { expoPushToken: tokenToDeactivate },
                { $set: { isActive: false } }
              ).catch(() => {});
            }
          }
        }
      }

      return { success: true, tickets, okTicketIds };
    } catch (err) {
      // Push network errors must never crash or bubble up to caller operations
      console.warn('[PushService] Failed to dispatch push notification:', err.message);
      return { success: false, error: err.message };
    }
  }

  /**
   * Fetches Expo push receipts for delivered tickets and deactivates any invalid tokens
   * @param {Array<{ id: string, token: string }>} ticketEntries
   */
  async fetchExpoPushReceipts(ticketEntries) {
    if (!Array.isArray(ticketEntries) || ticketEntries.length === 0) return;

    const receiptIds = ticketEntries.map((t) => t.id).filter(Boolean);
    if (receiptIds.length === 0) return;

    try {
      const response = await fetch('https://exp.host/--/api/v2/push/getReceipts', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Accept-Encoding': 'gzip, deflate',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ids: receiptIds }),
        signal: AbortSignal.timeout(8000),
      });

      if (!response.ok) return;

      const result = await response.json();
      const receipts = result?.data || {};

      for (const entry of ticketEntries) {
        const receipt = receipts[entry.id];
        if (receipt?.status === 'error') {
          console.warn(`[PushService] Push receipt error for ticket ${entry.id}:`, receipt.message);
          if (receipt.details?.error === 'DeviceNotRegistered') {
            await PushToken.updateMany(
              { expoPushToken: entry.token },
              { $set: { isActive: false } }
            ).catch(() => {});
          }
        }
      }
    } catch (err) {
      console.warn('[PushService] Error fetching push receipts:', err.message);
    }
  }

  /**
   * Dispatches push notifications to active device tokens for a given recipient
   * respecting their individual notification preferences.
   */
  async dispatchPushToUser({ recipientId, type, title, body, data = {} }) {
    try {
      const recipient = await User.findById(recipientId).select('notificationPreferences isActive');
      if (!recipient || !recipient.isActive) return;

      const prefs = recipient.notificationPreferences || {
        pushEnabled: true,
        chatPush: true,
        galleryPush: true,
      };

      if (!prefs.pushEnabled) return;
      if (type === 'chat_message' && !prefs.chatPush) return;
      if (
        (type.startsWith('album_') || type.startsWith('photo_')) &&
        !prefs.galleryPush
      ) {
        return;
      }

      const activeTokens = await PushToken.find({
        userId: recipientId,
        isActive: true,
      }).select('expoPushToken');

      if (activeTokens.length > 0) {
        const pushMessages = activeTokens.map((t) => ({
          to: t.expoPushToken,
          sound: 'default',
          title,
          body,
          data: {
            type,
            ...data,
          },
        }));

        await this.sendExpoPushNotifications(pushMessages);
      }

      // Dispatch Web Push to active browser PWA subscriptions
      await this.sendWebPushNotifications({ recipientId, type, title, body, data });
    } catch (err) {
      console.warn(`[PushService] Error in dispatchPushToUser for ${recipientId}:`, err.message);
    }
  }

  /**
   * Safe helper to send Web Push notifications via web-push library
   */
  async sendWebPushNotifications({ recipientId, type, title, body, data = {} }) {
    try {
      const activeSubs = await WebPushSubscription.find({
        userId: recipientId,
        isActive: true,
      });

      if (!activeSubs || activeSubs.length === 0) return;

      const payload = JSON.stringify({
        title,
        body,
        icon: '/icons/icon-192x192.png',
        badge: '/icons/badge-72x72.png',
        data: {
          type,
          ...data,
          url: data.destination ? `/${data.destination}` : '/',
        },
      });

      const promises = activeSubs.map(async (sub) => {
        try {
          const pushSubscription = {
            endpoint: sub.endpoint,
            keys: {
              p256dh: sub.p256dh,
              auth: sub.auth,
            },
          };
          await webpush.sendNotification(pushSubscription, payload);
        } catch (err) {
          if (err.statusCode === 404 || err.statusCode === 410) {
            // Subscription has expired or user unsubscribed
            await WebPushSubscription.updateOne(
              { _id: sub._id },
              { $set: { isActive: false } }
            ).catch(() => {});
          } else {
            console.warn(`[WebPush] Push notification failed for sub ${sub._id}:`, err.message);
          }
        }
      });

      await Promise.allSettled(promises);
    } catch (err) {
      console.warn(`[WebPush] Error in sendWebPushNotifications for ${recipientId}:`, err.message);
    }
  }

  /**
   * Creates a single persistent notification, delivers real-time Socket.IO event,
   * updates unread badge, and schedules push notification delivery.
   */
  async createNotification({
    recipientId,
    actorId,
    type,
    title,
    body,
    entityType,
    entityId,
    metadata = {},
    deduplicationKey = null,
  }) {
    if (!recipientId || !actorId || !type || !title || !body) {
      throw new AppError('Missing required notification fields.', 400);
    }

    // Never notify the actor themselves
    if (recipientId.toString() === actorId.toString()) {
      return null;
    }

    // Deduplication check: if key already exists for this recipient, return existing
    if (deduplicationKey) {
      const existing = await Notification.findOne({
        recipientId,
        deduplicationKey,
      }).populate('actorId', 'name email avatar');

      if (existing) {
        return existing;
      }
    }

    let notification;
    try {
      notification = await Notification.create({
        recipientId,
        actorId,
        type,
        title,
        body,
        entityType,
        entityId: entityId ? entityId.toString() : null,
        metadata,
        deduplicationKey,
        isRead: false,
      });
    } catch (err) {
      // If unique index collision on deduplicationKey occurs in concurrent race, return existing
      if (err.code === 11000 && deduplicationKey) {
        return await Notification.findOne({
          recipientId,
          deduplicationKey,
        }).populate('actorId', 'name email avatar');
      }
      throw err;
    }

    await notification.populate('actorId', 'name email avatar');

    const notificationPayload = notification.toJSON ? notification.toJSON() : notification;

    // 1. Deliver real-time Socket.IO notification to all active devices of the recipient
    emitNotificationToUser(recipientId, 'notification:new', notificationPayload);

    // 2. Broadcast updated unread count to recipient's devices
    const unreadCount = await this.getUnreadCount(recipientId);
    broadcastUnreadCount(recipientId, unreadCount);

    // 3. Dispatch mobile push notification non-blockingly
    this.dispatchPushToUser({
      recipientId,
      type,
      title,
      body,
      data: {
        notificationId: notification._id.toString(),
        entityType,
        entityId: entityId ? entityId.toString() : null,
        metadata,
      },
    }).catch((pushErr) => {
      console.warn(`[Notification] Background push failure for recipient ${recipientId}:`, pushErr.message);
    });

    return notification;
  }

  /**
   * Broadcasts a notification to all circle members, strictly excluding the actor.
   */
  async notifyCircleMembers({
    actorId,
    type,
    title,
    body,
    entityType,
    entityId,
    metadata = {},
    deduplicationKeyPrefix = null,
  }) {
    try {
      const circleConv = await Conversation.findOne({ type: 'group' });
      if (!circleConv) return [];

      const members = circleConv.members || [];
      const notifications = [];

      for (const member of members) {
        const memberIdStr = member?._id ? member._id.toString() : member.toString();
        const actorIdStr = actorId?._id ? actorId._id.toString() : actorId.toString();

        if (memberIdStr === actorIdStr) {
          continue; // Strictly exclude actor
        }

        const deduplicationKey = deduplicationKeyPrefix
          ? `${deduplicationKeyPrefix}_${memberIdStr}`
          : null;

        const notif = await this.createNotification({
          recipientId: memberIdStr,
          actorId: actorIdStr,
          type,
          title,
          body,
          entityType,
          entityId,
          metadata,
          deduplicationKey,
        });

        if (notif) notifications.push(notif);
      }

      return notifications;
    } catch (err) {
      console.warn('[NotificationService] Error in notifyCircleMembers:', err.message);
      return [];
    }
  }

  /**
   * GET /api/v1/notifications
   * Cursor pagination with newest first, limit 1-50, and unreadCount.
   */
  async getNotifications({ userId, limit = 20, cursor }) {
    const parsedLimit = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 50);

    const query = { recipientId: userId };

    if (cursor) {
      const cursorDate = new Date(cursor);
      if (!isNaN(cursorDate.getTime())) {
        query.createdAt = { $lt: cursorDate };
      } else if (mongoose.Types.ObjectId.isValid(cursor) && cursor.length === 24) {
        const cursorDoc = await Notification.findById(cursor);
        if (cursorDoc) {
          query.createdAt = { $lt: cursorDoc.createdAt };
        } else {
          query._id = { $lt: new mongoose.Types.ObjectId(cursor) };
        }
      }
    }

    const rawNotifications = await Notification.find(query)
      .sort({ createdAt: -1, _id: -1 })
      .limit(parsedLimit + 1)
      .populate('actorId', 'name email avatar');

    const hasMore = rawNotifications.length > parsedLimit;
    const notifications = hasMore ? rawNotifications.slice(0, parsedLimit) : rawNotifications;

    const nextCursor =
      hasMore && notifications.length > 0
        ? notifications[notifications.length - 1].createdAt.toISOString()
        : null;

    const unreadCount = await this.getUnreadCount(userId);

    return {
      notifications,
      pagination: {
        limit: parsedLimit,
        hasMore,
        nextCursor,
      },
      unreadCount,
    };
  }

  /**
   * GET /api/v1/notifications/unread-count
   */
  async getUnreadCount(userId) {
    return await Notification.countDocuments({
      recipientId: userId,
      isRead: false,
    });
  }

  /**
   * PATCH /api/v1/notifications/:notificationId/read
   */
  async markAsRead({ notificationId, userId }) {
    if (!mongoose.Types.ObjectId.isValid(notificationId)) {
      throw new AppError('Invalid notification ID format.', 400);
    }

    const notification = await Notification.findOne({
      _id: notificationId,
      recipientId: userId, // Recipient ownership strictly enforced
    });

    if (!notification) {
      throw new AppError('Notification not found.', 404);
    }

    if (!notification.isRead) {
      notification.isRead = true;
      notification.readAt = new Date();
      await notification.save();

      // Emit real-time read event to user's devices
      emitNotificationToUser(userId, 'notification:read', {
        notificationId: notification._id.toString(),
        isRead: true,
        readAt: notification.readAt,
      });

      const unreadCount = await this.getUnreadCount(userId);
      broadcastUnreadCount(userId, unreadCount);
    }

    await notification.populate('actorId', 'name email avatar');
    return notification;
  }

  /**
   * PATCH /api/v1/notifications/read-all
   */
  async markAllAsRead(userId) {
    const now = new Date();
    const updateResult = await Notification.updateMany(
      { recipientId: userId, isRead: false },
      { $set: { isRead: true, readAt: now } }
    );

    // Emit real-time read_all event to user's devices
    emitNotificationToUser(userId, 'notification:read_all', {
      readAt: now.toISOString(),
    });

    broadcastUnreadCount(userId, 0);

    return {
      success: true,
      modifiedCount: updateResult.modifiedCount,
      unreadCount: 0,
    };
  }

  /**
   * DELETE /api/v1/notifications/:notificationId
   */
  async deleteNotification({ notificationId, userId }) {
    if (!mongoose.Types.ObjectId.isValid(notificationId)) {
      throw new AppError('Invalid notification ID format.', 400);
    }

    const notification = await Notification.findOneAndDelete({
      _id: notificationId,
      recipientId: userId, // Recipient ownership strictly enforced
    });

    if (!notification) {
      throw new AppError('Notification not found.', 404);
    }

    // Emit real-time delete event to user's devices
    emitNotificationToUser(userId, 'notification:deleted', {
      notificationId: notification._id.toString(),
    });

    if (!notification.isRead) {
      const unreadCount = await this.getUnreadCount(userId);
      broadcastUnreadCount(userId, unreadCount);
    }

    return {
      success: true,
      message: 'Notification deleted successfully.',
    };
  }

  /**
   * POST /api/v1/notifications/push-token
   */
  async registerPushToken({ userId, expoPushToken, deviceId, platform }) {
    if (!expoPushToken || typeof expoPushToken !== 'string') {
      throw new AppError('Valid expoPushToken is required.', 400);
    }

    const cleanToken = expoPushToken.trim();
    if (
      !cleanToken.startsWith('ExponentPushToken[') &&
      !cleanToken.startsWith('ExpoPushToken[')
    ) {
      throw new AppError('Invalid Expo push token format.', 400);
    }

    // Prevent cross-account push token leakage: if this exact push token was previously
    // associated with any other user on this shared device, deactivate it for them.
    await PushToken.updateMany(
      { expoPushToken: cleanToken, userId: { $ne: userId } },
      { $set: { isActive: false } }
    ).catch(() => {});

    const tokenDoc = await PushToken.findOneAndUpdate(
      { userId, expoPushToken: cleanToken },
      {
        $set: {
          deviceId: deviceId || null,
          platform: ['ios', 'android', 'web'].includes(platform) ? platform : 'unknown',
          isActive: true,
          lastRegisteredAt: new Date(),
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    return tokenDoc;
  }

  /**
   * DELETE /api/v1/notifications/push-token
   */
  async deactivatePushToken({ userId, expoPushToken }) {
    if (!expoPushToken) {
      throw new AppError('expoPushToken is required.', 400);
    }

    await PushToken.findOneAndUpdate(
      { userId, expoPushToken: expoPushToken.trim() },
      { $set: { isActive: false } }
    );

    return {
      success: true,
      message: 'Push token deactivated successfully.',
    };
  }

  /**
   * GET /api/v1/notifications/preferences
   */
  async getPreferences(userId) {
    const user = await User.findById(userId).select('notificationPreferences');
    if (!user) throw new AppError('User not found.', 404);

    return (
      user.notificationPreferences || {
        pushEnabled: true,
        chatPush: true,
        galleryPush: true,
      }
    );
  }

  /**
   * PATCH /api/v1/notifications/preferences
   */
  async updatePreferences({ userId, preferences = {} }) {
    const user = await User.findById(userId);
    if (!user) throw new AppError('User not found.', 404);

    const current = user.notificationPreferences || {
      pushEnabled: true,
      chatPush: true,
      galleryPush: true,
    };

    if (typeof preferences.pushEnabled === 'boolean') {
      current.pushEnabled = preferences.pushEnabled;
    }
    if (typeof preferences.chatPush === 'boolean') {
      current.chatPush = preferences.chatPush;
    }
    if (typeof preferences.galleryPush === 'boolean') {
      current.galleryPush = preferences.galleryPush;
    }

    user.notificationPreferences = current;
    await user.save();

    return user.notificationPreferences;
  }

  /**
   * Returns public VAPID key for Web Push subscription
   */
  getVapidPublicKey() {
    return env.VAPID_PUBLIC_KEY;
  }

  /**
   * Registers or updates a browser Web Push subscription
   */
  async registerWebPushSubscription({ userId, endpoint, keys, platform = 'unknown' }) {
    if (!endpoint || typeof endpoint !== 'string') {
      throw new AppError('Valid push subscription endpoint is required.', 400);
    }
    if (!keys || !keys.p256dh || !keys.auth) {
      throw new AppError('Subscription keys (p256dh and auth) are required.', 400);
    }

    const trimmedEndpoint = endpoint.trim();

    // Prevent cross-account notification leakage: Deactivate any previous user record with this endpoint
    await WebPushSubscription.updateMany(
      { endpoint: trimmedEndpoint, userId: { $ne: userId } },
      { $set: { isActive: false } }
    );

    const subscription = await WebPushSubscription.findOneAndUpdate(
      { userId, endpoint: trimmedEndpoint },
      {
        $set: {
          p256dh: String(keys.p256dh).trim(),
          auth: String(keys.auth).trim(),
          platform: ['ios', 'android', 'desktop', 'unknown'].includes(platform) ? platform : 'unknown',
          isActive: true,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    return {
      success: true,
      data: subscription,
    };
  }

  /**
   * Deactivates a browser Web Push subscription on logout or permission revoke
   */
  async deactivateWebPushSubscription({ userId, endpoint }) {
    if (!endpoint) {
      throw new AppError('Push subscription endpoint is required.', 400);
    }

    await WebPushSubscription.updateMany(
      { userId, endpoint: endpoint.trim() },
      { $set: { isActive: false } }
    );

    return {
      success: true,
      message: 'Web push subscription deactivated successfully.',
    };
  }
}

module.exports = new NotificationService();
