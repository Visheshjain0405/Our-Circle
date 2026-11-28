const mongoose = require('mongoose');

const conversationSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ['group'],
      default: 'group',
      required: [true, 'Conversation type is required'],
    },
    name: {
      type: String,
      required: [true, 'Conversation name is required'],
      trim: true,
      maxlength: [100, 'Conversation name cannot exceed 100 characters'],
      default: 'Our Circle',
    },
    members: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
      },
    ],
    lastMessage: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Message',
      default: null,
    },
    lastMessageAt: {
      type: Date,
      default: null,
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

// Indexes
// Partial unique index to strictly guarantee only one group conversation exists
conversationSchema.index(
  { type: 1 },
  { unique: true, partialFilterExpression: { type: 'group' } }
);

// Compound and membership indexes
conversationSchema.index({ members: 1 });
conversationSchema.index({ lastMessageAt: -1 });

// Pre-save validation hook to prevent duplicate group conversation
conversationSchema.pre('save', async function () {
  if (this.isNew && this.type === 'group') {
    const existing = await this.constructor.findOne({ type: 'group' });
    if (existing && existing._id.toString() !== this._id.toString()) {
      const err = new Error('A group conversation already exists.');
      err.code = 11000;
      err.statusCode = 409;
      throw err;
    }
  }
});

// Helper instance method to verify member access
conversationSchema.methods.isMember = function (userId) {
  if (!userId) return false;
  const idStr = userId.toString();
  return this.members.some((m) => {
    const mId = m._id ? m._id.toString() : m.toString();
    return mId === idStr;
  });
};

const Conversation = mongoose.model('Conversation', conversationSchema);

module.exports = Conversation;
