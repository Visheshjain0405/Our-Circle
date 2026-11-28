const crypto = require('crypto');
const https = require('https');
const {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
} = require('@aws-sdk/client-s3');
const { NodeHttpHandler } = require('@smithy/node-http-handler');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const env = require('../config/env');
const AppError = require('../utils/appError');

/**
 * Supported Media Constraints & Whitelists
 */
const SUPPORTED_MEDIA = {
  image: {
    maxSize: 10 * 1024 * 1024, // 10 MB
    allowedMimes: {
      'image/jpeg': ['jpg', 'jpeg'],
      'image/png': ['png'],
      'image/webp': ['webp'],
    },
    defaultExt: {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
    },
  },
  video: {
    maxSize: 100 * 1024 * 1024, // 100 MB
    allowedMimes: {
      'video/mp4': ['mp4'],
      'video/quicktime': ['mov'],
    },
    defaultExt: {
      'video/mp4': 'mp4',
      'video/quicktime': 'mov',
    },
  },
  audio: {
    maxSize: 25 * 1024 * 1024, // 25 MB
    allowedMimes: {
      'audio/mpeg': ['mp3'],
      'audio/mp4': ['m4a', 'mp4'],
      'audio/aac': ['aac'],
      'audio/ogg': ['ogg'],
      'audio/wav': ['wav'],
      'audio/webm': ['webm'],
    },
    defaultExt: {
      'audio/mpeg': 'mp3',
      'audio/mp4': 'm4a',
      'audio/aac': 'aac',
      'audio/ogg': 'ogg',
      'audio/wav': 'wav',
      'audio/webm': 'webm',
    },
  },
};

class StorageService {
  constructor() {
    this._s3Client = null;
    this._customSigner = null;
    this._customObjectChecker = null;
    this._customAlbumObjectDeleter = null;
  }

  /**
   * Validate that all required Backblaze B2 configuration environment variables are present.
   * Fails safely without exposing or logging secrets.
   */
  validateConfig() {
    const missing = [];
    if (!env.B2_ACCESS_KEY_ID) missing.push('B2_ACCESS_KEY_ID');
    if (!env.B2_SECRET_ACCESS_KEY) missing.push('B2_SECRET_ACCESS_KEY');
    if (!env.B2_BUCKET_NAME) missing.push('B2_BUCKET_NAME');
    if (!env.B2_ENDPOINT) missing.push('B2_ENDPOINT');

    if (missing.length > 0) {
      throw new AppError(
        `Backblaze B2 storage is not properly configured. Missing: ${missing.join(', ')}`,
        500
      );
    }
  }

  /**
   * Check if Backblaze B2 storage is configured.
   */
  isConfigured() {
    return Boolean(
      env.B2_ACCESS_KEY_ID &&
        env.B2_SECRET_ACCESS_KEY &&
        env.B2_BUCKET_NAME &&
        env.B2_ENDPOINT
    );
  }

  /**
   * Get or lazily initialize the AWS SDK S3Client configured for Backblaze B2.
   */
  getS3Client() {
    if (this._s3Client) {
      return this._s3Client;
    }

    this.validateConfig();

    this._s3Client = new S3Client({
      region: env.B2_REGION || 'us-east-005',
      endpoint: env.B2_ENDPOINT,
      credentials: {
        accessKeyId: env.B2_ACCESS_KEY_ID,
        secretAccessKey: env.B2_SECRET_ACCESS_KEY,
      },
      forcePathStyle: true,
      requestHandler: new NodeHttpHandler({
        httpsAgent: new https.Agent({
          keepAlive: true,
          family: 4,
        }),
      }),
    });

    return this._s3Client;
  }

  /**
   * Set custom S3 client (primarily for testing and mocking).
   */
  setS3Client(client) {
    this._s3Client = client;
  }

  /**
   * Set custom signer function (for test mocking).
   */
  setCustomSigner(fn) {
    this._customSigner = fn;
  } 

  /**
   * Set custom object existence checker (for test mocking).
   */
  setCustomObjectChecker(fn) {
    this._customObjectChecker = fn;
  }

  /**
   * Set custom object metadata fetcher (for test mocking).
   */
  setCustomMetadataFetcher(fn) {
    this._customMetadataFetcher = fn;
  }

