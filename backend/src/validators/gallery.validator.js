const { z } = require('zod');

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

const objectIdSchema = z
  .string({ required_error: 'ID is required' })
  .regex(objectIdRegex, 'Invalid ID format: must be a 24-character hex string');

const photoItemSchema = z.object({
  objectKey: z
    .string({ required_error: 'Photo objectKey is required' })
    .trim()
    .min(1, 'objectKey cannot be empty')
    .refine((val) => !val.includes('..'), {
      message: 'objectKey cannot contain path traversal characters',
    }),
  key: z.string().trim().optional(),
  filename: z.string().trim().max(255).nullable().optional(),
  mimeType: z
    .string({ required_error: 'MIME type is required' })
    .trim()
    .refine(
      (val) => ['image/jpeg', 'image/png', 'image/webp'].includes(val.toLowerCase()),
      { message: 'MIME type must be image/jpeg, image/png, or image/webp' }
    ),
  size: z
    .number({ required_error: 'Size is required' })
    .positive('Size must be greater than 0')
    .max(10 * 1024 * 1024, 'Size cannot exceed 10MB limit'),
  width: z.number().int().positive().nullable().optional(),
  height: z.number().int().positive().nullable().optional(),
  caption: z.string().trim().max(500).nullable().optional(),
});

const createAlbumSchema = z.object({
  body: z.object({
    name: z
      .string({ required_error: 'Album name is required' })
      .trim()
      .min(1, 'Album name cannot be empty')
      .max(100, 'Album name cannot exceed 100 characters'),
    description: z
      .string()
      .trim()
      .max(1000, 'Description cannot exceed 1000 characters')
      .optional()
      .default(''),
    coverImage: z
      .object({
        objectKey: z.string().trim().optional(),
        key: z.string().trim().optional(),
        mimeType: z.string().trim().optional(),
      })
      .optional()
      .nullable(),
  }),
});

const updateAlbumSchema = z.object({
  params: z.object({
    albumId: objectIdSchema,
  }),
  body: z.object({
    name: z
      .string()
      .trim()
      .min(1, 'Album name cannot be empty')
      .max(100, 'Album name cannot exceed 100 characters')
      .optional(),
    description: z
      .string()
      .trim()
      .max(1000, 'Description cannot exceed 1000 characters')
      .optional(),
    coverImage: z
      .object({
        objectKey: z.string().trim().nullable().optional(),
        key: z.string().trim().nullable().optional(),
        mimeType: z.string().trim().nullable().optional(),
        isExistingPhoto: z.boolean().optional(),
      })
      .optional()
      .nullable(),
  }),
});

const albumIdParamSchema = z.object({
  params: z.object({
    albumId: objectIdSchema,
  }),
});

const addPhotosSchema = z.object({
  params: z.object({
    albumId: objectIdSchema,
  }),
  body: z.object({
    photos: z
      .array(photoItemSchema, { required_error: 'photos array is required' })
      .min(1, 'At least one photo is required'),
  }),
});

const deletePhotoSchema = z.object({
  params: z.object({
    albumId: objectIdSchema,
    photoId: objectIdSchema,
  }),
});

const presignGalleryUploadSchema = z.object({
  body: z.object({
    albumId: objectIdSchema,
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
      .refine(
        (val) => ['image/jpeg', 'image/png', 'image/webp'].includes(val.toLowerCase()),
        { message: 'MIME type must be image/jpeg, image/png, or image/webp' }
      ),
    size: z
      .number({ required_error: 'File size is required' })
      .positive('File size must be greater than 0')
      .max(10 * 1024 * 1024, 'File size cannot exceed 10MB limit'),
    mediaType: z.literal('image').optional().default('image'),
  }),
});

const galleryDownloadUrlSchema = z.object({
  body: z.object({
    albumId: objectIdSchema,
    objectKey: z
      .string({ required_error: 'objectKey is required' })
      .trim()
      .min(1, 'objectKey cannot be empty')
      .refine((val) => !val.includes('..'), {
        message: 'objectKey cannot contain path traversal characters',
      }),
  }),
});

module.exports = {
  createAlbumSchema,
  updateAlbumSchema,
  albumIdParamSchema,
  addPhotosSchema,
  deletePhotoSchema,
  presignGalleryUploadSchema,
  galleryDownloadUrlSchema,
};
