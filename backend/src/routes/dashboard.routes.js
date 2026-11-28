const express = require('express');
const { getDashboard } = require('../controllers/dashboard.controller');
const { authenticate } = require('../middleware/auth.middleware');

const router = express.Router();

// All dashboard endpoints require authentication
router.use(authenticate);

// GET /api/v1/dashboard
router.get('/', getDashboard);

module.exports = router;