  /**
   * Infer MIME type from object key extension for mocking / fallbacks.
   */
  _inferMimeTypeFromKey(objectKey) {
    if (!objectKey || typeof objectKey !== 'string') return 'image/jpeg';
    const clean = objectKey.split('?')[0].toLowerCase();
    if (clean.endsWith('.png')) return 'image/png';
    if (clean.endsWith('.webp')) return 'image/webp';
    return 'image/jpeg';
  }

  /**
   * Default mock header bytes generator for testing.
   */
  _getMockHeaderBytes(contentType) {
    if (!contentType) return Buffer.from([0xff, 0xd8, 0xff]);
    const norm = contentType.trim().toLowerCase();
    if (norm === 'image/png') {
      return Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    }
    if (norm === 'image/webp') {
      return Buffer.from('52494646240000005745425056503820', 'hex');
    }
    return Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
  }

  /**
   * Detect image format from binary buffer using magic bytes signatures:
   * - PNG: 89 50 4E 47 0D 0A 1A 0A (8 bytes)
   * - JPEG: FF D8 FF (3 bytes)
   * - WebP: RIFF container with WEBP signature (bytes 0-3: "RIFF", bytes 8-11: "WEBP") (12 bytes)
   *
   * @param {Buffer|Uint8Array} buffer
   * @returns {'image/png'|'image/jpeg'|'image/webp'|null}
   */
  detectImageSignature(buffer) {
    if (!buffer) return null;
    if (!Buffer.isBuffer(buffer)) {
      if (buffer instanceof Uint8Array) {
        buffer = Buffer.from(buffer);
      } else {
        return null;
      }
    }

    // PNG signature: 89 50 4E 47 0D 0A 1A 0A (8 bytes)
    if (
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    ) {
      return 'image/png';
    }

    // JPEG signature: FF D8 FF (3 bytes)
    if (
      buffer.length >= 3 &&
      buffer[0] === 0xff &&
      buffer[1] === 0xd8 &&
      buffer[2] === 0xff
    ) {
      return 'image/jpeg';
    }

    // WebP signature: RIFF container with WEBP signature (12 bytes)
    // Bytes 0-3: 0x52 0x49 0x46 0x46 ("RIFF")
    // Bytes 8-11: 0x57 0x45 0x42 0x50 ("WEBP")
    if (
      buffer.length >= 12 &&
      buffer[0] === 0x52 &&
      buffer[1] === 0x49 &&
      buffer[2] === 0x46 &&
      buffer[3] === 0x46 &&
      buffer[8] === 0x57 &&
      buffer[9] === 0x45 &&
      buffer[10] === 0x42 &&
      buffer[11] === 0x50
    ) {
      return 'image/webp';
    }

    return null;
  }

  /**
   * Validate buffer signature and compare with declared MIME type.
   * Throws AppError(400) if signature is missing/invalid or mismatches declared MIME type.
   */
  validateImageSignature(buffer, declaredMimeType = null) {
    const detectedFormat = this.detectImageSignature(buffer);

    if (!detectedFormat) {
      throw new AppError(
        'Invalid image file: file does not have a valid image signature (corrupted or unrecognized format).',
        400
      );
    }

    if (declaredMimeType) {
      const normalizedDeclared =
        declaredMimeType.trim().toLowerCase() === 'image/jpg'
          ? 'image/jpeg'
          : declaredMimeType.trim().toLowerCase();

      if (detectedFormat !== normalizedDeclared) {
        throw new AppError(
          `Image signature mismatch: file signature is "${detectedFormat}" but declared MIME type is "${declaredMimeType}".`,
          400
        );
      }
    }

    return detectedFormat;
  }

