const mongoose = require('mongoose');

const storageCleanupSchema = new mongoose.Schema(
  {
    objectKey: {
      type: String,
      required: [true, 'objectKey is required'],
      trim: true,
      index: true,
    },
    albumId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Album',
      default: null,
      index: true,
    },
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Conversation',
      default: null,
    },
    source: {
      type: String,
      enum: ['photo_delete', 'album_delete', 'cover_replace', 'cover_remove'],
      required: true,
    },
    status: {
      type: String,
      enum: ['pending', 'processing', 'completed', 'failed'],
      default: 'pending',
      index: true,
    },
    attempts: {
      type: Number,
      default: 0,
    },
    maxAttempts: {
      type: Number,
      default: 5,
    },
    lastError: {
      type: String,
      default: null,
    },
    nextRetryAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    lockedAt: {
      type: Date,
      default: null,
      index: true,
    },
    leaseExpiresAt: {
      type: Date,
      default: null,
      index: true,
    },
    lockedBy: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

storageCleanupSchema.index({ status: 1, nextRetryAt: 1 });
storageCleanupSchema.index({ status: 1, leaseExpiresAt: 1 });

const StorageCleanup = mongoose.model('StorageCleanup', storageCleanupSchema);

module.exports = StorageCleanup;
