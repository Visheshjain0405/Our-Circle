const mongoose = require('mongoose');

const webPushSubscriptionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User ID is required'],
      index: true,
    },
    endpoint: {
      type: String,
      required: [true, 'Push endpoint is required'],
      trim: true,
      index: true,
    },
    p256dh: {
      type: String,
      required: [true, 'p256dh key is required'],
      trim: true,
    },
    auth: {
      type: String,
      required: [true, 'auth secret is required'],
      trim: true,
    },
    platform: {
      type: String,
      enum: ['ios', 'android', 'desktop', 'unknown'],
      default: 'unknown',
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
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

// Compound index for active subscriptions per user
webPushSubscriptionSchema.index({ userId: 1, isActive: 1 });
webPushSubscriptionSchema.index({ endpoint: 1, userId: 1 }, { unique: true });

const WebPushSubscription = mongoose.model('WebPushSubscription', webPushSubscriptionSchema);

module.exports = WebPushSubscription;
