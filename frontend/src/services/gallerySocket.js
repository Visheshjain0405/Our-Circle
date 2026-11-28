import { AppState } from 'react-native';
import { socketService } from './socket';

/**
 * Service to subscribe to real-time Gallery synchronization events via Socket.IO
 * Automatically handles socket reconnects and AppState background/foreground recovery.
 */

/**
 * Subscribes to all real-time gallery events
 * @param {object} callbacks
 * @param {Function} [callbacks.onAlbumCreated]
 * @param {Function} [callbacks.onAlbumUpdated]
 * @param {Function} [callbacks.onAlbumDeleted]
 * @param {Function} [callbacks.onPhotosAdded]
 * @param {Function} [callbacks.onPhotoRemoved]
 * @param {Function} [callbacks.onReconnect]
 * @returns {Function} unsubscribe cleanup function
 */
export function subscribeToGalleryEvents({
  onAlbumCreated,
  onAlbumUpdated,
  onAlbumDeleted,
  onPhotosAdded,
  onPhotoRemoved,
  onReconnect,
} = {}) {
  // Ensure socket connection is active
  socketService.connect().catch((err) => {
    console.warn('[GallerySocket] Initial connection error:', err.message);
  });

  const unsubs = [];

  // 1. album_created
  if (typeof onAlbumCreated === 'function') {
    unsubs.push(socketService.on('album_created', onAlbumCreated));
  }

  // 2. album_updated
  if (typeof onAlbumUpdated === 'function') {
    unsubs.push(socketService.on('album_updated', onAlbumUpdated));
  }

  // 3. album_deleted
  if (typeof onAlbumDeleted === 'function') {
    unsubs.push(socketService.on('album_deleted', onAlbumDeleted));
  }

  // 4. photos_added
  if (typeof onPhotosAdded === 'function') {
    unsubs.push(socketService.on('photos_added', onPhotosAdded));
  }

  // 5. photo_removed
  if (typeof onPhotoRemoved === 'function') {
    unsubs.push(socketService.on('photo_removed', onPhotoRemoved));
  }

  // 6. Socket Reconnection handler
  if (typeof onReconnect === 'function') {
    unsubs.push(socketService.on('connect', onReconnect));
  }

  // 7. AppState listener: fetch latest state when returning from background
  let appStateCurrent = AppState.currentState;
  const appStateSub = AppState.addEventListener('change', (nextAppState) => {
    if (appStateCurrent && appStateCurrent.match(/inactive|background/) && nextAppState === 'active') {
      // Device returned to foreground
      socketService.connect().catch(() => {});
      if (typeof onReconnect === 'function') {
        onReconnect();
      }
    }
    appStateCurrent = nextAppState;
  });

  // Return comprehensive cleanup function
  return () => {
    for (const unsub of unsubs) {
      if (typeof unsub === 'function') {
        unsub();
      }
    }
    appStateSub?.remove?.();
  };
}
