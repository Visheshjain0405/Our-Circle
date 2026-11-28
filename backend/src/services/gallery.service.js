const mongoose = require('mongoose');
const Album = require('../models/album.model');
const Conversation = require('../models/conversation.model');
const Message = require('../models/message.model');
const User = require('../models/user.model');
const { storageService } = require('./storage.service');
const { cleanupService } = require('./cleanup.service');
const notificationService = require('./notification.service');
const AppError = require('../utils/appError');
const {
  broadcastAlbumCreated,
  broadcastAlbumUpdated,
  broadcastAlbumDeleted,
  broadcastPhotosAdded,
  broadcastPhotoRemoved,
} = require('../socket/handlers/gallery.handler');

class GalleryService {
  /**
   * Verify that user belongs to the active circle.
   */
  async verifyCircleMember(userId) {
    if (!userId) {
      throw new AppError('Authentication required.', 401);
    }

    const conversation = await Conversation.findOne({ type: 'group' });
    if (!conversation) {
      return true; // No group restriction initialized yet
    }

    const isMember = conversation.members.some((m) => {
      const id = m._id ? m._id.toString() : m.toString();
      return id === userId.toString();
    });

    if (!isMember) {
      throw new AppError('Access denied. You are not a member of this circle.', 403);
    }

    return true;
  }

  /**
   * GET /api/v1/gallery/albums
   * Retrieve all albums sorted by most recent activity
   */
  async getAlbums(userId) {
    await this.verifyCircleMember(userId);

    const albums = await Album.find()
      .sort({ lastPhotoAddedAt: -1, createdAt: -1 })
      .populate('createdBy', 'name email avatar');

    return albums;
  }

  /**
   * POST /api/v1/gallery/albums
   * Create a new circle album
   */
  async createAlbum({ userId, name, description = '', coverImage = null }) {
    await this.verifyCircleMember(userId);

    if (!name || name.trim().length === 0) {
      throw new AppError('Album name is required.', 400);
    }

    // If cover image provided, verify it exists and is a valid image in storage
    if (coverImage && coverImage.objectKey) {
      const meta = await storageService.getObjectMetadata(coverImage.objectKey);
      if (!meta.exists) {
        throw new AppError('Cover image object not found in storage.', 400);
      }
      storageService.validateStoredImageMetadata(meta, coverImage.objectKey, coverImage.mimeType);
      if (meta.contentType) {
        coverImage.mimeType = meta.contentType;
      }
    }

    const album = await Album.create({
      name: name.trim(),
      description: description ? description.trim() : '',
      coverImage: coverImage || { objectKey: null, mimeType: null },
      createdBy: userId,
      photos: [],
      photoCount: 0,
      lastPhotoAddedAt: new Date(),
    });

    await album.populate('createdBy', 'name email avatar');

    // Broadcast real-time event to circle members
    broadcastAlbumCreated({
      albumId: album._id,
      createdBy: userId,
      createdAt: album.createdAt,
    });

    // Dispatch persistent in-app and push notification to other circle members
    try {
      const creatorName = album.createdBy?.name || 'A circle member';
      notificationService.notifyCircleMembers({
        actorId: userId,
        type: 'album_created',
        title: 'New album created',
        body: `${creatorName} created an album called ${album.name}.`,
        entityType: 'album',
        entityId: album._id,
        metadata: {
          albumId: album._id,
          albumName: album.name,
        },
        deduplicationKeyPrefix: `album_created_${album._id}`,
      }).catch((notifErr) => {
        console.warn('[Gallery] Failed to dispatch album_created notification:', notifErr.message);
      });
    } catch (notifErr) {
      console.warn('[Gallery] Notification dispatch error in createAlbum:', notifErr.message);
    }

    return album;
  }

  /**
   * GET /api/v1/gallery/albums/:albumId
   * Retrieve album details with all photos
   */
  async getAlbumById({ albumId, userId }) {
    await this.verifyCircleMember(userId);

    if (!mongoose.Types.ObjectId.isValid(albumId)) {
      throw new AppError('Invalid album ID format.', 400);
    }

    const album = await Album.findById(albumId)
      .populate('createdBy', 'name email avatar')
      .populate('photos.uploadedBy', 'name email avatar');

    if (!album) {
      throw new AppError('Album not found.', 404);
    }

    return album;
  }

