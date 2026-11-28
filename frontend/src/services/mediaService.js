import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { Alert } from 'react-native';
import { chatApi, galleryApi } from './api';

// Max allowed image size: 10MB (matches backend SUPPORTED_MEDIA.image.maxSize)
const MAX_IMAGE_SIZE_BYTES = 10 * 1024 * 1024;

// Cache for short-lived presigned download URLs: objectKey -> { url, expiresAt }
const downloadUrlCache = new Map();

// Deduplicate concurrent requests for the same objectKey: objectKey -> Promise<string>
const inFlightRequests = new Map();

/**
 * Infer MIME type from file extension
 */
function inferMimeType(filenameOrUri) {
  if (!filenameOrUri) return 'image/jpeg';
  const clean = filenameOrUri.split('?')[0].toLowerCase();
  if (clean.endsWith('.png')) return 'image/png';
  if (clean.endsWith('.webp')) return 'image/webp';
  if (clean.endsWith('.jpg') || clean.endsWith('.jpeg')) return 'image/jpeg';
  return 'image/jpeg';
}

/**
 * Extract clean filename from URI or asset
 */
function getCleanFilename(asset) {
  if (asset.fileName && typeof asset.fileName === 'string') {
    return asset.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  }
  const parts = (asset.uri || '').split('?')[0].split('/');
  const lastPart = parts[parts.length - 1];
  if (lastPart && lastPart.includes('.')) {
    return lastPart.replace(/[^a-zA-Z0-9._-]/g, '_');
  }
  return `photo_${Date.now()}.jpg`;
}

/**
 * Request gallery permission and let user select a single image
 */
export async function pickImage() {
  try {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert(
        'Permission Required',
        'Please grant photo library access in your device settings to share pictures with Our Circle.'
      );
      return null;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 0.85,
      allowsMultipleSelection: false,
    });

    if (result.canceled || !result.assets || result.assets.length === 0) {
      return null;
    }

    const asset = result.assets[0];
    const filename = getCleanFilename(asset);
    const mimeType = asset.mimeType || inferMimeType(filename);

    let size = asset.fileSize;
    if (!size) {
      try {
        const info = await FileSystem.getInfoAsync(asset.uri);
        if (info.exists && info.size) size = info.size;
      } catch {}
    }

    if (size !== null && size !== undefined && size <= 0) {
      Alert.alert(
        'Invalid Photo',
        'The selected image file is empty. Please choose another photo.'
      );
      return null;
    }

    if (size && size > MAX_IMAGE_SIZE_BYTES) {
      Alert.alert(
        'Image Too Large',
        'The selected image exceeds the 10MB limit. Please choose a smaller photo.'
      );
      return null;
    }

    return {
      uri: asset.uri,
      filename,
      mimeType,
      fileSize: size || null,
      width: asset.width || 800,
      height: asset.height || 600,
    };
  } catch (err) {
    console.warn('[MediaService] Error picking image:', err);
    Alert.alert('Image Picker Error', 'Unable to select image. Please try again.');
    return null;
  }
}

/**
 * Request gallery permission and let user select multiple images for an album
 */
export async function pickMultipleImages({ maxSelection = 15 } = {}) {
  try {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert(
        'Permission Required',
        'Please grant photo library access in your device settings to add pictures to your album.'
      );
      return null;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 0.85,
      allowsMultipleSelection: true,
      selectionLimit: maxSelection,
    });

    if (result.canceled || !result.assets || result.assets.length === 0) {
      return null;
    }

    const validAssets = [];
    for (const asset of result.assets) {
      const filename = getCleanFilename(asset);
      const mimeType = asset.mimeType || inferMimeType(filename);

      let size = asset.fileSize;
      if (!size) {
        try {
          const info = await FileSystem.getInfoAsync(asset.uri);
          if (info.exists && info.size) size = info.size;
        } catch {}
      }

      if (size !== null && size !== undefined && size <= 0) {
        Alert.alert(
          'Photo Skipped',
          `"${filename}" is empty and was not added.`
        );
        continue;
      }

      if (size && size > MAX_IMAGE_SIZE_BYTES) {
        Alert.alert(
          'Photo Skipped',
          `"${filename}" exceeds the 10MB limit and was not added.`
        );
        continue;
      }

      validAssets.push({
        uri: asset.uri,
        filename,
        mimeType,
        fileSize: size || null,
        width: asset.width || null,
        height: asset.height || null,
      });
    }

    return validAssets;
  } catch (err) {
    console.warn('[MediaService] Error picking multiple images:', err);
    Alert.alert('Image Picker Error', 'Unable to select images. Please try again.');
    return null;
  }
}

