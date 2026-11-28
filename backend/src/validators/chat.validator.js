const { z } = require('zod');

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

const objectIdSchema = z
  .string()
  .regex(objectIdRegex, 'Invalid ID format: must be a 24-character hex string');

const attachmentMetadataSchema = z
  .object({
    key: z.string().trim().min(1, 'Attachment key cannot be empty').optional(),
    objectKey: z.string().trim().min(1, 'Attachment key cannot be empty').optional(),
    filename: z.string().trim().max(255).nullable().optional(),
    type: z.enum(['image', 'video', 'audio', 'file']).optional(),
    mediaType: z.enum(['image', 'video', 'audio', 'file']).optional(),
    mimeType: z
      .string({ required_error: 'MIME type is required' })
      .trim()
      .min(1, 'MIME type cannot be empty'),
    size: z
      .number({ required_error: 'Size is required' })
      .positive('Attachment size must be greater than 0 bytes')
      .max(100 * 1024 * 1024, 'Attachment cannot exceed 100MB'),
    width: z.number().int().positive('Width must be a positive integer').nullable().optional(),
    height: z.number().int().positive('Height must be a positive integer').nullable().optional(),
    duration: z.number().positive('Duration must be a positive number').nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.key && !data.objectKey) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Attachment key is required',
        path: ['key'],
      });
    }
    if (!data.type && !data.mediaType) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Attachment type must be image, video, audio, or file',
        path: ['type'],
      });
    }
  })
  .transform((data) => {
    const key = data.objectKey || data.key;
    const type = data.mediaType || data.type;
    return {
      ...data,
      key,
      objectKey: key,
      type,
      mediaType: type,
    };
  });

const getConversationSchema = z.object({
  query: z
    .object({
      conversationId: objectIdSchema.optional(),
    })
    .optional(),
});

const createConversationSchema = z.object({
  body: z
    .object({
      name: z.string().trim().max(100, 'Conversation name cannot exceed 100 characters').optional(),
      members: z.array(objectIdSchema).optional(),
    })
    .optional(),
});

const getMessagesSchema = z.object({
  query: z
    .object({
      limit: z
        .string()
        .optional()
        .transform((val) => (val !== undefined ? parseInt(val, 10) : 30))
        .refine((val) => !isNaN(val) && val >= 1 && val <= 100, {
          message: 'Limit must be an integer between 1 and 100',
        }),
      cursor: z.string().trim().optional(),
      conversationId: objectIdSchema.optional(),
    })
    .default({}),
});

const sendMessageSchema = z.object({
  body: z
    .object({
      conversationId: objectIdSchema.optional(),
      type: z.enum(['text', 'image', 'video', 'audio']).default('text'),
      text: z
        .string()
        .max(5000, 'Message cannot exceed 5000 characters')
        .nullable()
        .optional(),
      attachments: z.array(attachmentMetadataSchema).optional().default([]),
    })
    .superRefine((data, ctx) => {
      const trimmedText = data.text ? data.text.trim() : '';

      if (data.type === 'text') {
        if (!trimmedText || trimmedText.length === 0) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'Message text cannot be empty',
            path: ['text'],
          });
        }
      } else {
        if (!data.attachments || data.attachments.length === 0) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `At least one attachment is required for ${data.type} messages`,
            path: ['attachments'],
          });
        }
      }
    }),
});

const editMessageSchema = z.object({
  params: z.object({
    id: objectIdSchema,
  }),
  body: z.object({
    text: z
      .string({ required_error: 'Message text is required' })
      .trim()
      .min(1, 'Message text cannot be empty')
      .max(5000, 'Message cannot exceed 5000 characters'),
  }),
});

const deleteMessageSchema = z.object({
  params: z.object({
    id: objectIdSchema,
  }),
});

const readReceiptSchema = z.object({
  params: z.object({
    id: objectIdSchema,
  }),
});

const presignUploadSchema = z.object({
  body: z.object({
    conversationId: objectIdSchema,
    filename: z
      .string({ required_error: 'Filename is required' })
      .trim()
      .min(1, 'Filename cannot be empty')
      .max(255, 'Filename cannot exceed 255 characters')
      .refine((val) => !val.includes('..') && !val.includes('/') && !val.includes('\\'), {
        message: 'Filename cannot contain path traversal characters',
      }),
    mimeType: z
      .string({ required_error: 'MIME type is required' })
      .trim()
      .min(1, 'MIME type cannot be empty'),
    size: z
      .number({ required_error: 'File size is required' })
      .int('File size must be an integer')
      .positive('File size must be greater than 0'),
    mediaType: z.enum(['image', 'video', 'audio'], {
      errorMap: () => ({ message: 'mediaType must be image, video, or audio' }),
    }),
  }),
});

const downloadUrlSchema = z.object({
  body: z
    .object({
      conversationId: objectIdSchema,
      objectKey: z.string().trim().min(1, 'objectKey cannot be empty').optional(),
      key: z.string().trim().min(1, 'key cannot be empty').optional(),
    })
    .transform((data) => ({
      ...data,
      objectKey: data.objectKey || data.key,
    }))
    .superRefine((data, ctx) => {
      if (!data.objectKey) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'objectKey is required',
          path: ['objectKey'],
        });
      } else if (data.objectKey.includes('..')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'objectKey cannot contain path traversal characters',
          path: ['objectKey'],
        });
      }
    }),
});

module.exports = {
  objectIdSchema,
  attachmentMetadataSchema,
  getConversationSchema,
  createConversationSchema,
  getMessagesSchema,
  sendMessageSchema,
  editMessageSchema,
  deleteMessageSchema,
  readReceiptSchema,
  presignUploadSchema,
  downloadUrlSchema,
};