  /**
   * PATCH /api/v1/gallery/albums/:albumId
   * Update album name, description, or cover image
   * Policy: Any authenticated member of the circle can edit album metadata.
   */
  async updateAlbum({ albumId, userId, name, description, coverImage }) {
    await this.verifyCircleMember(userId);

    if (!mongoose.Types.ObjectId.isValid(albumId)) {
      throw new AppError('Invalid album ID format.', 400);
    }

    const album = await Album.findById(albumId);
    if (!album) {
      throw new AppError('Album not found.', 404);
    }

    const changedFields = [];

    if (name !== undefined) {
      if (!name || name.trim().length === 0) {
        throw new AppError('Album name cannot be empty.', 400);
      }
      if (name.trim().length > 100) {
        throw new AppError('Album name cannot exceed 100 characters.', 400);
      }
      album.name = name.trim();
      changedFields.push('name');
    }

    if (description !== undefined) {
      album.description = description ? description.trim() : '';
      changedFields.push('description');
    }

    if (coverImage !== undefined) {
      changedFields.push('coverImage');
      const oldCoverKey = album.coverImage?.objectKey || album.coverImage?.key;

      if (coverImage === null || coverImage.objectKey === null || coverImage.objectKey === '') {
        // Remove cover image (falls back to first album photo in UI)
        album.coverImage = { objectKey: null, key: null, mimeType: null };

        // Check if old cover was unreferenced and can be safely deleted from B2
        if (oldCoverKey) {
          const inCurrentPhotos = album.photos.some(
            (p) => (p.objectKey || p.key) === oldCoverKey
          );
          const inOtherAlbums = await Album.findOne({
            _id: { $ne: album._id },
            $or: [
              { 'photos.objectKey': oldCoverKey },
              { 'photos.key': oldCoverKey },
              { 'coverImage.objectKey': oldCoverKey },
              { 'coverImage.key': oldCoverKey },
            ],
          });
          const inMessages = await Message.findOne({
            'attachments.objectKey': oldCoverKey,
            deletedAt: null,
          });

          if (!inCurrentPhotos && !inOtherAlbums && !inMessages) {
            try {
              await storageService.deleteAlbumObject({
                objectKey: oldCoverKey,
                albumId: album._id.toString(),
              });
            } catch (cleanupErr) {
              console.error(
                `[Gallery] Failed to delete removed cover from B2: ${oldCoverKey}`,
                cleanupErr
              );
              await cleanupService.recordFailedCleanup({
                objectKey: oldCoverKey,
                albumId: album._id,
                source: 'cover_remove',
                lastError: cleanupErr.message,
              });
            }
          }
        }
      } else if (coverImage.objectKey || coverImage.key) {
        const key = coverImage.objectKey || coverImage.key;

        // Security check: Verify that the objectKey belongs to this album
        const belongs = storageService.verifyAlbumObjectKeyBelongsToAlbum(key, album._id);
        if (!belongs) {
          throw new AppError('Cover image objectKey does not belong to this album.', 403);
        }

        // Check if setting an existing photo as cover
        const existingPhoto = album.photos.find(
          (p) => (p.objectKey || p.key) === key
        );

        if (coverImage.isExistingPhoto === true && !existingPhoto) {
          throw new AppError('Selected cover photo does not exist in this album.', 400);
        }

        if (existingPhoto) {
          // Setting existing album photo as cover without uploading a duplicate
          album.coverImage = {
            objectKey: existingPhoto.objectKey,
            key: existingPhoto.objectKey,
            mimeType: existingPhoto.mimeType || 'image/jpeg',
          };
        } else {
          // Newly uploaded cover image: verify in B2 storage and validate signature
          const meta = await storageService.getObjectMetadata(key);
          if (!meta.exists) {
            throw new AppError('Cover image not found in storage.', 400);
          }
          storageService.validateStoredImageMetadata(meta, key, coverImage.mimeType);
          const mimeType = meta.contentType || coverImage.mimeType || 'image/jpeg';
          album.coverImage = {
            objectKey: key,
            key,
            mimeType,
          };
        }

        // Safe Cover Replacement: if old cover was unreferenced, delete it from B2
        if (oldCoverKey && oldCoverKey !== key) {
          const inCurrentPhotos = album.photos.some(
            (p) => (p.objectKey || p.key) === oldCoverKey
          );
          const inOtherAlbums = await Album.findOne({
            _id: { $ne: album._id },
            $or: [
              { 'photos.objectKey': oldCoverKey },
              { 'photos.key': oldCoverKey },
              { 'coverImage.objectKey': oldCoverKey },
              { 'coverImage.key': oldCoverKey },
            ],
          });
          const inMessages = await Message.findOne({
            'attachments.objectKey': oldCoverKey,
            deletedAt: null,
          });

          if (!inCurrentPhotos && !inOtherAlbums && !inMessages) {
            try {
              await storageService.deleteAlbumObject({
                objectKey: oldCoverKey,
                albumId: album._id.toString(),
              });
            } catch (cleanupErr) {
              console.error(
                `[Gallery] Failed to delete replaced cover from B2: ${oldCoverKey}`,
                cleanupErr
              );
              await cleanupService.recordFailedCleanup({
                objectKey: oldCoverKey,
                albumId: album._id,
                source: 'cover_replace',
                lastError: cleanupErr.message,
              });
            }
          }
        }
      }
    }

    await album.save();
    await album.populate('createdBy', 'name email avatar');

    // Broadcast real-time event to circle members
    broadcastAlbumUpdated({
      albumId: album._id,
      updatedBy: userId,
      updatedAt: album.updatedAt,
      changedFields,
    });

    // Dispatch notification to other circle members if meaningful fields changed
    if (changedFields && changedFields.length > 0) {
      try {
        const updater = await User.findById(userId).select('name');
        const updaterName = updater?.name || 'A circle member';
        notificationService.notifyCircleMembers({
          actorId: userId,
          type: 'album_updated',
          title: 'Album updated',
          body: `${updaterName} updated the album ${album.name}.`,
          entityType: 'album',
          entityId: album._id,
          metadata: {
            albumId: album._id,
            albumName: album.name,
            changedFields,
          },
          deduplicationKeyPrefix: `album_updated_${album._id}_${Date.now()}`,
        }).catch((notifErr) => {
          console.warn('[Gallery] Failed to dispatch album_updated notification:', notifErr.message);
        });
      } catch (notifErr) {
        console.warn('[Gallery] Notification dispatch error in updateAlbum:', notifErr.message);
      }
    }

    return album;
  }