/**
 * Direct binary upload to Backblaze B2 presigned PUT URL
 * Uses native streaming upload via expo-file-system to eliminate Response.blob() warnings
 */
export async function uploadBinaryDirectly({ uploadUrl, fileUri, mimeType, onProgress }) {
  if (!uploadUrl || typeof uploadUrl !== 'string') {
    throw new Error('Valid presigned upload URL is required.');
  }
  if (!fileUri || typeof fileUri !== 'string') {
    throw new Error('Valid file URI is required.');
  }

  // 1. If FileSystem is available, check file info and stream binary directly from disk
  if (FileSystem && FileSystem.createUploadTask && FileSystem.FileSystemUploadType) {
    try {
      let finalSize = null;
      try {
        const info = await FileSystem.getInfoAsync(fileUri);
        if (info.exists && typeof info.size === 'number') {
          finalSize = info.size;
          if (finalSize <= 0) {
            throw new Error(`File is empty (0 bytes).`);
          }
          if (finalSize > MAX_IMAGE_SIZE_BYTES) {
            throw new Error(`Image size (${Math.round(finalSize / (1024 * 1024))}MB) exceeds the 10MB limit.`);
          }
        }
      } catch (infoErr) {
        if (
          infoErr.message &&
          (infoErr.message.includes('is empty') || infoErr.message.includes('exceeds the 10MB limit'))
        ) {
          throw infoErr;
        }
      }

      const uploadTask = FileSystem.createUploadTask(
        uploadUrl,
        fileUri,
        {
          httpMethod: 'PUT',
          uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
          headers: {
            'Content-Type': mimeType,
          },
        },
        (progressData) => {
          if (onProgress && progressData.totalBytesExpectedToSend > 0) {
            const ratio = progressData.totalBytesSent / progressData.totalBytesExpectedToSend;
            onProgress(Math.min(1, Math.max(0, ratio)));
          }
        }
      );

      const result = await uploadTask.uploadAsync();
      if (result && result.status >= 200 && result.status < 300) {
        return { size: finalSize || 0 };
      } else {
        throw new Error(
          `Storage rejected upload with status code ${result?.status || 'unknown'}. Presigned URL may have expired.`
        );
      }
    } catch (fsErr) {
      if (
        fsErr.message &&
        (fsErr.message.includes('Storage rejected upload') ||
          fsErr.message.includes('too small') ||
          fsErr.message.includes('exceeds the 10MB limit'))
      ) {
        throw fsErr;
      }
      console.warn('[MediaService] FileSystem upload failed, falling back to fetch/XHR:', fsErr.message);
    }
  }

  // 2. Fallback for web or environments where createUploadTask is unavailable
  return new Promise(async (resolve, reject) => {
    let blob;
    try {
      const response = await fetch(fileUri);
      if (!response.ok) {
        return reject(
          new Error(`Failed to read file from URI: received HTTP ${response.status} ${response.statusText}`)
        );
      }
      blob = await response.blob();
    } catch (readErr) {
      return reject(new Error('Failed to read image file from device storage: ' + readErr.message));
    }

    if (!blob || blob.size <= 0) {
      return reject(
        new Error(`Image data is empty (0 bytes).`)
      );
    }

    if (blob.size > MAX_IMAGE_SIZE_BYTES) {
      return reject(new Error('Image exceeds the 10MB limit. Please choose a smaller photo.'));
    }

    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl, true);
    xhr.setRequestHeader('Content-Type', mimeType);

    if (xhr.upload && onProgress) {
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) {
          onProgress(Math.min(1, Math.max(0, event.loaded / event.total)));
        }
      };
    }

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve({ size: blob.size });
      } else {
        reject(
          new Error(
            `Storage rejected upload with status code ${xhr.status}. Presigned URL may have expired.`
          )
        );
      }
    };

    xhr.onerror = () => {
      fetch(uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': mimeType },
        body: blob,
      })
        .then((fetchRes) => {
          if (fetchRes.ok) resolve({ size: blob.size });
          else reject(new Error(`Direct upload failed with status ${fetchRes.status}`));
        })
        .catch(() => reject(new Error('Network error uploading image to storage.')));
    };

    xhr.ontimeout = () => {
      reject(new Error('Media upload timed out. Please check your connection.'));
    };

    xhr.send(blob);
  });
}

