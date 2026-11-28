const mongoose = require('mongoose');

const photoSchema = new mongoose.Schema(
  {
    objectKey: {
      type: String,
      required: [true, 'Photo objectKey is required'],
      trim: true,
    },
    key: {
      type: String,
      trim: true,
    },
    filename: {
      type: String,
      trim: true,
      default: 'photo.jpg',
    },
    mimeType: {
      type: String,
      required: [true, 'MIME type is required'],
      trim: true,
    },
    size: {
      type: Number,
      required: [true, 'Size is required'],
      min: [1, 'Size must be greater than 0'],
      max: [10 * 1024 * 1024, 'Size cannot exceed 10MB'],
    },
    width: {
      type: Number,
      default: null,
    },
    height: {
      type: Number,
      default: null,
    },
    caption: {
      type: String,
      trim: true,
      maxlength: [500, 'Caption cannot exceed 500 characters'],
      default: null,
    },
    uploadedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: true }
);

const albumSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Album name is required'],
      trim: true,
      minlength: [1, 'Album name cannot be empty'],
      maxlength: [100, 'Album name cannot exceed 100 characters'],
    },
    description: {
      type: String,
      trim: true,
      maxlength: [1000, 'Description cannot exceed 1000 characters'],
      default: '',
    },
    coverImage: {
      objectKey: { type: String, trim: true, default: null },
      key: { type: String, trim: true, default: null },
      mimeType: { type: String, trim: true, default: null },
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    photos: {
      type: [photoSchema],
      default: [],
    },
    photoCount: {
      type: Number,
      default: 0,
    },
    lastPhotoAddedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

albumSchema.index({ createdAt: -1 });
albumSchema.index({ lastPhotoAddedAt: -1 });
albumSchema.index({ 'photos.objectKey': 1 });

const Album = mongoose.model('Album', albumSchema);

module.exports = Album;