  /**
   * DELETE /api/v1/gallery/albums/:albumId
   * Delete an entire album with safe Backblaze B2 cleanup
   */
  async deleteAlbum({ albumId, userId }) {
    await this.verifyCircleMember(userId);

    if (!mongoose.Types.ObjectId.isValid(albumId)) {
      throw new AppError('Invalid album ID format.', 400);
    }

    const album = await Album.findById(albumId);
    if (!album) {
      throw new AppError('Album not found.', 404);
    }

    if (album.createdBy.toString() !== userId.toString()) {
      throw new AppError('Only the album creator can delete this album.', 403);
    }

    // 1. Collect all unique photo and cover object keys belonging to this album
    const keysSet = new Set();
    if (album.coverImage?.objectKey) {
      keysSet.add(album.coverImage.objectKey);
    }
    if (album.coverImage?.key) {
      keysSet.add(album.coverImage.key);
    }
    if (Array.isArray(album.photos)) {
      for (const p of album.photos) {
        if (p.objectKey) keysSet.add(p.objectKey);
        else if (p.key) keysSet.add(p.key);
      }
    }
    const allAlbumKeys = Array.from(keysSet);

    // 2. Determine which keys are shared with other albums or chat messages
    const referencedKeys = new Set();

    if (allAlbumKeys.length > 0) {
      const otherAlbums = await Album.find({
        _id: { $ne: albumId },
        $or: [
          { 'photos.objectKey': { $in: allAlbumKeys } },
          { 'photos.key': { $in: allAlbumKeys } },
          { 'coverImage.objectKey': { $in: allAlbumKeys } },
          { 'coverImage.key': { $in: allAlbumKeys } },
        ],
      })
        .select('photos.objectKey photos.key coverImage.objectKey coverImage.key')
        .lean();

      for (const oa of otherAlbums) {
        if (oa.coverImage?.objectKey && keysSet.has(oa.coverImage.objectKey)) {
          referencedKeys.add(oa.coverImage.objectKey);
        }
        if (oa.coverImage?.key && keysSet.has(oa.coverImage.key)) {
          referencedKeys.add(oa.coverImage.key);
        }
        if (Array.isArray(oa.photos)) {
          for (const p of oa.photos) {
            if (p.objectKey && keysSet.has(p.objectKey)) {
              referencedKeys.add(p.objectKey);
            }
            if (p.key && keysSet.has(p.key)) {
              referencedKeys.add(p.key);
            }
          }
        }
      }

      const activeMessages = await Message.find({
        'attachments.objectKey': { $in: allAlbumKeys },
        deletedAt: null,
      })
        .select('attachments.objectKey')
        .lean();

      for (const msg of activeMessages) {
        if (Array.isArray(msg.attachments)) {
          for (const att of msg.attachments) {
            if (att.objectKey && keysSet.has(att.objectKey)) {
              referencedKeys.add(att.objectKey);
            }
          }
        }
      }
    }

    const unreferencedKeys = allAlbumKeys.filter((k) => !referencedKeys.has(k));
    const retainedKeysList = allAlbumKeys.filter((k) => referencedKeys.has(k));

    // 3. Delete unreferenced objects from B2 storage
    let cleanupResult = { deleted: [], failed: [] };
    if (unreferencedKeys.length > 0) {
      cleanupResult = await storageService.deleteAlbumObjects({
        albumId: album._id.toString(),
        objectKeys: unreferencedKeys,
      });
      if (cleanupResult.failed && cleanupResult.failed.length > 0) {
        console.warn(
          `[Gallery] Partial storage cleanup failure for album ${albumId}:`,
          cleanupResult.failed
        );
        for (const f of cleanupResult.failed) {
          await cleanupService.recordFailedCleanup({
            objectKey: f.key,
            albumId: album._id,
            source: 'album_delete',
            lastError: f.error,
          });
        }
      }
    }

    // 4. Delete the album record from MongoDB safely
    await Album.findByIdAndDelete(albumId);

    // Broadcast real-time event to circle members
    broadcastAlbumDeleted({
      albumId: album._id,
      deletedBy: userId,
    });

    // Dispatch notification to other circle members (does not generate notifications for individual photos)
    try {
      const deleter = await User.findById(userId).select('name');
      const deleterName = deleter?.name || 'A circle member';
      const deletedAlbumName = album.name;
      notificationService.notifyCircleMembers({
        actorId: userId,
        type: 'album_deleted',
        title: 'Album deleted',
        body: `${deleterName} deleted the album ${deletedAlbumName}.`,
        entityType: 'album',
        entityId: album._id,
        metadata: {
          albumId: album._id,
          albumName: deletedAlbumName,
          isDeleted: true,
        },
        deduplicationKeyPrefix: `album_deleted_${album._id}`,
      }).catch((notifErr) => {
        console.warn('[Gallery] Failed to dispatch album_deleted notification:', notifErr.message);
      });
    } catch (notifErr) {
      console.warn('[Gallery] Notification dispatch error in deleteAlbum:', notifErr.message);
    }

    return {
      success: true,
      message: 'Album deleted successfully',
      deletedKeys: cleanupResult.deleted,
      retainedKeys: retainedKeysList,
      failedKeys: cleanupResult.failed,
    };
  }