/**
 * Full image upload flow for chat messages:
 * 1. Request presigned upload URL from Express backend
 * 2. Upload binary bytes directly to Backblaze B2 (never proxying bytes through Express)
 * 3. Return attachment metadata for message creation
 */
export async function uploadImageToB2({ conversationId, asset, onProgress }) {
  if (!conversationId) {
    throw new Error('Conversation ID is required for image upload.');
  }

  const filename = getCleanFilename(asset);
  const mimeType = asset.mimeType || inferMimeType(filename);

  let size = asset.fileSize;
  if (!size || size <= 0) {
    try {
      const info = await FileSystem.getInfoAsync(asset.uri);
      if (info.exists && info.size) size = info.size;
    } catch {}
  }

  if (size !== null && size !== undefined && size <= 0) {
    throw new Error('Image file is empty (0 bytes).');
  }

  if (size && size > MAX_IMAGE_SIZE_BYTES) {
    throw new Error('Image exceeds the 10MB limit. Please choose a smaller photo.');
  }

  // 1. Request presigned URL from backend
  const presignResponse = await chatApi.presignUpload({
    conversationId,
    filename,
    mimeType,
    size: size || 1024,
    mediaType: 'image',
  });

  const { uploadUrl, objectKey } = presignResponse.data || {};
  if (!uploadUrl || !objectKey) {
    throw new Error('Failed to obtain upload authorization from server.');
  }

  // 2. Direct upload to B2 with progress
  const uploadResult = await uploadBinaryDirectly({
    uploadUrl,
    fileUri: asset.uri,
    mimeType,
    onProgress,
  });

  // 3. Return attachment metadata formatted for backend Message creation
  return {
    objectKey,
    key: objectKey,
    mediaType: 'image',
    type: 'image',
    mimeType,
    size: uploadResult.size || size || 1024,
    filename,
    width: asset.width || null,
    height: asset.height || null,
  };
}

/**
 * Upload a photo directly to an album:
 * 1. Request presigned upload URL from Gallery API
 * 2. Stream binary directly to Backblaze B2
 * 3. Return photo object ready to be added to album
 */
export async function uploadAlbumPhotoToB2({ albumId, asset, onProgress }) {
  if (!albumId) {
    throw new Error('Album ID is required for photo upload.');
  }

  const filename = getCleanFilename(asset);
  const mimeType = asset.mimeType || inferMimeType(filename);

  let size = asset.fileSize;
  if (!size || size <= 0) {
    try {
      const info = await FileSystem.getInfoAsync(asset.uri);
      if (info.exists && info.size) size = info.size;
    } catch {}
  }

  if (size !== null && size !== undefined && size <= 0) {
    throw new Error('Image file is empty (0 bytes).');
  }

  if (size && size > MAX_IMAGE_SIZE_BYTES) {
    throw new Error('Image exceeds the 10MB limit. Please choose a smaller photo.');
  }

  // 1. Request presigned URL from Gallery backend
  const presignRes = await galleryApi.presignUpload({
    albumId,
    filename,
    mimeType,
    size: size || 1024,
  });

  const { uploadUrl, objectKey } = presignRes.data || {};
  if (!uploadUrl || !objectKey) {
    throw new Error('Failed to obtain upload authorization for album photo.');
  }

  // 2. Direct upload to B2
  const uploadResult = await uploadBinaryDirectly({
    uploadUrl,
    fileUri: asset.uri,
    mimeType,
    onProgress,
  });

  return {
    objectKey,
    mimeType,
    size: uploadResult.size || size || 1024,
    width: asset.width || null,
    height: asset.height || null,
  };
}

