const { getCircleRoom } = require('../room.utils');

/**
 * Helper to safely broadcast a gallery event to the circle room ('our-circle')
 * @param {string} eventName
 * @param {object} payload
 */
const emitCircleGalleryEvent = (eventName, payload) => {
  try {
    // Lazily require getIO to prevent circular dependency during module initialization
    const { getIO } = require('../index');
    const io = getIO();
    if (io) {
      io.to(getCircleRoom()).emit(eventName, payload);
    }
  } catch (err) {
    // If Socket.IO is not initialized (e.g. in isolated REST unit tests), fail safely without crashing REST endpoint
    console.warn(`[GallerySocket] Failed to broadcast ${eventName}:`, err.message);
  }
};

/**
 * Broadcasts album_created to all members of our-circle
 * Payload: { albumId, createdBy, createdAt }
 */
const broadcastAlbumCreated = ({ albumId, createdBy, createdAt }) => {
  if (!albumId || !createdBy) return;

  emitCircleGalleryEvent('album_created', {
    albumId: albumId.toString(),
    createdBy: createdBy.toString(),
    createdAt: createdAt instanceof Date ? createdAt.toISOString() : String(createdAt || new Date().toISOString()),
  });
};

/**
 * Broadcasts album_updated to all members of our-circle
 * Payload: { albumId, updatedBy, updatedAt, changedFields }
 */
const broadcastAlbumUpdated = ({ albumId, updatedBy, updatedAt, changedFields = [] }) => {
  if (!albumId || !updatedBy) return;

  emitCircleGalleryEvent('album_updated', {
    albumId: albumId.toString(),
    updatedBy: updatedBy.toString(),
    updatedAt: updatedAt instanceof Date ? updatedAt.toISOString() : String(updatedAt || new Date().toISOString()),
    changedFields: Array.isArray(changedFields) ? changedFields : [],
  });
};

/**
 * Broadcasts album_deleted to all members of our-circle
 * Payload: { albumId, deletedBy }
 */
const broadcastAlbumDeleted = ({ albumId, deletedBy }) => {
  if (!albumId || !deletedBy) return;

  emitCircleGalleryEvent('album_deleted', {
    albumId: albumId.toString(),
    deletedBy: deletedBy.toString(),
  });
};

/**
 * Broadcasts photos_added to all members of our-circle
 * Payload: { albumId, addedBy, photoIds, addedAt }
 */
const broadcastPhotosAdded = ({ albumId, addedBy, photoIds = [], addedAt }) => {
  if (!albumId || !addedBy) return;

  emitCircleGalleryEvent('photos_added', {
    albumId: albumId.toString(),
    addedBy: addedBy.toString(),
    photoIds: (photoIds || []).map((id) => (id?._id ? id._id.toString() : id.toString())),
    addedAt: addedAt instanceof Date ? addedAt.toISOString() : String(addedAt || new Date().toISOString()),
  });
};

/**
 * Broadcasts photo_removed to all members of our-circle
 * Payload: { albumId, photoId, removedBy }
 */
const broadcastPhotoRemoved = ({ albumId, photoId, removedBy }) => {
  if (!albumId || !photoId || !removedBy) return;

  emitCircleGalleryEvent('photo_removed', {
    albumId: albumId.toString(),
    photoId: (photoId?._id ? photoId._id.toString() : photoId.toString()),
    removedBy: removedBy.toString(),
  });
};

/**
 * Registers gallery socket event handlers.
 * Enforces that clients cannot emit server-authoritative gallery events.
 * @param {import('socket.io').Server} io
 * @param {import('socket.io').Socket} socket
 */
const registerGalleryHandlers = (io, socket) => {
  const disallowedEvents = [
    'album_created',
    'album_updated',
    'album_deleted',
    'photos_added',
    'photo_removed',
  ];

  for (const eventName of disallowedEvents) {
    socket.on(eventName, (_payload, callback) => {
      const errorMsg = `Unauthorized: ${eventName} is a server-authoritative event and cannot be emitted by clients.`;
      if (typeof callback === 'function') {
        callback({ success: false, error: errorMsg });
      }
      socket.emit('gallery_error', { error: errorMsg });
    });
  }
};

module.exports = {
  broadcastAlbumCreated,
  broadcastAlbumUpdated,
  broadcastAlbumDeleted,
  broadcastPhotosAdded,
  broadcastPhotoRemoved,
  registerGalleryHandlers,
};