  /**
   * POST /api/v1/gallery/albums/:albumId/photos
   * Add multiple photos to an album
   */
  async addPhotosToAlbum({ albumId, userId, photos }) {
    await this.verifyCircleMember(userId);

    if (!mongoose.Types.ObjectId.isValid(albumId)) {
      throw new AppError('Invalid album ID format.', 400);
    }

    const album = await Album.findById(albumId);
    if (!album) {
      throw new AppError('Album not found.', 404);
    }

    if (!Array.isArray(photos) || photos.length === 0) {
      throw new AppError('At least one photo is required.', 400);
    }

    const validatedPhotos = [];

    for (const p of photos) {
      const objectKey = p.objectKey || p.key;
      if (!objectKey) {
        throw new AppError('Photo objectKey is required.', 400);
      }

      // Enforce that objectKey belongs to this album
      const belongs = storageService.verifyAlbumObjectKeyBelongsToAlbum(objectKey, album._id);
      if (!belongs) {
        throw new AppError('Photo objectKey does not belong to this album.', 403);
      }

      // Verify object exists in B2 and is a valid image (>= 100 bytes, allowed MIME type)
      const meta = await storageService.getObjectMetadata(objectKey);
      if (!meta.exists) {
        throw new AppError(`Photo object not found in storage: ${objectKey}`, 400);
      }
      storageService.validateStoredImageMetadata(meta, objectKey, p.mimeType);

      validatedPhotos.push({
        objectKey,
        key: objectKey,
        filename: p.filename || 'photo.jpg',
        mimeType: meta.contentType || p.mimeType || 'image/jpeg',
        size: meta.contentLength, // Always record actual byte length stored in B2!
        width: p.width || null,
        height: p.height || null,
        caption: p.caption ? p.caption.trim() : null,
        uploadedBy: userId,
        createdAt: new Date(),
      });
    }

    album.photos.push(...validatedPhotos);
    album.photoCount = album.photos.length;
    album.lastPhotoAddedAt = new Date();

    // If album has no coverImage, set first photo as cover
    if (!album.coverImage?.objectKey && album.photos.length > 0) {
      album.coverImage = {
        objectKey: album.photos[0].objectKey,
        mimeType: album.photos[0].mimeType,
      };
    }

    await album.save();
    await album.populate('photos.uploadedBy', 'name email avatar');

    // Extract newly added photo IDs
    const addedPhotoIds = album.photos
      .slice(-validatedPhotos.length)
      .map((p) => p._id.toString());

    // Broadcast real-time event to circle members
    broadcastPhotosAdded({
      albumId: album._id,
      addedBy: userId,
      photoIds: addedPhotoIds,
      addedAt: album.lastPhotoAddedAt,
    });

    // Dispatch a single consolidated notification to other circle members
    try {
      const uploader = await User.findById(userId).select('name');
      const uploaderName = uploader?.name || 'A circle member';
      const count = validatedPhotos.length;
      const photoWord = count === 1 ? 'a photo' : `${count} photos`;
      notificationService.notifyCircleMembers({
        actorId: userId,
        type: 'photos_added',
        title: 'New memories added',
        body: `${uploaderName} shared ${photoWord} in ${album.name}.`,
        entityType: 'album',
        entityId: album._id,
        metadata: {
          albumId: album._id,
          albumName: album.name,
          photoCount: count,
        },
        deduplicationKeyPrefix: `photos_added_${album._id}_${Date.now()}`,
      }).catch((notifErr) => {
        console.warn('[Gallery] Failed to dispatch photos_added notification:', notifErr.message);
      });
    } catch (notifErr) {
      console.warn('[Gallery] Notification dispatch error in addPhotosToAlbum:', notifErr.message);
    }

    return album;
  }