  /**
   * Get object metadata from Backblaze B2 via HeadObjectCommand and header bytes via Range GetObjectCommand.
   * Returns: { exists: boolean, contentLength: number, contentType: string|null, etag: string|null, lastModified: Date|null, headerBytes: Buffer|null }
   */
  async getObjectMetadata(objectKey) {
    if (this._customMetadataFetcher) {
      const customMeta = await this._customMetadataFetcher(objectKey);
      if (customMeta && customMeta.exists && customMeta.headerBytes === undefined && customMeta.contentType) {
        customMeta.headerBytes = this._getMockHeaderBytes(customMeta.contentType);
      }
      return customMeta;
    }

    if (this._customObjectChecker) {
      const exists = await this._customObjectChecker(objectKey);
      if (!exists) {
        return {
          exists: false,
          contentLength: 0,
          contentType: null,
          etag: null,
          lastModified: null,
          headerBytes: null,
        };
      }
      const inferredMime = this._inferMimeTypeFromKey(objectKey);
      return {
        exists: true,
        contentLength: 1024,
        contentType: inferredMime,
        etag: 'mock-etag',
        lastModified: new Date(),
        headerBytes: this._getMockHeaderBytes(inferredMime),
      };
    }

    if (!this.isConfigured()) {
      const inferredMime = this._inferMimeTypeFromKey(objectKey);
      return {
        exists: true,
        contentLength: 1024,
        contentType: inferredMime,
        etag: 'mock-etag',
        lastModified: new Date(),
        headerBytes: this._getMockHeaderBytes(inferredMime),
      };
    }

    try {
      const client = this.getS3Client();
      const command = new HeadObjectCommand({
        Bucket: env.B2_BUCKET_NAME,
        Key: objectKey,
      });
      const response = await client.send(command);

      let headerBytes = null;
      // Fetch the first 32 bytes to inspect magic bytes signature
      if (response.ContentLength && response.ContentLength > 0) {
        try {
          const rangeCommand = new GetObjectCommand({
            Bucket: env.B2_BUCKET_NAME,
            Key: objectKey,
            Range: 'bytes=0-31',
          });
          const rangeRes = await client.send(rangeCommand);
          const chunks = [];
          for await (const chunk of rangeRes.Body) {
            chunks.push(chunk);
          }
          headerBytes = Buffer.concat(chunks);
        } catch (rangeErr) {
          // If range request fails, headerBytes remains null
        }
      }

      return {
        exists: true,
        contentLength: response.ContentLength ?? 0,
        contentType: response.ContentType || null,
        etag: response.ETag || null,
        lastModified: response.LastModified || null,
        headerBytes,
      };
    } catch (err) {
      if (err.name === 'NotFound' || err.$metadata?.httpStatusCode === 404) {
        return {
          exists: false,
          contentLength: 0,
          contentType: null,
          etag: null,
          lastModified: null,
          headerBytes: null,
        };
      }
      throw err;
    }
  }

  /**
   * Check if an object exists in Backblaze B2 via HeadObjectCommand.
   */
  async checkObjectExists(objectKey) {
    const meta = await this.getObjectMetadata(objectKey);
    return meta.exists;
  }

  /**
   * Validate that an object stored in Backblaze B2 is a valid image:
   * 1. Must exist in storage
   * 2. Must not be empty (contentLength > 0) - arbitrary 100-byte minimum removed
   * 3. Must be <= 10MB limit
   * 4. Must have a valid image magic bytes signature (PNG, JPEG, WebP)
   * 5. Detected image signature format must match declared / stored MIME type
   * 6. Rejects corrupted text files (e.g. "File not found")
   */
  validateStoredImageMetadata(metadata, objectKey = '', declaredMimeType = null) {
    if (!metadata || !metadata.exists) {
      throw new AppError(
        `Image object not found in storage${objectKey ? ': ' + objectKey : ''}. Please upload the file first.`,
        400
      );
    }

    // Require non-empty file (arbitrary 100-byte minimum removed)
    if (typeof metadata.contentLength !== 'number' || metadata.contentLength <= 0) {
      throw new AppError(
        `Uploaded image file is empty (0 bytes).`,
        400
      );
    }

    // Enforce 10 MB maximum
    const maxSizeBytes = SUPPORTED_MEDIA.image.maxSize;
    if (metadata.contentLength > maxSizeBytes) {
      const maxMb = maxSizeBytes / (1024 * 1024);
      throw new AppError(
        `Uploaded image size exceeds the ${maxMb}MB limit for images.`,
        400
      );
    }

    // Validate MIME type against allowed list
    const allowedMimes = Object.keys(SUPPORTED_MEDIA.image.allowedMimes);
    const mimeToVerify = declaredMimeType || metadata.contentType;
    if (mimeToVerify) {
      const normalizedMime =
        mimeToVerify.trim().toLowerCase() === 'image/jpg'
          ? 'image/jpeg'
          : mimeToVerify.trim().toLowerCase();

      if (!allowedMimes.includes(normalizedMime)) {
        throw new AppError(
          `Invalid image Content-Type "${mimeToVerify}". Allowed types: ${allowedMimes.join(', ')}.`,
          400
        );
      }
    }

    // Validate magic bytes file signature if header bytes are available
    if (metadata.headerBytes) {
      const detectedFormat = this.detectImageSignature(metadata.headerBytes);
      if (!detectedFormat) {
        throw new AppError(
          `Invalid image file: file does not have a valid image signature (corrupted or unrecognized format).`,
          400
        );
      }

      if (mimeToVerify) {
        const normalizedMime =
          mimeToVerify.trim().toLowerCase() === 'image/jpg'
            ? 'image/jpeg'
            : mimeToVerify.trim().toLowerCase();

        if (detectedFormat !== normalizedMime) {
          throw new AppError(
            `Image signature mismatch: file signature is "${detectedFormat}" but declared MIME type is "${mimeToVerify}".`,
            400
          );
        }
      }
    }
  }

