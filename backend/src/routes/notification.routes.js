const express = require('express');
const router = express.Router();
const notificationController = require('../controllers/notification.controller');
const { authenticate } = require('../middleware/auth.middleware');

// All notification routes strictly require JWT authentication
router.use(authenticate);

// Notification retrieval and count
router.get('/', notificationController.getNotifications);
router.get('/unread-count', notificationController.getUnreadCount);

// Notification read/delete operations
router.patch('/read-all', notificationController.markAllAsRead);
router.patch('/:notificationId/read', notificationController.markAsRead);

// Push token registration and deactivation (placed before /:notificationId)
router.post('/push-token', notificationController.registerPushToken);
router.delete('/push-token', notificationController.deactivatePushToken);

// Web Push subscription and VAPID key routes (placed before /:notificationId)
router.get('/web-push/vapid-key', notificationController.getVapidKey);
router.post('/web-push/subscribe', notificationController.subscribeWebPush);
router.delete('/web-push/unsubscribe', notificationController.unsubscribeWebPush);

// Single notification deletion
router.delete('/:notificationId', notificationController.deleteNotification);

// User notification preferences
router.get('/preferences', notificationController.getPreferences);
router.patch('/preferences', notificationController.updatePreferences);

module.exports = router;
