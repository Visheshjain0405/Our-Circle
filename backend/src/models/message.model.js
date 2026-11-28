const mongoose = require('mongoose');

const attachmentSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: [true, 'Attachment key is required'],
      trim: true,
    },
    objectKey: {
      type: String,
      trim: true,
      default: function () {
        return this.key;
      },
    },
    filename: {
      type: String,
      trim: true,
      default: null,
    },
    type: {
      type: String,
      enum: {
        values: ['image', 'video', 'audio', 'file'],
        message: '{VALUE} is not a valid attachment type',
      },
      required: [true, 'Attachment type is required'],
    },
    mediaType: {
      type: String,
      enum: ['image', 'video', 'audio', 'file'],
      default: function () {
        return this.type;
      },
    },
    mimeType: {
      type: String,
      required: [true, 'Attachment mimeType is required'],
      trim: true,
    },
    size: {
      type: Number,
      required: [true, 'Attachment size is required'],
      min: [0, 'Attachment size cannot be negative'],
    },
    width: {
      type: Number,
      default: null,
    },
    height: {
      type: Number,
      default: null,
    },
    duration: {
      type: Number,
      default: null,
    },
  },
  { _id: false }
);

attachmentSchema.pre('validate', function () {
  if (!this.key && this.objectKey) {
    this.key = this.objectKey;
  }
  if (!this.objectKey && this.key) {
    this.objectKey = this.key;
  }
  if (!this.type && this.mediaType) {
    this.type = this.mediaType;
  }
  if (!this.mediaType && this.type) {
    this.mediaType = this.type;
  }
});

const readReceiptSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    readAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const messageSchema = new mongoose.Schema(
  {
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Conversation',
      required: [true, 'Conversation ID is required'],
      index: true,
    },
    senderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Sender ID is required'],
      index: true,
    },
    type: {
      type: String,
      enum: {
        values: ['text', 'image', 'video', 'audio'],
        message: '{VALUE} is not a valid message type',
      },
      default: 'text',
      required: true,
    },
    text: {
      type: String,
      trim: true,
      default: null,
      maxlength: [5000, 'Message cannot exceed 5000 characters'],
    },
    attachments: {
      type: [attachmentSchema],
      default: [],
    },
    readBy: {
      type: [readReceiptSchema],
      default: [],
    },
    editedAt: {
      type: Date,
      default: null,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (doc, ret) => {
        delete ret.__v;
        if (ret.deletedAt) {
          ret.text = null;
          ret.attachments = [];
        }
        return ret;
      },
    },
    toObject: {
      transform: (doc, ret) => {
        delete ret.__v;
        if (ret.deletedAt) {
          ret.text = null;
          ret.attachments = [];
        }
        return ret;
      },
    },
  }
);

// Compound indexes for fast cursor-based pagination and filtering
messageSchema.index({ conversationId: 1, createdAt: -1 });
messageSchema.index({ conversationId: 1, _id: -1 });
messageSchema.index({ conversationId: 1, deletedAt: 1, createdAt: -1 });
messageSchema.index({ senderId: 1, createdAt: -1 });

// Validation hook to prevent empty messages or invalid media attachments
messageSchema.pre('validate', function () {
  // If the message has been soft deleted, text and attachments are cleared; bypass content validation
  if (this.deletedAt) {
    return;
  }

  if (this.type === 'text') {
    if (!this.text || this.text.trim().length === 0) {
      this.invalidate('text', 'Text message cannot be empty');
    }
  } else {
    if (!this.attachments || this.attachments.length === 0) {
      this.invalidate('attachments', `Attachments are required for ${this.type} message`);
    }
  }
});

const Message = mongoose.model('Message', messageSchema);

module.exports = Message;