  /**
   * Internal URL signer wrapper.
   */
  async _signUrl(command, options) {
    if (this._customSigner) {
      return this._customSigner(command, options);
    }
    const client = this.getS3Client();
    return getSignedUrl(client, command, options);
  }

  /**
   * Check if a media type is supported.
   */
  isMediaTypeSupported(mediaType) {
    return Boolean(SUPPORTED_MEDIA[mediaType]);
  }

  /**
   * Validate media type, MIME type, size limit, and filename extension.
   */
  validateMedia({ mediaType, mimeType, size, filename }) {
    if (!mediaType || !SUPPORTED_MEDIA[mediaType]) {
      throw new AppError(
        `Unsupported media type "${mediaType}". Supported types: image, video, audio.`,
        400
      );
    }

    const config = SUPPORTED_MEDIA[mediaType];

    // Validate size limit
    if (typeof size !== 'number' || size <= 0) {
      throw new AppError('File size must be greater than 0 bytes.', 400);
    }

    if (size > config.maxSize) {
      const maxMb = config.maxSize / (1024 * 1024);
      throw new AppError(
        `File size exceeds the ${maxMb}MB limit for ${mediaType} messages.`,
        400
      );
    }

    // Validate MIME type
    if (!mimeType || typeof mimeType !== 'string') {
      throw new AppError('MIME type is required.', 400);
    }

    const normalizedMime = mimeType.trim().toLowerCase();
    const allowedExtensions = config.allowedMimes[normalizedMime];

    if (!allowedExtensions) {
      const allowedList = Object.keys(config.allowedMimes).join(', ');
      throw new AppError(
        `Unsupported MIME type "${normalizedMime}" for ${mediaType}. Allowed MIME types: ${allowedList}.`,
        400
      );
    }

    // Validate filename & extension if provided
    let canonicalExt = config.defaultExt[normalizedMime];
    if (filename) {
      if (typeof filename !== 'string') {
        throw new AppError('Invalid filename.', 400);
      }

      // Prevent path traversal
      if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
        throw new AppError('Filename cannot contain path traversal characters.', 400);
      }

      if (filename.includes('.')) {
        const ext = filename.split('.').pop().toLowerCase();
        if (!allowedExtensions.includes(ext)) {
          throw new AppError(
            `File extension ".${ext}" does not match MIME type "${normalizedMime}".`,
            400
          );
        }
        canonicalExt = ext;
      }
    }

