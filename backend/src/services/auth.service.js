const User = require('../models/user.model');
const AppError = require('../utils/appError');
const { hashPassword, comparePassword } = require('../utils/hash');
const { generateAuthTokens, revokeAllUserTokens } = require('./token.service');

const signup = async ({ name, email, password }) => {
  const normalizedEmail = email.trim().toLowerCase();

  const existingUser = await User.findOne({ email: normalizedEmail });
  if (existingUser) {
    throw new AppError('An account with this email already exists', 409);
  }

  const passwordHash = await hashPassword(password);

  const user = await User.create({
    name: name.trim(),
    email: normalizedEmail,
    passwordHash,
  });

  const tokens = await generateAuthTokens(user);

  return {
    user: user.toJSON(),
    tokens,
  };
};

const login = async ({ email, password }) => {
  const normalizedEmail = email.trim().toLowerCase();

  const user = await User.findOne({ email: normalizedEmail }).select('+passwordHash');
  if (!user) {
    throw new AppError('Invalid email or password', 401);
  }

  if (!user.isActive) {
    throw new AppError('Your account has been deactivated. Please contact support.', 403);
  }

  const isPasswordValid = await comparePassword(password, user.passwordHash);
  if (!isPasswordValid) {
    throw new AppError('Invalid email or password', 401);
  }

  const tokens = await generateAuthTokens(user);

  return {
    user: user.toJSON(),
    tokens,
  };
};

const changePassword = async ({ userId, currentPassword, newPassword }) => {
  const user = await User.findById(userId).select('+passwordHash');
  if (!user) {
    throw new AppError('User not found', 404);
  }

  const isCurrentValid = await comparePassword(currentPassword, user.passwordHash);
  if (!isCurrentValid) {
    throw new AppError('Current password is incorrect', 400);
  }

  user.passwordHash = await hashPassword(newPassword);
  await user.save();

  // Invalidate previous sessions and rotate
  await revokeAllUserTokens(userId);
  const tokens = await generateAuthTokens(user);

  return {
    user: user.toJSON(),
    tokens,
  };
};

module.exports = {
  signup,
  login,
  changePassword,
};
