const dashboardService = require('../services/dashboard.service');
const asyncHandler = require('../utils/asyncHandler');

/**
 * GET /api/v1/dashboard
 * Retrieve consolidated dashboard data for authenticated circle members.
 */
const getDashboard = asyncHandler(async (req, res) => {
  const data = await dashboardService.getDashboardData(req.user._id);

  res.status(200).json({
    success: true,
    data,
  });
});

module.exports = {
  getDashboard,
};