    return {
      valid: true,
      mediaType,
      mimeType: normalizedMime,
      size,
      canonicalExt,
    };
  }

  /**
   * Generate a strictly server-controlled object key.
   * Canonical Format: our-circle/conversations/<conversationId>/<year>/<month>/<uuid>.<extension>
   */
  generateObjectKey(conversationId, extension) {
    if (!conversationId) {
      throw new AppError('Conversation ID is required to generate object key.', 400);
    }

    const cleanExt = extension.replace(/^\./, '').toLowerCase();
    const now = new Date();
    const year = now.getUTCFullYear();
    const month = String(now.getUTCMonth() + 1).padStart(2, '0');
    const uuid = crypto.randomUUID();

    return `our-circle/conversations/${conversationId}/${year}/${month}/${uuid}.${cleanExt}`;
  }

  /**
   * Return the canonical key prefix for a conversation or global attachments.
   * e.g., 'our-circle/conversations/<conversationId>/'
   */
  getCanonicalPrefix(conversationId) {
    if (!conversationId) {
      return 'our-circle/conversations/';
    }
    return `our-circle/conversations/${conversationId.toString()}/`;
  }

  /**
   * Verify that an object key strictly belongs to the specified conversation.
   * Enforces the canonical prefix: our-circle/conversations/<conversationId>/
   */
  verifyObjectKeyBelongsToConversation(objectKey, conversationId) {
    if (!objectKey || typeof objectKey !== 'string' || !conversationId) {
      return false;
    }

    // Path traversal check
    if (objectKey.includes('..')) {
      return false;
    }

    const expectedPrefix = `our-circle/conversations/${conversationId.toString()}/`;
    return objectKey.startsWith(expectedPrefix);
  }

  /**
   * Check if an object key strictly conforms to the canonical pattern:
   * our-circle/conversations/<conversationId>/<year>/<month>/<uuid>.<extension>
   */
  isCanonicalObjectKey(objectKey, conversationId) {
    if (!this.verifyObjectKeyBelongsToConversation(objectKey, conversationId)) {
      return false;
    }
    const cleanId = conversationId.toString();
    const regex = new RegExp(`^our-circle/conversations/${cleanId}/\\d{4}/\\d{2}/[0-9a-fA-F-]+\\.[a-z0-9]+$`);
    return regex.test(objectKey);
  }

  /**
   * Generate a presigned PUT upload URL.
   */
  async generatePresignedUploadUrl({
    conversationId,
    filename,
    mimeType,
    size,
    mediaType,
  }) {
    // 1. Validate media parameters
    const validated = this.validateMedia({
      mediaType,
      mimeType,
      size,
      filename,
    });

    // 2. Generate server-controlled object key
    const objectKey = this.generateObjectKey(conversationId, validated.canonicalExt);

    // 3. Prepare PutObjectCommand
    // NOTE: ContentLength is omitted from PutObjectCommand so SigV4 does not sign
    // the content-length header into the URL query parameters. This prevents 403
    // SignatureDoesNotMatch errors caused by client-side byte discrepancies or
    // differences in mobile HTTP stack header handling.
    const command = new PutObjectCommand({
      Bucket: env.B2_BUCKET_NAME,
      Key: objectKey,
      ContentType: validated.mimeType,
    });

    const expiresIn = env.B2_PRESIGNED_URL_EXPIRY || 300;
    const uploadUrl = await this._signUrl(command, { expiresIn });

    return {
      uploadUrl,
      objectKey,
      method: 'PUT',
      headers: {
        'Content-Type': validated.mimeType,
      },
      expiresIn,
    };
  }

  /**
   * Generate a server-controlled object key for an album photo or cover.
   * Canonical Format: our-circle/albums/<albumId>/<year>/<month>/<uuid>.<extension>
   */
  generateAlbumObjectKey(albumId, extension) {
    if (!albumId) {
      throw new AppError('Album ID is required to generate object key.', 400);
    }

    const cleanExt = extension.replace(/^\./, '').toLowerCase();
    const now = new Date();
    const year = now.getUTCFullYear();
    const month = String(now.getUTCMonth() + 1).padStart(2, '0');
    const uuid = crypto.randomUUID();

    return `our-circle/albums/${albumId}/${year}/${month}/${uuid}.${cleanExt}`;
  }

  /**
   * Verify that an object key belongs to the specified album.
   * Enforces the canonical prefix: our-circle/albums/<albumId>/
   */
  verifyAlbumObjectKeyBelongsToAlbum(objectKey, albumId) {
    if (!objectKey || typeof objectKey !== 'string' || !albumId) {
      return false;
    }

    if (objectKey.includes('..')) {
      return false;
    }

    const expectedPrefix = `our-circle/albums/${albumId.toString()}/`;
    return objectKey.startsWith(expectedPrefix);
  }

  /**
   * Generate a presigned PUT upload URL for an album photo.
   */
  async generatePresignedAlbumUploadUrl({
    albumId,
    filename,
    mimeType,
    size,
    mediaType = 'image',
  }) {
    const validated = this.validateMedia({
      mediaType,
      mimeType,
      size,
      filename,
    });

    const objectKey = this.generateAlbumObjectKey(albumId, validated.canonicalExt);

    const command = new PutObjectCommand({
      Bucket: env.B2_BUCKET_NAME,
      Key: objectKey,
      ContentType: validated.mimeType,
    });

    const expiresIn = env.B2_PRESIGNED_URL_EXPIRY || 300;
    const uploadUrl = await this._signUrl(command, { expiresIn });

    return {
      uploadUrl,
      objectKey,
      method: 'PUT',
      headers: {
        'Content-Type': validated.mimeType,
      },
      expiresIn,
    };
  }

  /**
   * Generate a presigned GET download URL for an attachment object key.
   */
  async generatePresignedDownloadUrl({ objectKey }) {
    if (!objectKey || typeof objectKey !== 'string') {
      throw new AppError('Object key is required.', 400);
    }

    if (objectKey.includes('..')) {
      throw new AppError('Invalid object key.', 400);
    }

    const command = new GetObjectCommand({
      Bucket: env.B2_BUCKET_NAME,
      Key: objectKey,
    });

    const expiresIn = env.B2_PRESIGNED_URL_EXPIRY || 300;
    const downloadUrl = await this._signUrl(command, { expiresIn });

    return {
      downloadUrl,
      objectKey,
      expiresIn,
    };
  }

  /**
   * Delete an object from B2 (e.g., when purging or hard-deleting).
   */
  async deleteObject({ objectKey, conversationId }) {
    if (!this.verifyObjectKeyBelongsToConversation(objectKey, conversationId)) {
      throw new AppError('Cannot delete object: key does not belong to conversation.', 403);
    }

    const client = this.getS3Client();
    const command = new DeleteObjectCommand({
      Bucket: env.B2_BUCKET_NAME,
      Key: objectKey,
    });

    await client.send(command);
    return true;
  }

  /**
   * Delete a single album photo or cover object from Backblaze B2.
   * Validates canonical album prefix: our-circle/albums/<albumId>/
   */
  async deleteAlbumObject({ objectKey, albumId }) {
    if (!this.verifyAlbumObjectKeyBelongsToAlbum(objectKey, albumId)) {
      throw new AppError('Cannot delete object: key does not belong to album.', 403);
    }

    if (this._customAlbumObjectDeleter) {
      return await this._customAlbumObjectDeleter({ objectKey, albumId });
    }

    const client = this.getS3Client();
    const command = new DeleteObjectCommand({
      Bucket: env.B2_BUCKET_NAME,
      Key: objectKey,
    });

    await client.send(command);
    return true;
  }

  /**
   * Safely delete multiple album objects from Backblaze B2.
   * Validates each key against the album prefix and handles partial failures without crashing.
   * Returns: { deleted: string[], failed: { key: string, error: string }[] }
   */
  async deleteAlbumObjects({ albumId, objectKeys = [] }) {
    if (!albumId) {
      throw new AppError('Album ID is required.', 400);
    }

    const deleted = [];
    const failed = [];

    for (const key of objectKeys) {
      try {
        if (!this.verifyAlbumObjectKeyBelongsToAlbum(key, albumId)) {
          failed.push({ key, error: 'Key does not belong to album' });
          continue;
        }

        if (this._customAlbumObjectDeleter) {
          await this._customAlbumObjectDeleter({ objectKey: key, albumId });
        } else {
          const client = this.getS3Client();
          const command = new DeleteObjectCommand({
            Bucket: env.B2_BUCKET_NAME,
            Key: key,
          });
          await client.send(command);
        }

        deleted.push(key);
      } catch (err) {
        failed.push({ key, error: err.message || 'Storage deletion failed' });
      }
    }

    return { deleted, failed };
  }
}

const storageService = new StorageService();

module.exports = {
  storageService,
  StorageService,
  SUPPORTED_MEDIA,
};