  /**
   * DELETE /api/v1/gallery/albums/:albumId/photos/:photoId
   * Remove a photo from an album without breaking other references
   */
  async removePhotoFromAlbum({ albumId, photoId, userId }) {
    await this.verifyCircleMember(userId);

    if (!mongoose.Types.ObjectId.isValid(albumId) || !mongoose.Types.ObjectId.isValid(photoId)) {
      throw new AppError('Invalid ID format.', 400);
    }

    const album = await Album.findById(albumId);
    if (!album) {
      throw new AppError('Album not found.', 404);
    }

    const photo = album.photos.find((p) => p._id.toString() === photoId.toString());
    if (!photo) {
      throw new AppError('Photo not found in album.', 404);
    }

    const isUploader = photo.uploadedBy.toString() === userId.toString();
    const isCreator = album.createdBy.toString() === userId.toString();
    if (!isUploader && !isCreator) {
      throw new AppError('You can only remove photos you uploaded or from albums you created.', 403);
    }

    const photoKey = photo.objectKey || photo.key;

    // Remove photo from album
    album.photos = album.photos.filter((p) => p._id.toString() !== photoId.toString());
    album.photoCount = album.photos.length;

    // If removed photo was the coverImage, pick next photo or null
    if (album.coverImage?.objectKey === photoKey || album.coverImage?.key === photoKey) {
      album.coverImage =
        album.photos.length > 0
          ? {
              objectKey: album.photos[0].objectKey,
              key: album.photos[0].objectKey,
              mimeType: album.photos[0].mimeType,
            }
          : { objectKey: null, key: null, mimeType: null };
    }

    await album.save();

    // Broadcast real-time event to circle members
    broadcastPhotoRemoved({
      albumId: album._id,
      photoId,
      removedBy: userId,
    });

    // Check if other messages or albums reference this photo before any B2 deletion
    const otherAlbum = await Album.findOne({
      _id: { $ne: album._id },
      $or: [
        { 'photos.objectKey': photoKey },
        { 'photos.key': photoKey },
        { 'coverImage.objectKey': photoKey },
        { 'coverImage.key': photoKey },
      ],
    });

    const isCurrentAlbumCover =
      album.coverImage?.objectKey === photoKey || album.coverImage?.key === photoKey;

    const messageRef = await Message.findOne({
      'attachments.objectKey': photoKey,
      deletedAt: null,
    });

    let storageDeleted = false;
    if (!otherAlbum && !isCurrentAlbumCover && !messageRef) {
      // Safe to clean up B2 object as no other references exist
      try {
        await storageService.deleteAlbumObject({
          objectKey: photoKey,
          albumId: album._id.toString(),
        });
        storageDeleted = true;
      } catch (cleanupErr) {
        console.error(`[Gallery] Failed to delete album photo object from B2: ${photoKey}`, cleanupErr);
        await cleanupService.recordFailedCleanup({
          objectKey: photoKey,
          albumId: album._id,
          source: 'photo_delete',
          lastError: cleanupErr.message,
        });
        throw new AppError(
          `Photo removed from album, but storage deletion failed: ${cleanupErr.message}`,
          502
        );
      }
    }

    return {
      success: true,
      message: 'Photo removed from album successfully',
      storageDeleted,
    };
  }

