const express = require('express');
const authRoutes = require('./auth.routes');
const healthRoutes = require('./health.routes');
const chatRoutes = require('./chat.routes');
const galleryRoutes = require('./gallery.routes');
const dashboardRoutes = require('./dashboard.routes');
const notificationRoutes = require('./notification.routes');

const router = express.Router();

router.use('/health', healthRoutes);
router.use('/auth', authRoutes);
router.use('/chat', chatRoutes);
router.use('/gallery', galleryRoutes);
router.use('/dashboard', dashboardRoutes);
router.use('/notifications', notificationRoutes);

module.exports = router;
