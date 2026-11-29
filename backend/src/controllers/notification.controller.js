const asyncHandler = require('../utils/asyncHandler');
const notificationService = require('../services/notification.service');

const getNotifications = asyncHandler(async (req, res) => {
  const { limit, cursor } = req.query;
  const result = await notificationService.getNotifications({
    userId: req.user._id,
    limit,
    cursor,
  });

  res.status(200).json({
    success: true,
    data: result.notifications,
    pagination: result.pagination,
    unreadCount: result.unreadCount,
  });
});

const getUnreadCount = asyncHandler(async (req, res) => {
  const unreadCount = await notificationService.getUnreadCount(req.user._id);

  res.status(200).json({
    success: true,
    data: { unreadCount },
  });
});

const markAsRead = asyncHandler(async (req, res) => {
  const { notificationId } = req.params;
  const notification = await notificationService.markAsRead({
    notificationId,
    userId: req.user._id,
  });

  res.status(200).json({
    success: true,
    message: 'Notification marked as read',
    data: notification,
  });
});

const markAllAsRead = asyncHandler(async (req, res) => {
  const result = await notificationService.markAllAsRead(req.user._id);

  res.status(200).json({
    success: true,
    message: 'All notifications marked as read',
    data: result,
  });
});

const deleteNotification = asyncHandler(async (req, res) => {
  const { notificationId } = req.params;
  const result = await notificationService.deleteNotification({
    notificationId,
    userId: req.user._id,
  });

  res.status(200).json({
    success: true,
    message: result.message,
  });
});

const registerPushToken = asyncHandler(async (req, res) => {
  const { expoPushToken, deviceId, platform } = req.body;
  const tokenDoc = await notificationService.registerPushToken({
    userId: req.user._id,
    expoPushToken,
    deviceId,
    platform,
  });

  res.status(200).json({
    success: true,
    message: 'Push token registered successfully',
    data: tokenDoc,
  });
});

const deactivatePushToken = asyncHandler(async (req, res) => {
  const expoPushToken = req.body?.expoPushToken || req.query?.expoPushToken;
  const result = await notificationService.deactivatePushToken({
    userId: req.user._id,
    expoPushToken,
  });

  res.status(200).json({
    success: true,
    message: result.message,
  });
});

const getPreferences = asyncHandler(async (req, res) => {
  const preferences = await notificationService.getPreferences(req.user._id);

  res.status(200).json({
    success: true,
    data: preferences,
  });
});

const updatePreferences = asyncHandler(async (req, res) => {
  const preferences = await notificationService.updatePreferences({
    userId: req.user._id,
    preferences: req.body,
  });

  res.status(200).json({
    success: true,
    message: 'Notification preferences updated successfully',
    data: preferences,
  });
});

const getVapidKey = asyncHandler(async (req, res) => {
  const publicKey = notificationService.getVapidPublicKey();
  res.status(200).json({
    success: true,
    data: { publicKey },
  });
});

const subscribeWebPush = asyncHandler(async (req, res) => {
  const { endpoint, keys, platform } = req.body;
  const result = await notificationService.registerWebPushSubscription({
    userId: req.user._id,
    endpoint,
    keys,
    platform,
  });

  res.status(200).json(result);
});

const unsubscribeWebPush = asyncHandler(async (req, res) => {
  const endpoint = req.body?.endpoint || req.query?.endpoint;
  const result = await notificationService.deactivateWebPushSubscription({
    userId: req.user._id,
    endpoint,
  });

  res.status(200).json(result);
});

module.exports = {
  getNotifications,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
  deleteNotification,
  registerPushToken,
  deactivatePushToken,
  getPreferences,
  updatePreferences,
  getVapidKey,
  subscribeWebPush,
  unsubscribeWebPush,
};