  /**
   * POST /api/v1/gallery/uploads/presign
   * Generate short-lived presigned PUT URL for album photo
   */
  async getPresignedAlbumUploadUrl({ albumId, userId, filename, mimeType, size, mediaType = 'image' }) {
    await this.verifyCircleMember(userId);

    if (!mongoose.Types.ObjectId.isValid(albumId)) {
      throw new AppError('Invalid album ID format.', 400);
    }

    const album = await Album.findById(albumId);
    if (!album) {
      throw new AppError('Album not found.', 404);
    }

    return await storageService.generatePresignedAlbumUploadUrl({
      albumId: album._id.toString(),
      filename,
      mimeType,
      size,
      mediaType,
    });
  }

  /**
   * POST /api/v1/gallery/photos/download-url
   * Generate presigned GET download URL for album photo
   */
  async getPhotoDownloadUrl({ albumId, userId, objectKey }) {
    await this.verifyCircleMember(userId);

    if (!mongoose.Types.ObjectId.isValid(albumId)) {
      throw new AppError('Invalid album ID format.', 400);
    }

    const album = await Album.findById(albumId);
    if (!album) {
      throw new AppError('Album not found.', 404);
    }

    const belongsToAlbumPrefix = storageService.verifyAlbumObjectKeyBelongsToAlbum(objectKey, album._id);
    const isCover = (album.coverImage?.objectKey === objectKey) || (album.coverImage?.key === objectKey);
    const isPhoto = Array.isArray(album.photos) && album.photos.some((p) => (p.objectKey || p.key) === objectKey);

    if (!belongsToAlbumPrefix && !isCover && !isPhoto) {
      throw new AppError('Photo does not belong to this album.', 403);
    }

    return await storageService.generatePresignedDownloadUrl({ objectKey });
  }
}

module.exports = new GalleryService();