/**
 * Get or fetch cached presigned download URL for a chat attachment
 */
export async function getAttachmentDownloadUrl(conversationId, objectKey) {
  if (!conversationId || !objectKey) {
    throw new Error('conversationId and objectKey are required.');
  }

  const cached = downloadUrlCache.get(objectKey);
  if (cached && cached.expiresAt > Date.now() + 30000) {
    return cached.url;
  }

  if (inFlightRequests.has(objectKey)) {
    return inFlightRequests.get(objectKey);
  }

  const fetchPromise = (async () => {
    try {
      const res = await chatApi.getAttachmentDownloadUrl({
        conversationId,
        objectKey,
      });

      const { downloadUrl, expiresIn = 300 } = res.data || {};
      if (!downloadUrl) {
        throw new Error('Server did not return a valid download URL.');
      }

      downloadUrlCache.set(objectKey, {
        url: downloadUrl,
        expiresAt: Date.now() + expiresIn * 1000,
      });

      return downloadUrl;
    } finally {
      inFlightRequests.delete(objectKey);
    }
  })();

  inFlightRequests.set(objectKey, fetchPromise);
  return fetchPromise;
}

/**
 * Get or fetch cached presigned download URL for an album photo
 * Supports auto-refreshing expired URLs, in-flight deduplication, and optional forceRefresh
 */
export async function getAlbumPhotoDownloadUrl(albumId, objectKey, forceRefresh = false) {
  if (!albumId || !objectKey) {
    throw new Error('albumId and objectKey are required.');
  }

  const cacheKey = `${albumId}:${objectKey}`;

  if (!forceRefresh) {
    const cached = downloadUrlCache.get(cacheKey) || downloadUrlCache.get(objectKey);
    // Cache for 300s, refresh if less than 45s remaining
    if (cached && cached.expiresAt > Date.now() + 45000) {
      return cached.url;
    }
  } else {
    downloadUrlCache.delete(cacheKey);
    downloadUrlCache.delete(objectKey);
  }

  if (inFlightRequests.has(cacheKey)) {
    return inFlightRequests.get(cacheKey);
  }

  const fetchPromise = (async () => {
    try {
      const res = await galleryApi.getPhotoDownloadUrl({
        albumId,
        objectKey,
      });

      const { downloadUrl, expiresIn = 300 } = res.data || {};
      if (!downloadUrl) {
        throw new Error('Server did not return a valid download URL.');
      }

      const expiryTimestamp = Date.now() + expiresIn * 1000;
      downloadUrlCache.set(cacheKey, {
        url: downloadUrl,
        expiresAt: expiryTimestamp,
      });
      downloadUrlCache.set(objectKey, {
        url: downloadUrl,
        expiresAt: expiryTimestamp,
      });

      return downloadUrl;
    } finally {
      inFlightRequests.delete(cacheKey);
    }
  })();

  inFlightRequests.set(cacheKey, fetchPromise);
  return fetchPromise;
}

/**
 * Invalidate cached download URL (e.g. after an error or 403 on image load)
 */
export function invalidateDownloadUrl(objectKey, albumId = null) {
  if (objectKey) {
    downloadUrlCache.delete(objectKey);
    if (albumId) {
      downloadUrlCache.delete(`${albumId}:${objectKey}`);
    }
    // Also sweep any cache key referencing this objectKey
    for (const key of downloadUrlCache.keys()) {
      if (key.includes(objectKey)) {
        downloadUrlCache.delete(key);
      }
    }
  }
}

/**
 * Clear all cached download URLs for a given album
 */
export function clearAlbumCache(albumId) {
  if (!albumId) return;
  for (const key of downloadUrlCache.keys()) {
    if (key.startsWith(`${albumId}:`)) {
      downloadUrlCache.delete(key);
    }
  }
}

export const mediaService = {
  pickImage,
  pickMultipleImages,
  uploadBinaryDirectly,
  uploadImageToB2,
  uploadAlbumPhotoToB2,
  getAttachmentDownloadUrl,
  getAlbumPhotoDownloadUrl,
  invalidateDownloadUrl,
  clearAlbumCache,
};
