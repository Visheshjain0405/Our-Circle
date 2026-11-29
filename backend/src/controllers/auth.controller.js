const asyncHandler = require('../utils/asyncHandler');
const authService = require('../services/auth.service');
const tokenService = require('../services/token.service');
const AppError = require('../utils/appError');
const env = require('../config/env');

const getRefreshTokenCookieOptions = () => ({
  httpOnly: true,
  secure: env.NODE_ENV === 'production',
  sameSite: env.NODE_ENV === 'production' ? 'none' : 'lax',
  maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
});

const signup = asyncHandler(async (req, res) => {
  const { name, email, password } = req.body;
  const result = await authService.signup({ name, email, password });

  if (result.tokens?.refreshToken) {
    res.cookie('refreshToken', result.tokens.refreshToken, getRefreshTokenCookieOptions());
  }

  res.status(201).json({
    success: true,
    message: 'User registered successfully',
    data: result,
  });
});

const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  const result = await authService.login({ email, password });

  if (result.tokens?.refreshToken) {
    res.cookie('refreshToken', result.tokens.refreshToken, getRefreshTokenCookieOptions());
  }

  res.status(200).json({
    success: true,
    message: 'Login successful',
    data: result,
  });
});

const refresh = asyncHandler(async (req, res) => {
  const refreshToken = req.body?.refreshToken || req.cookies?.refreshToken;
  if (!refreshToken) {
    throw new AppError('Refresh token is required', 400);
  }

  const tokens = await tokenService.rotateRefreshToken(refreshToken);

  if (tokens?.refreshToken) {
    res.cookie('refreshToken', tokens.refreshToken, getRefreshTokenCookieOptions());
  }

  res.status(200).json({
    success: true,
    message: 'Tokens refreshed successfully',
    data: { tokens },
  });
});

const logout = asyncHandler(async (req, res) => {
  const refreshToken = req.body?.refreshToken || req.cookies?.refreshToken;
  if (refreshToken) {
    await tokenService.revokeRefreshToken(refreshToken);
  }
  // Also if authenticated, optionally revoke user sessions
  if (req.user && !refreshToken) {
    await tokenService.revokeAllUserTokens(req.user._id);
  }

  res.clearCookie('refreshToken', {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: env.NODE_ENV === 'production' ? 'none' : 'lax',
  });

  res.status(200).json({
    success: true,
    message: 'Logged out successfully',
  });
});

const getMe = asyncHandler(async (req, res) => {
  res.status(200).json({
    success: true,
    data: {
      user: req.user.toJSON(),
    },
  });
});

const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  const result = await authService.changePassword({
    userId: req.user._id,
    currentPassword,
    newPassword,
  });

  res.status(200).json({
    success: true,
    message: 'Password changed successfully',
    data: result,
  });
});

module.exports = {
  signup,
  login,
  refresh,
  logout,
  getMe,
  changePassword,
};
