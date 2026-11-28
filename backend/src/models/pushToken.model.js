const mongoose = require('mongoose');

const pushTokenSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User ID is required'],
      index: true,
    },
    expoPushToken: {
      type: String,
      required: [true, 'Expo push token is required'],
      trim: true,
    },
    deviceId: {
      type: String,
      trim: true,
      default: null,
    },
    platform: {
      type: String,
      enum: ['ios', 'android', 'web', 'unknown'],
      default: 'unknown',
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    lastRegisteredAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (doc, ret) => {
        delete ret.__v;
        return ret;
      },
    },
    toObject: {
      transform: (doc, ret) => {
        delete ret.__v;
        return ret;
      },
    },
  }
);

// Compound index to guarantee unique active token per user and platform/token pair
pushTokenSchema.index({ userId: 1, expoPushToken: 1 }, { unique: true });
pushTokenSchema.index({ userId: 1, isActive: 1 });

const PushToken = mongoose.model('PushToken', pushTokenSchema);

module.exports = PushToken;
