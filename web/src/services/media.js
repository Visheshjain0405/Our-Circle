import axios from 'axios';
import { chatService } from './chat';
import { galleryService } from './gallery';

const MAX_IMAGE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB
const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

// In-memory cache for presigned download URLs: objectKey -> { url, expiresAt }
const downloadUrlCache = new Map();

export const mediaService = {
  validateImage(file) {
    if (!file) {
      throw new Error('Please select an image file.');
    }

    if (file.size > MAX_IMAGE_SIZE_BYTES) {
      throw new Error('Image size exceeds the 10MB limit.');
    }

    const mime = file.type?.toLowerCase();
    if (mime && !ALLOWED_MIME_TYPES.includes(mime)) {
      throw new Error('Only JPEG, PNG, WebP, and HEIC image formats are supported.');
    }

    return true;
  },

  /**
   * Uploads file directly to private Backblaze B2 bucket using presigned upload URL
   * @param {string} uploadUrl - Presigned S3/B2 PUT URL
   * @param {File|Blob} file - Browser File instance
   * @param {function} onProgress - Progress callback (0 - 100)
   */
  async uploadToB2(uploadUrl, file, onProgress = null) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', uploadUrl, true);
      xhr.setRequestHeader('Content-Type', file.type || 'image/jpeg');

      if (xhr.upload && typeof onProgress === 'function') {
        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable) {
            const percent = Math.round((event.loaded / event.total) * 100);
            onProgress(percent);
          }
        };
      }

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(true);
        } else {
          reject(new Error(`Storage upload failed with HTTP ${xhr.status}`));
        }
      };

      xhr.onerror = () => {
        reject(new Error('Network error during media upload to private storage.'));
      };

      xhr.ontimeout = () => {
        reject(new Error('Upload timed out. Please check your connection.'));
      };

      xhr.send(file);
    });
  },

  /**
   * Complete workflow for chat image upload:
   * 1. Validate file
   * 2. Request presigned upload URL from backend
   * 3. Upload directly to B2
   * 4. Return metadata for message creation
   */
  async uploadChatImage({ conversationId, file, onProgress = null }) {
    this.validateImage(file);

    const presignData = await chatService.presignUpload({
      conversationId,
      filename: file.name || 'image.jpg',
      mimeType: file.type || 'image/jpeg',
      size: file.size,
      mediaType: 'image',
    });

    const uploadUrl = presignData.uploadUrl || presignData.presignedUrl;
    const objectKey = presignData.objectKey || presignData.key;

    await this.uploadToB2(uploadUrl, file, onProgress);

    return {
      type: 'image',
      objectKey,
      filename: file.name || 'image.jpg',
      mimeType: file.type || 'image/jpeg',
      size: file.size,
    };
  },

  /**
   * Complete workflow for gallery photo upload:
   */
  async uploadGalleryPhoto({ albumId, file, onProgress = null }) {
    this.validateImage(file);

    const presignData = await galleryService.presignUpload({
      albumId,
      filename: file.name || 'photo.jpg',
      mimeType: file.type || 'image/jpeg',
      size: file.size,
    });

    const uploadUrl = presignData.uploadUrl || presignData.presignedUrl;
    const objectKey = presignData.objectKey || presignData.key;

    await this.uploadToB2(uploadUrl, file, onProgress);

    return {
      objectKey,
      filename: file.name || 'photo.jpg',
      mimeType: file.type || 'image/jpeg',
      size: file.size,
    };
  },

  /**
   * Resolves presigned download URL for private Backblaze B2 image
   * Checks client memory cache first to minimize backend calls.
   */
  async getChatDownloadUrl(conversationId, objectKey) {
    if (!objectKey) return null;

    const cacheKey = `chat:${conversationId}:${objectKey}`;
    const cached = downloadUrlCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.url;
    }

    try {
      const data = await chatService.getAttachmentDownloadUrl({
        conversationId,
        objectKey,
      });

      const url = data.downloadUrl || data.url;
      const expiresIn = data.expiresIn || 300;
      // Cache with safety margin (expires 60s before actual expiry)
      const expiresAt = Date.now() + (expiresIn - 60) * 1000;
      downloadUrlCache.set(cacheKey, { url, expiresAt });
      return url;
    } catch (err) {
      console.warn('[MediaService] Failed to get chat download URL:', err.message);
      return null;
    }
  },

  async getGalleryDownloadUrl(albumId, objectKey) {
    if (!objectKey) return null;

    const cacheKey = `gallery:${albumId}:${objectKey}`;
    const cached = downloadUrlCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.url;
    }

    try {
      const data = await galleryService.getDownloadUrl({
        albumId,
        objectKey,
      });

      const url = data.downloadUrl || data.url;
      const expiresIn = data.expiresIn || 300;
      const expiresAt = Date.now() + (expiresIn - 60) * 1000;
      downloadUrlCache.set(cacheKey, { url, expiresAt });
      return url;
    } catch (err) {
      console.warn('[MediaService] Failed to get gallery download URL:', err.message);
      return null;
    }
  },
};
