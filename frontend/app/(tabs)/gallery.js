import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  FlatList,
  Modal,
  TextInput,
  Image,
  ActivityIndicator,
  Alert,
  Dimensions,
  StyleSheet,
  RefreshControl,
  ScrollView,
  StatusBar,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Plus,
  FolderPlus,
  Images,
  ArrowLeft,
  Trash2,
  X,
  Camera,
  Calendar,
  Clock,
  Sparkles,
  AlertCircle,
  RefreshCw,
  Check,
  User as UserIcon,
  Edit3,
} from 'lucide-react-native';

import { colors, borderRadius, typography, spacing } from '../../src/theme/tokens';
import { galleryApi } from '../../src/services/api';
import { mediaService } from '../../src/services/mediaService';
import { subscribeToGalleryEvents } from '../../src/services/gallerySocket';
import { useAuth } from '../../src/context/AuthContext';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');
const ALBUM_CARD_WIDTH = (SCREEN_WIDTH - 48) / 2;
const PHOTO_GRID_SIZE = (SCREEN_WIDTH - 36) / 3;

/**
 * Format relative or short date
 */
function formatDate(dateString) {
  if (!dateString) return 'Just now';
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now - date;
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/**
 * Cover Image component that fetches and caches presigned download URL
 */
function AlbumCoverImage({ albumId, coverImage, photos = [] }) {
  const [url, setUrl] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  // Look for cover image objectKey or fallback to first photo's objectKey
  const objectKey =
    coverImage?.objectKey ||
    coverImage?.key ||
    (photos && photos.length > 0 && (photos[0].objectKey || photos[0].key));

  const loadUrl = useCallback(
    async (forceRefresh = false) => {
      if (!objectKey || !albumId) {
        setLoading(false);
        return;
      }

      if (forceRefresh) {
        mediaService.invalidateDownloadUrl(objectKey, albumId);
      }

      setLoading(true);
      setError(false);

      try {
        const downloadUrl = await mediaService.getAlbumPhotoDownloadUrl(
          albumId,
          objectKey,
          forceRefresh
        );
        setUrl(downloadUrl);
      } catch (err) {
        setError(true);
      } finally {
        setLoading(false);
      }
    },
    [albumId, objectKey]
  );

  useEffect(() => {
    loadUrl(false);
  }, [loadUrl]);

  if (!objectKey || (error && !url)) {
    return (
      <View
        style={[
          styles.coverPlaceholder,
          { backgroundColor: colors.primary.subtle },
        ]}
      >
        <Images size={32} color={colors.primary.DEFAULT} strokeWidth={1.75} />
      </View>
    );
  }

  return (
    <View style={styles.coverWrapper}>
      {loading && (
        <View style={styles.coverLoading}>
          <ActivityIndicator size="small" color={colors.primary.DEFAULT} />
        </View>
      )}
      {url ? (
        <Image
          source={{ uri: url }}
          style={styles.coverImage}
          resizeMode="cover"
          onLoadStart={() => setLoading(true)}
          onLoadEnd={() => setLoading(false)}
          onError={() => {
            mediaService.invalidateDownloadUrl(objectKey, albumId);
            setError(true);
            setLoading(false);
          }}
        />
      ) : null}
    </View>
  );
}

/**
 * Single photo thumbnail in album grid
 */
function PhotoGridThumbnail({ albumId, photo, onPress, onLongPress }) {
  const [url, setUrl] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const objectKey = photo?.objectKey || photo?.key;

  const loadUrl = useCallback(
    async (forceRefresh = false) => {
      if (!objectKey || !albumId) {
        setLoading(false);
        return;
      }

      if (forceRefresh) {
        mediaService.invalidateDownloadUrl(objectKey, albumId);
      }

      setLoading(true);
      setError(false);

      try {
        const downloadUrl = await mediaService.getAlbumPhotoDownloadUrl(
          albumId,
          objectKey,
          forceRefresh
        );
        setUrl(downloadUrl);
      } catch (err) {
        setError(true);
      } finally {
        setLoading(false);
      }
    },
    [albumId, objectKey]
  );

  useEffect(() => {
    loadUrl(false);
  }, [loadUrl]);

  return (
    <TouchableOpacity
      activeOpacity={0.8}
      onPress={() => onPress && onPress(photo, url)}
      onLongPress={() => onLongPress && onLongPress(photo)}
      style={styles.photoGridItem}
    >
      {loading && (
        <View style={styles.photoLoadingPlaceholder}>
          <ActivityIndicator size="small" color={colors.primary.DEFAULT} />
        </View>
      )}
      {error ? (
        <TouchableOpacity
          style={[styles.photoLoadingPlaceholder, { backgroundColor: '#FDEFF0' }]}
          onPress={() => loadUrl(true)}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <RefreshCw size={16} color={colors.secondary.DEFAULT} />
        </TouchableOpacity>
      ) : url ? (
        <Image
          source={{ uri: url }}
          style={styles.photoThumbnail}
          resizeMode="cover"
          onLoadStart={() => setLoading(true)}
          onLoadEnd={() => setLoading(false)}
          onError={() => {
            mediaService.invalidateDownloadUrl(objectKey, albumId);
            setError(true);
            setLoading(false);
          }}
        />
      ) : null}
    </TouchableOpacity>
  );
}

/**
 * Dedicated Full-Screen Lightbox Viewer with automatic signed URL loading and retry
 */
function LightboxViewer({
  albumId,
  photo,
  initialUrl,
  index,
  totalCount,
  onClose,
  onDelete,
  onSetAsCover,
  isCreator,
  isSettingCover,
  isCurrentCover,
  canDelete,
  insets,
}) {
  const [url, setUrl] = useState(initialUrl || null);
  const [loading, setLoading] = useState(!initialUrl);
  const [error, setError] = useState(false);

  const objectKey = photo?.objectKey || photo?.key;

  const fetchUrl = useCallback(
    async (forceRefresh = false) => {
      if (!objectKey || !albumId) return;

      if (forceRefresh) {
        mediaService.invalidateDownloadUrl(objectKey, albumId);
      }

      setLoading(true);
      setError(false);

      try {
        const signedUrl = await mediaService.getAlbumPhotoDownloadUrl(
          albumId,
          objectKey,
          forceRefresh
        );
        setUrl(signedUrl);
      } catch (err) {
        console.warn('[Lightbox] Failed to get signed URL:', err.message);
        setError(true);
      } finally {
        setLoading(false);
      }
    },
    [albumId, objectKey]
  );

  useEffect(() => {
    if (!initialUrl) {
      fetchUrl(false);
    } else {
      setUrl(initialUrl);
      setLoading(false);
      setError(false);
    }
  }, [initialUrl, fetchUrl]);

  return (
    <View style={[styles.lightboxContainer, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <StatusBar barStyle="light-content" backgroundColor="#000000" />

      {/* Lightbox Header */}
      <View style={styles.lightboxHeader}>
        <TouchableOpacity
          style={styles.lightboxCloseBtn}
          onPress={onClose}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          accessibilityLabel="Close photo viewer"
        >
          <X size={24} color="#FFFFFF" />
        </TouchableOpacity>

        <Text style={styles.lightboxCounter}>
          {totalCount > 0 ? `${index + 1} of ${totalCount}` : 'Photo'}
        </Text>

        {canDelete ? (
          <TouchableOpacity
            style={styles.lightboxDeleteBtn}
            onPress={() => onDelete && onDelete(photo)}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            accessibilityLabel="Remove photo"
          >
            <Trash2 size={20} color={colors.secondary.DEFAULT} />
          </TouchableOpacity>
        ) : (
          <View style={{ width: 36 }} />
        )}
      </View>

      {/* Lightbox Image Container */}
      <View style={styles.lightboxImageContainer}>
        {loading && (
          <View style={styles.lightboxLoadingContainer}>
            <ActivityIndicator size="large" color="#FFFFFF" />
            <Text style={styles.lightboxLoadingText}>Loading high-res photo...</Text>
          </View>
        )}

        {error ? (
          <View style={styles.lightboxErrorContainer}>
            <AlertCircle size={36} color={colors.secondary.DEFAULT} />
            <Text style={styles.lightboxErrorText}>Unable to load photo</Text>
            <TouchableOpacity
              style={styles.lightboxRetryBtn}
              onPress={() => fetchUrl(true)}
            >
              <RefreshCw size={16} color="#FFFFFF" />
              <Text style={styles.lightboxRetryText}>Tap to Retry</Text>
            </TouchableOpacity>
          </View>
        ) : url ? (
          <Image
            source={{ uri: url }}
            style={styles.lightboxImage}
            resizeMode="contain"
            onLoadStart={() => setLoading(true)}
            onLoadEnd={() => setLoading(false)}
            onError={() => {
              mediaService.invalidateDownloadUrl(objectKey, albumId);
              setError(true);
              setLoading(false);
            }}
          />
        ) : null}
      </View>

      {/* Lightbox Footer */}
      <View style={styles.lightboxFooter}>
        <View style={styles.lightboxFooterRow}>
          <View style={styles.lightboxUserCircle}>
            <UserIcon size={14} color="#FFFFFF" />
          </View>
          <View>
            <Text style={styles.lightboxUploader}>
              {photo?.uploadedBy?.name || 'Circle Member'}
            </Text>
            <Text style={styles.lightboxDate}>
              {formatDate(photo?.uploadedAt || photo?.createdAt)}
            </Text>
          </View>
        </View>

        {/* Set Existing Photo as Album Cover (Any Circle Member) */}
        <TouchableOpacity
          style={[
            styles.setCoverButton,
            isCurrentCover && styles.setCoverButtonActive,
          ]}
          onPress={() => onSetAsCover && onSetAsCover(photo)}
          disabled={isSettingCover || isCurrentCover}
          activeOpacity={0.8}
          accessibilityLabel="Set as album cover"
        >
          {isSettingCover ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : isCurrentCover ? (
            <View style={styles.setCoverContentRow}>
              <Check size={14} color="#55BFA5" strokeWidth={2.5} />
              <Text style={styles.setCoverTextActive}>Album Cover</Text>
            </View>
          ) : (
            <View style={styles.setCoverContentRow}>
              <Sparkles size={14} color="#FFFFFF" />
              <Text style={styles.setCoverText}>Set as Album Cover</Text>
            </View>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

/**
 * Main Gallery Screen Component
 */
export default function GalleryScreen() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();

  // State
  const [albums, setAlbums] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedAlbum, setSelectedAlbum] = useState(null);
  const [albumDetails, setAlbumDetails] = useState(null);
  const [loadingAlbumDetails, setLoadingAlbumDetails] = useState(false);

  // Modal State
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newAlbumName, setNewAlbumName] = useState('');
  const [newAlbumDesc, setNewAlbumDesc] = useState('');
  const [newAlbumCover, setNewAlbumCover] = useState(null);
  const [isCreatingAlbum, setIsCreatingAlbum] = useState(false);

  // Upload progress state
  const [isUploadingPhotos, setIsUploadingPhotos] = useState(false);
  const [uploadProgressText, setUploadProgressText] = useState('');
  const [uploadProgressPercent, setUploadProgressPercent] = useState(0);

  // Lightbox Modal State
  const [lightboxPhoto, setLightboxPhoto] = useState(null);
  const [lightboxUrl, setLightboxUrl] = useState(null);
  const [lightboxIndex, setLightboxIndex] = useState(0);

  // Edit Album Modal State
  const [showEditModal, setShowEditModal] = useState(false);
  const [editAlbumName, setEditAlbumName] = useState('');
  const [editAlbumDesc, setEditAlbumDesc] = useState('');
  const [editCoverPreview, setEditCoverPreview] = useState(null);
  const [editCoverNewAsset, setEditCoverNewAsset] = useState(null);
  const [isRemovingCover, setIsRemovingCover] = useState(false);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [editError, setEditError] = useState(null);
  const [isSettingCover, setIsSettingCover] = useState(false);

  // Circle Creator Authorization (preserves 4-member circle model without admin roles)
  const isCreator = Boolean(
    user?._id &&
      ((albumDetails?.createdBy?._id || albumDetails?.createdBy)?.toString() === user._id.toString() ||
        (selectedAlbum?.createdBy?._id || selectedAlbum?.createdBy)?.toString() === user._id.toString())
  );

  // State refs for real-time socket events without stale closures
  const selectedAlbumRef = useRef(selectedAlbum);
  const albumDetailsRef = useRef(albumDetails);
  const lightboxPhotoRef = useRef(lightboxPhoto);
  const userRef = useRef(user);

  useEffect(() => {
    selectedAlbumRef.current = selectedAlbum;
  }, [selectedAlbum]);

  useEffect(() => {
    albumDetailsRef.current = albumDetails;
  }, [albumDetails]);

  useEffect(() => {
    lightboxPhotoRef.current = lightboxPhoto;
  }, [lightboxPhoto]);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  // Fetch albums
  const loadAlbums = useCallback(async (isRefresh = false) => {
    if (!isRefresh) setLoading(true);
    try {
      const res = await galleryApi.getAlbums();
      if (res.success && res.data) {
        setAlbums(res.data);
      }
    } catch (err) {
      console.warn('[Gallery] Failed to load albums:', err.message);
      Alert.alert('Error', 'Unable to load albums. Please pull to refresh.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadAlbums();
  }, [loadAlbums]);

  // Open album details
  const handleOpenAlbum = async (album) => {
    setSelectedAlbum(album);
    setLoadingAlbumDetails(true);
    try {
      const res = await galleryApi.getAlbumById(album._id);
      if (res.success && res.data) {
        setAlbumDetails(res.data);
      }
    } catch (err) {
      console.warn('[Gallery] Failed to fetch album details:', err.message);
      Alert.alert('Error', 'Unable to load album photos.');
    } finally {
      setLoadingAlbumDetails(false);
    }
  };

  // Refresh album details
  const refreshAlbumDetails = useCallback(async (targetAlbumId = null) => {
    const effectiveId =
      typeof targetAlbumId === 'string'
        ? targetAlbumId
        : selectedAlbumRef.current?._id;
    if (!effectiveId) return;
    try {
      const res = await galleryApi.getAlbumById(effectiveId);
      if (res.success && res.data) {
        // Only set albumDetails if this is still the active album
        if (selectedAlbumRef.current?._id === effectiveId) {
          setAlbumDetails(res.data);
        }
        // Update local list
        setAlbums((prev) =>
          prev.map((a) => (a._id === effectiveId ? res.data : a))
        );
      }
    } catch (err) {
      console.warn('[Gallery] Failed to refresh album details:', err.message);
    }
  }, []);

  // Subscribe to real-time Gallery synchronization events
  useEffect(() => {
    const unsubscribe = subscribeToGalleryEvents({
      onAlbumCreated: () => {
        // Silently reload albums list so new album card appears
        loadAlbums(true);
      },
      onAlbumUpdated: (payload) => {
        if (!payload?.albumId) return;
        refreshAlbumDetails(payload.albumId);
      },
      onAlbumDeleted: (payload) => {
        if (!payload?.albumId) return;
        // Invalidate download URLs from cache
        mediaService.clearAlbumCache?.(payload.albumId);

        // Remove from local list
        setAlbums((prev) => prev.filter((a) => a._id !== payload.albumId));

        // If currently viewing the deleted album
        if (selectedAlbumRef.current?._id === payload.albumId) {
          setLightboxPhoto(null);
          setLightboxUrl(null);
          setShowEditModal(false);
          setSelectedAlbum(null);
          setAlbumDetails(null);

          const currentUserId = userRef.current?._id;
          if (
            payload.deletedBy &&
            currentUserId &&
            payload.deletedBy.toString() !== currentUserId.toString()
          ) {
            Alert.alert(
              'Album Deleted',
              'This album was deleted by another member of the circle.'
            );
          }
        }
      },
      onPhotosAdded: (payload) => {
        if (!payload?.albumId) return;
        refreshAlbumDetails(payload.albumId);
      },
      onPhotoRemoved: (payload) => {
        if (!payload?.albumId || !payload?.photoId) return;

        // If viewing this album's details
        if (selectedAlbumRef.current?._id === payload.albumId) {
          // Close lightbox if the deleted photo is currently viewed
          if (lightboxPhotoRef.current?._id === payload.photoId) {
            setLightboxPhoto(null);
            setLightboxUrl(null);
            const currentUserId = userRef.current?._id;
            if (
              payload.removedBy &&
              currentUserId &&
              payload.removedBy.toString() !== currentUserId.toString()
            ) {
              Alert.alert(
                'Photo Removed',
                'This photo was deleted by another member of the circle.'
              );
            }
          }

          // Optimistically remove photo from details without waiting for full refetch
          setAlbumDetails((prev) => {
            if (!prev || prev._id !== payload.albumId) return prev;
            return {
              ...prev,
              photos: (prev.photos || []).filter((p) => p._id !== payload.photoId),
            };
          });

          // Also update photo count in albums list
          setAlbums((prev) =>
            prev.map((a) =>
              a._id === payload.albumId
                ? {
                    ...a,
                    photoCount: Math.max(0, (a.photoCount || a.photos?.length || 1) - 1),
                    photos: (a.photos || []).filter((p) => p._id !== payload.photoId),
                  }
                : a
            )
          );
        } else {
          // Not active album, update album count in list
          setAlbums((prev) =>
            prev.map((a) =>
              a._id === payload.albumId
                ? {
                    ...a,
                    photoCount: Math.max(0, (a.photoCount || a.photos?.length || 1) - 1),
                    photos: (a.photos || []).filter((p) => p._id !== payload.photoId),
                  }
                : a
            )
          );
        }
      },
      onReconnect: () => {
        // Reload albums and refresh active album details if opened
        loadAlbums(true);
        if (selectedAlbumRef.current?._id) {
          refreshAlbumDetails(selectedAlbumRef.current._id);
        }
      },
    });

    return () => {
      unsubscribe();
    };
  }, [loadAlbums, refreshAlbumDetails]);

  // Create album
  const handleCreateAlbum = async () => {
    if (!newAlbumName.trim()) {
      Alert.alert('Album Name Required', 'Please provide a name for your album.');
      return;
    }

    setIsCreatingAlbum(true);
    try {
      // If user selected a cover photo during album creation
      if (newAlbumCover) {
        const createRes = await galleryApi.createAlbum({
          name: newAlbumName.trim(),
          description: newAlbumDesc.trim(),
        });

        const createdAlbum = createRes.data;

        // Upload the cover photo to the newly created album
        const uploadedPhoto = await mediaService.uploadAlbumPhotoToB2({
          albumId: createdAlbum._id,
          asset: newAlbumCover,
        });

        // Add photo to album
        const addRes = await galleryApi.addPhotos({
          albumId: createdAlbum._id,
          photos: [uploadedPhoto],
        });

        // Update cover image
        await galleryApi.updateAlbum(createdAlbum._id, {
          coverImage: uploadedPhoto,
        });

        setShowCreateModal(false);
        setNewAlbumName('');
        setNewAlbumDesc('');
        setNewAlbumCover(null);
        await loadAlbums();
        handleOpenAlbum(addRes.data || createdAlbum);
        return;
      }

      const res = await galleryApi.createAlbum({
        name: newAlbumName.trim(),
        description: newAlbumDesc.trim(),
      });

      if (res.success) {
        setShowCreateModal(false);
        setNewAlbumName('');
        setNewAlbumDesc('');
        setNewAlbumCover(null);
        await loadAlbums();
        handleOpenAlbum(res.data);
      }
    } catch (err) {
      console.warn('[Gallery] Failed to create album:', err.message);
      Alert.alert('Error', err.message || 'Failed to create album. Please try again.');
    } finally {
      setIsCreatingAlbum(false);
    }
  };

  // Pick cover photo for new album
  const handlePickCoverImage = async () => {
    const asset = await mediaService.pickImage();
    if (asset) {
      setNewAlbumCover(asset);
    }
  };

  // Delete Album confirmation
  const confirmDeleteAlbum = (album) => {
    Alert.alert(
      'Delete Album',
      `Are you sure you want to delete "${album.name}"? This will permanently remove all photos in this album.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await galleryApi.deleteAlbum(album._id);
              if (selectedAlbum?._id === album._id) {
                setSelectedAlbum(null);
                setAlbumDetails(null);
              }
              await loadAlbums();
            } catch (err) {
              Alert.alert('Error', err.message || 'Failed to delete album.');
            }
          },
        },
      ]
    );
  };

  // Add multiple photos to current album
  const handleAddPhotos = async () => {
    if (!selectedAlbum?._id) return;

    const assets = await mediaService.pickMultipleImages({ maxSelection: 15 });
    if (!assets || assets.length === 0) return;

    setIsUploadingPhotos(true);
    setUploadProgressPercent(0);

    const uploadedPhotos = [];
    const total = assets.length;

    try {
      for (let i = 0; i < assets.length; i++) {
        const asset = assets[i];
        setUploadProgressText(`Uploading ${i + 1} of ${total} photos...`);

        const photoMeta = await mediaService.uploadAlbumPhotoToB2({
          albumId: selectedAlbum._id,
          asset,
          onProgress: (ratio) => {
            const overall = ((i + ratio) / total) * 100;
            setUploadProgressPercent(Math.round(overall));
          },
        });

        uploadedPhotos.push(photoMeta);
      }

      setUploadProgressText('Saving album photos...');
      const addRes = await galleryApi.addPhotos({
        albumId: selectedAlbum._id,
        photos: uploadedPhotos,
      });

      if (addRes.success && addRes.data) {
        setAlbumDetails(addRes.data);
        // Refresh albums overview
        loadAlbums(true);
      }
    } catch (err) {
      console.warn('[Gallery] Multi-photo upload error:', err.message);
      Alert.alert(
        'Upload Incomplete',
        err.message || 'Some photos could not be uploaded. Please try again.'
      );
    } finally {
      setIsUploadingPhotos(false);
      setUploadProgressPercent(0);
      setUploadProgressText('');
    }
  };

  // Remove photo from album
  const confirmDeletePhoto = (photo) => {
    if (!selectedAlbum?._id || !photo?._id) return;

    Alert.alert(
      'Remove Photo',
      'Are you sure you want to remove this photo from the album?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            try {
              if (lightboxPhoto?._id === photo._id) {
                setLightboxPhoto(null);
              }
              await galleryApi.deletePhoto({
                albumId: selectedAlbum._id,
                photoId: photo._id,
              });
              await refreshAlbumDetails();
            } catch (err) {
              Alert.alert('Error', err.message || 'Failed to remove photo.');
            }
          },
        },
      ]
    );
  };

  // Open Edit Album Modal
  const handleOpenEditModal = async () => {
    const curName = albumDetails?.name || selectedAlbum?.name || '';
    const curDesc = albumDetails?.description || selectedAlbum?.description || '';
    setEditAlbumName(curName);
    setEditAlbumDesc(curDesc);
    setEditCoverNewAsset(null);
    setIsRemovingCover(false);
    setEditError(null);

    const coverKey = albumDetails?.coverImage?.objectKey || selectedAlbum?.coverImage?.objectKey;
    if (coverKey && selectedAlbum?._id) {
      try {
        const url = await mediaService.getAlbumPhotoDownloadUrl(selectedAlbum._id, coverKey);
        setEditCoverPreview(url);
      } catch (err) {
        setEditCoverPreview(null);
      }
    } else {
      setEditCoverPreview(null);
    }

    setShowEditModal(true);
  };

  // Pick cover photo for album edit
  const handlePickEditCover = async () => {
    const asset = await mediaService.pickImage();
    if (asset) {
      setEditCoverNewAsset(asset);
      setIsRemovingCover(false);
    }
  };

  // Save album edits
  const handleSaveEditAlbum = async () => {
    if (!editAlbumName.trim()) {
      setEditError('Album name is required (1–100 characters).');
      return;
    }
    if (editAlbumName.trim().length > 100) {
      setEditError('Album name cannot exceed 100 characters.');
      return;
    }
    if (editAlbumDesc.length > 1000) {
      setEditError('Description cannot exceed 1000 characters.');
      return;
    }

    setIsSavingEdit(true);
    setEditError(null);

    try {
      const payload = {
        name: editAlbumName.trim(),
        description: editAlbumDesc.trim(),
      };

      if (isRemovingCover) {
        payload.coverImage = null;
      } else if (editCoverNewAsset) {
        // Upload new cover image to B2 storage
        const uploadedPhoto = await mediaService.uploadAlbumPhotoToB2({
          albumId: selectedAlbum._id,
          asset: editCoverNewAsset,
        });

        // Add photo to album's photos collection so it belongs to the album
        await galleryApi.addPhotos({
          albumId: selectedAlbum._id,
          photos: [uploadedPhoto],
        });

        payload.coverImage = {
          objectKey: uploadedPhoto.objectKey,
          mimeType: uploadedPhoto.mimeType,
        };
      }

      const res = await galleryApi.updateAlbum(selectedAlbum._id, payload);
      if (res.success && res.data) {
        setAlbumDetails(res.data);
        setSelectedAlbum(res.data);
        await loadAlbums(true);
        setShowEditModal(false);
      }
    } catch (err) {
      console.warn('[Gallery] Failed to update album:', err.message);
      setEditError(err.message || 'Failed to update album. Please try again.');
    } finally {
      setIsSavingEdit(false);
    }
  };

  // Set existing photo as album cover (without uploading a duplicate)
  const handleSetPhotoAsCover = async (photo) => {
    if (!selectedAlbum?._id || !photo) return;

    const key = photo.objectKey || photo.key;
    if (!key) return;

    setIsSettingCover(true);
    try {
      const res = await galleryApi.updateAlbum(selectedAlbum._id, {
        coverImage: {
          objectKey: key,
          mimeType: photo.mimeType || 'image/jpeg',
          isExistingPhoto: true,
        },
      });

      if (res.success && res.data) {
        setAlbumDetails(res.data);
        setSelectedAlbum(res.data);
        mediaService.invalidateDownloadUrl(key, selectedAlbum._id);
        await loadAlbums(true);
        Alert.alert('Cover Updated', 'This photo is now the album cover.');
      }
    } catch (err) {
      console.warn('[Gallery] Failed to set cover:', err.message);
      Alert.alert('Error', err.message || 'Failed to update album cover.');
    } finally {
      setIsSettingCover(false);
    }
  };

  // Open Full-screen Lightbox
  const handleOpenLightbox = (photo, url) => {
    setLightboxPhoto(photo);
    setLightboxUrl(url || null);
    if (albumDetails?.photos) {
      const idx = albumDetails.photos.findIndex((p) => p._id === photo._id);
      setLightboxIndex(idx !== -1 ? idx : 0);
    }
  };

  // =========================================================================
  // VIEW: Album Details (Photos Grid)
  // =========================================================================
  if (selectedAlbum) {
    const photos = albumDetails?.photos || [];
    const photoCount = albumDetails?.photoCount ?? photos.length;

    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

        {/* Album Details Header */}
        <View style={styles.detailsHeader}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => {
              setSelectedAlbum(null);
              setAlbumDetails(null);
              loadAlbums(true);
            }}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            accessibilityLabel="Back to albums"
          >
            <ArrowLeft size={22} color={colors.text.primary} />
          </TouchableOpacity>

          <View style={styles.detailsTitleContainer}>
            <Text style={styles.detailsTitle} numberOfLines={1}>
              {albumDetails?.name || selectedAlbum.name}
            </Text>
            <Text style={styles.detailsSubtitle}>
              {photoCount} {photoCount === 1 ? 'photo' : 'photos'} •{' '}
              {formatDate(albumDetails?.lastPhotoAddedAt || selectedAlbum.updatedAt)}
            </Text>
          </View>

          <View style={styles.detailsHeaderActions}>
            <TouchableOpacity
              style={styles.editAlbumHeaderButton}
              onPress={handleOpenEditModal}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              accessibilityLabel="Edit Album"
            >
              <Edit3 size={19} color={colors.primary.DEFAULT} />
            </TouchableOpacity>

            {isCreator && (
              <TouchableOpacity
                style={styles.deleteAlbumButton}
                onPress={() => confirmDeleteAlbum(albumDetails || selectedAlbum)}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                accessibilityLabel="Delete Album"
              >
                <Trash2 size={20} color={colors.secondary.DEFAULT} />
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* Upload Progress Banner */}
        {isUploadingPhotos && (
          <View style={styles.uploadProgressBanner}>
            <View style={styles.uploadProgressRow}>
              <ActivityIndicator size="small" color={colors.primary.DEFAULT} />
              <Text style={styles.uploadProgressText}>{uploadProgressText}</Text>
              <Text style={styles.uploadProgressPercent}>{uploadProgressPercent}%</Text>
            </View>
            <View style={styles.progressBarTrack}>
              <View
                style={[
                  styles.progressBarFill,
                  { width: `${Math.max(5, uploadProgressPercent)}%` },
                ]}
              />
            </View>
          </View>
        )}

        {/* Description Banner (if present) */}
        {albumDetails?.description ? (
          <View style={styles.albumDescriptionBanner}>
            <Text style={styles.albumDescriptionText}>
              {albumDetails.description}
            </Text>
          </View>
        ) : null}

        {/* Action Bar */}
        <View style={styles.albumActionBar}>
          <TouchableOpacity
            style={[styles.addPhotosButton, isUploadingPhotos && { opacity: 0.6 }]}
            onPress={handleAddPhotos}
            disabled={isUploadingPhotos}
          >
            <Plus size={18} color="#FFFFFF" strokeWidth={2.5} />
            <Text style={styles.addPhotosButtonText}>Add Photos</Text>
          </TouchableOpacity>
        </View>

        {/* Photos Grid or Empty State */}
        {loadingAlbumDetails ? (
          <View style={styles.centerLoading}>
            <ActivityIndicator size="large" color={colors.primary.DEFAULT} />
            <Text style={styles.loadingText}>Loading album photos...</Text>
          </View>
        ) : photos.length === 0 ? (
          <ScrollView
            contentContainerStyle={styles.emptyAlbumContainer}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={refreshAlbumDetails}
                colors={[colors.primary.DEFAULT]}
              />
            }
          >
            <View style={styles.emptyIconCircle}>
              <Images size={42} color={colors.primary.DEFAULT} strokeWidth={1.5} />
            </View>
            <Text style={styles.emptyTitle}>No photos yet</Text>
            <Text style={styles.emptySubtitle}>
              Be the first to share photos in this album with your circle.
            </Text>
            <TouchableOpacity
              style={styles.emptyActionButton}
              onPress={handleAddPhotos}
            >
              <Plus size={18} color="#FFFFFF" strokeWidth={2.5} />
              <Text style={styles.emptyActionButtonText}>Add Photos Now</Text>
            </TouchableOpacity>
          </ScrollView>
        ) : (
          <FlatList
            data={photos}
            keyExtractor={(item, index) => item._id || String(index)}
            numColumns={3}
            contentContainerStyle={styles.photoGridContent}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={refreshAlbumDetails}
                colors={[colors.primary.DEFAULT]}
              />
            }
            renderItem={({ item }) => (
              <PhotoGridThumbnail
                albumId={selectedAlbum._id}
                photo={item}
                onPress={handleOpenLightbox}
                onLongPress={confirmDeletePhoto}
              />
            )}
          />
        )}

        {/* Full-Screen Lightbox Modal */}
        <Modal
          visible={Boolean(lightboxPhoto)}
          transparent={false}
          animationType="fade"
          onRequestClose={() => setLightboxPhoto(null)}
        >
          {lightboxPhoto && (
            <LightboxViewer
              albumId={selectedAlbum._id}
              photo={lightboxPhoto}
              initialUrl={lightboxUrl}
              index={lightboxIndex}
              totalCount={photos.length}
              onClose={() => setLightboxPhoto(null)}
              onDelete={confirmDeletePhoto}
              onSetAsCover={handleSetPhotoAsCover}
              isCreator={isCreator}
              isSettingCover={isSettingCover}
              isCurrentCover={Boolean(
                (albumDetails?.coverImage?.objectKey || selectedAlbum?.coverImage?.objectKey) &&
                  (albumDetails?.coverImage?.objectKey || selectedAlbum?.coverImage?.objectKey) ===
                    (lightboxPhoto.objectKey || lightboxPhoto.key)
              )}
              canDelete={Boolean(
                isCreator ||
                  (lightboxPhoto.uploadedBy?._id || lightboxPhoto.uploadedBy)?.toString() ===
                    user?._id?.toString()
              )}
              insets={insets}
            />
          )}
        </Modal>

        {/* Edit Album Modal */}
        <Modal
          visible={showEditModal}
          transparent
          animationType="fade"
          onRequestClose={() => !isSavingEdit && setShowEditModal(false)}
        >
          <View style={styles.modalBackdrop}>
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Edit Album</Text>
                <TouchableOpacity
                  onPress={() => setShowEditModal(false)}
                  disabled={isSavingEdit}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <X size={22} color={colors.text.secondary} />
                </TouchableOpacity>
              </View>

              {editError ? (
                <View style={styles.modalErrorBanner}>
                  <Text style={styles.modalErrorText}>{editError}</Text>
                </View>
              ) : null}

              <View style={styles.modalForm}>
                <View style={styles.inputLabelRow}>
                  <Text style={styles.inputLabel}>Album Name *</Text>
                  <Text style={styles.charCountText}>{editAlbumName.length}/100</Text>
                </View>
                <TextInput
                  style={styles.textInput}
                  placeholder="Album name"
                  placeholderTextColor={colors.text.muted}
                  value={editAlbumName}
                  onChangeText={setEditAlbumName}
                  maxLength={100}
                  editable={!isSavingEdit}
                />

                <View style={styles.inputLabelRow}>
                  <Text style={styles.inputLabel}>Description (optional)</Text>
                  <Text style={styles.charCountText}>{editAlbumDesc.length}/1000</Text>
                </View>
                <TextInput
                  style={[styles.textInput, styles.textArea]}
                  placeholder="Add a few words about this memory..."
                  placeholderTextColor={colors.text.muted}
                  value={editAlbumDesc}
                  onChangeText={setEditAlbumDesc}
                  maxLength={1000}
                  multiline
                  numberOfLines={3}
                  editable={!isSavingEdit}
                />

                <Text style={styles.inputLabel}>Cover Photo</Text>
                <View style={styles.editCoverRow}>
                  <View style={styles.editCoverThumbnailContainer}>
                    {editCoverNewAsset ? (
                      <Image
                        source={{ uri: editCoverNewAsset.uri }}
                        style={styles.editCoverThumbnail}
                      />
                    ) : !isRemovingCover && editCoverPreview ? (
                      <Image
                        source={{ uri: editCoverPreview }}
                        style={styles.editCoverThumbnail}
                      />
                    ) : (
                      <Images size={28} color={colors.primary.DEFAULT} strokeWidth={1.5} />
                    )}
                  </View>

                  <View style={styles.editCoverActionsCol}>
                    <TouchableOpacity
                      style={styles.changeCoverBtn}
                      onPress={handlePickEditCover}
                      disabled={isSavingEdit}
                    >
                      <Camera size={14} color={colors.primary.DEFAULT} />
                      <Text style={styles.changeCoverBtnText}>
                        {editCoverNewAsset || (!isRemovingCover && editCoverPreview)
                          ? 'Change Cover Photo'
                          : 'Choose Cover Photo'}
                      </Text>
                    </TouchableOpacity>

                    {(editCoverNewAsset || (!isRemovingCover && editCoverPreview)) && (
                      <TouchableOpacity
                        style={styles.removeCoverActionBtn}
                        onPress={() => {
                          setIsRemovingCover(true);
                          setEditCoverNewAsset(null);
                        }}
                        disabled={isSavingEdit}
                      >
                        <Trash2 size={13} color={colors.secondary.DEFAULT} />
                        <Text style={styles.removeCoverActionText}>Remove Custom Cover</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>

                <View style={styles.modalActions}>
                  <TouchableOpacity
                    style={styles.modalCancelBtn}
                    onPress={() => setShowEditModal(false)}
                    disabled={isSavingEdit}
                  >
                    <Text style={styles.modalCancelText}>Cancel</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.modalSubmitBtn,
                      (!editAlbumName.trim() || isSavingEdit) && { opacity: 0.6 },
                    ]}
                    onPress={handleSaveEditAlbum}
                    disabled={!editAlbumName.trim() || isSavingEdit}
                  >
                    {isSavingEdit ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={styles.modalSubmitText}>Save Changes</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          </View>
        </Modal>
      </View>
    );
  }

  // =========================================================================
  // VIEW: Albums Overview (2-Column Grid)
  // =========================================================================
  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      {/* Screen Header */}
      <View style={styles.header}>
        <View>
          <Text style={styles.screenTitle}>Gallery</Text>
          <Text style={styles.screenSubtitle}>Our memories together</Text>
        </View>

        <TouchableOpacity
          style={styles.newAlbumButton}
          onPress={() => setShowCreateModal(true)}
          activeOpacity={0.8}
        >
          <Plus size={16} color="#FFFFFF" strokeWidth={2.5} />
          <Text style={styles.newAlbumButtonText}>New Album</Text>
        </TouchableOpacity>
      </View>

      {/* Albums Grid */}
      {loading ? (
        <View style={styles.centerLoading}>
          <ActivityIndicator size="large" color={colors.primary.DEFAULT} />
          <Text style={styles.loadingText}>Loading albums...</Text>
        </View>
      ) : albums.length === 0 ? (
        <ScrollView
          contentContainerStyle={styles.emptyContainer}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => loadAlbums(true)}
              colors={[colors.primary.DEFAULT]}
            />
          }
        >
          <View style={styles.emptyIconCircle}>
            <Images size={46} color={colors.primary.DEFAULT} strokeWidth={1.5} />
          </View>
          <Text style={styles.emptyTitle}>No albums yet</Text>
          <Text style={styles.emptySubtitle}>
            Create your first album to collect and share photos with our circle.
          </Text>
          <TouchableOpacity
            style={styles.emptyActionButton}
            onPress={() => setShowCreateModal(true)}
          >
            <FolderPlus size={18} color="#FFFFFF" strokeWidth={2} />
            <Text style={styles.emptyActionButtonText}>Create First Album</Text>
          </TouchableOpacity>
        </ScrollView>
      ) : (
        <FlatList
          data={albums}
          keyExtractor={(item) => item._id}
          numColumns={2}
          contentContainerStyle={styles.albumsGridContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => loadAlbums(true)}
              colors={[colors.primary.DEFAULT]}
            />
          }
          renderItem={({ item }) => (
            <TouchableOpacity
              activeOpacity={0.85}
              style={styles.albumCard}
              onPress={() => handleOpenAlbum(item)}
              onLongPress={() => confirmDeleteAlbum(item)}
            >
              <AlbumCoverImage
                albumId={item._id}
                coverImage={item.coverImage}
                photos={item.photos}
              />
              <View style={styles.albumCardBody}>
                <Text style={styles.albumCardName} numberOfLines={1}>
                  {item.name}
                </Text>
                <View style={styles.albumCardMetaRow}>
                  <View style={styles.photoCountBadge}>
                    <Text style={styles.photoCountText}>
                      {item.photoCount || (item.photos ? item.photos.length : 0)} photos
                    </Text>
                  </View>
                  <Text style={styles.albumCardDate}>
                    {formatDate(item.lastPhotoAddedAt || item.updatedAt)}
                  </Text>
                </View>
              </View>
            </TouchableOpacity>
          )}
        />
      )}

      {/* Create Album Modal */}
      <Modal
        visible={showCreateModal}
        transparent
        animationType="fade"
        onRequestClose={() => !isCreatingAlbum && setShowCreateModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Create New Album</Text>
              <TouchableOpacity
                onPress={() => setShowCreateModal(false)}
                disabled={isCreatingAlbum}
              >
                <X size={22} color={colors.text.secondary} />
              </TouchableOpacity>
            </View>

            <View style={styles.modalForm}>
              <Text style={styles.inputLabel}>Album Name *</Text>
              <TextInput
                style={styles.textInput}
                placeholder="e.g. Weekend at the Lake"
                placeholderTextColor={colors.text.muted}
                value={newAlbumName}
                onChangeText={setNewAlbumName}
                maxLength={60}
                editable={!isCreatingAlbum}
              />

              <Text style={styles.inputLabel}>Description (optional)</Text>
              <TextInput
                style={[styles.textInput, styles.textArea]}
                placeholder="Add a few words about this memory..."
                placeholderTextColor={colors.text.muted}
                value={newAlbumDesc}
                onChangeText={setNewAlbumDesc}
                maxLength={300}
                multiline
                numberOfLines={3}
                editable={!isCreatingAlbum}
              />

              <Text style={styles.inputLabel}>Cover Photo (optional)</Text>
              {newAlbumCover ? (
                <View style={styles.coverPreviewContainer}>
                  <Image
                    source={{ uri: newAlbumCover.uri }}
                    style={styles.coverPreviewImage}
                  />
                  <TouchableOpacity
                    style={styles.removeCoverBtn}
                    onPress={() => setNewAlbumCover(null)}
                  >
                    <X size={16} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>
              ) : (
                <TouchableOpacity
                  style={styles.pickCoverButton}
                  onPress={handlePickCoverImage}
                  disabled={isCreatingAlbum}
                >
                  <Camera size={18} color={colors.primary.DEFAULT} />
                  <Text style={styles.pickCoverButtonText}>
                    Select Cover Photo
                  </Text>
                </TouchableOpacity>
              )}

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={styles.modalCancelBtn}
                  onPress={() => setShowCreateModal(false)}
                  disabled={isCreatingAlbum}
                >
                  <Text style={styles.modalCancelText}>Cancel</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.modalSubmitBtn,
                    (!newAlbumName.trim() || isCreatingAlbum) && { opacity: 0.6 },
                  ]}
                  onPress={handleCreateAlbum}
                  disabled={!newAlbumName.trim() || isCreatingAlbum}
                >
                  {isCreatingAlbum ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.modalSubmitText}>Create Album</Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background.DEFAULT,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: colors.border.DEFAULT,
  },
  screenTitle: {
    fontSize: 24,
    fontWeight: '700',
    color: colors.text.primary,
  },
  screenSubtitle: {
    fontSize: 13,
    color: colors.text.secondary,
    marginTop: 2,
  },
  newAlbumButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary.DEFAULT,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 20,
    gap: 6,
    elevation: 2,
    shadowColor: colors.primary.DEFAULT,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
  },
  newAlbumButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  centerLoading: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: colors.text.secondary,
  },
  albumsGridContent: {
    padding: 12,
  },
  albumCard: {
    width: ALBUM_CARD_WIDTH,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    margin: 6,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border.DEFAULT,
    elevation: 2,
    shadowColor: '#24213A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
  },
  coverWrapper: {
    width: '100%',
    height: ALBUM_CARD_WIDTH,
    backgroundColor: colors.primary.subtle,
  },
  coverImage: {
    width: '100%',
    height: '100%',
  },
  coverLoading: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.primary.subtle,
  },
  coverPlaceholder: {
    width: '100%',
    height: ALBUM_CARD_WIDTH,
    justifyContent: 'center',
    alignItems: 'center',
  },
  albumCardBody: {
    padding: 12,
  },
  albumCardName: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text.primary,
    marginBottom: 6,
  },
  albumCardMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  photoCountBadge: {
    backgroundColor: colors.accent['green-subtle'],
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  photoCountText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.accent.green,
  },
  albumCardDate: {
    fontSize: 11,
    color: colors.text.muted,
  },
  emptyContainer: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },
  emptyIconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: colors.primary.subtle,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 18,
  },
  emptyTitle: {
    fontSize: 19,
    fontWeight: '700',
    color: colors.text.primary,
    marginBottom: 8,
  },
  emptySubtitle: {
    fontSize: 14,
    color: colors.text.secondary,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 24,
    paddingHorizontal: 16,
  },
  emptyActionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary.DEFAULT,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 24,
    gap: 8,
    elevation: 3,
  },
  emptyActionButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
  },

  // Album Details Styles
  detailsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: colors.border.DEFAULT,
  },
  backButton: {
    padding: 6,
    marginRight: 8,
  },
  detailsTitleContainer: {
    flex: 1,
  },
  detailsTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text.primary,
  },
  detailsSubtitle: {
    fontSize: 12,
    color: colors.text.secondary,
    marginTop: 2,
  },
  detailsHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  editAlbumHeaderButton: {
    padding: 8,
    backgroundColor: colors.primary.subtle,
    borderRadius: 10,
  },
  deleteAlbumButton: {
    padding: 8,
    backgroundColor: '#FDEFF0',
    borderRadius: 10,
  },
  albumDescriptionBanner: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.DEFAULT,
  },
  albumDescriptionText: {
    fontSize: 13,
    color: colors.text.secondary,
    lineHeight: 18,
  },
  albumActionBar: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: colors.border.DEFAULT,
  },
  addPhotosButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary.DEFAULT,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 20,
    gap: 6,
  },
  addPhotosButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  uploadProgressBanner: {
    backgroundColor: colors.primary.subtle,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.DEFAULT,
  },
  uploadProgressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  uploadProgressText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: colors.primary.DEFAULT,
  },
  uploadProgressPercent: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primary.DEFAULT,
  },
  progressBarTrack: {
    height: 4,
    backgroundColor: '#DCD6F7',
    borderRadius: 2,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: colors.primary.DEFAULT,
    borderRadius: 2,
  },
  photoGridContent: {
    padding: 6,
  },
  photoGridItem: {
    width: PHOTO_GRID_SIZE,
    height: PHOTO_GRID_SIZE,
    margin: 3,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.border.DEFAULT,
  },
  photoThumbnail: {
    width: '100%',
    height: '100%',
  },
  photoLoadingPlaceholder: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.primary.subtle,
  },
  emptyAlbumContainer: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },

  // Modal Styles
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(36, 33, 58, 0.55)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 20,
    elevation: 8,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text.primary,
  },
  modalForm: {},
  inputLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.text.secondary,
    marginBottom: 6,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  textInput: {
    backgroundColor: colors.background.DEFAULT,
    borderWidth: 1,
    borderColor: colors.border.DEFAULT,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    color: colors.text.primary,
    marginBottom: 14,
  },
  textArea: {
    height: 70,
    textAlignVertical: 'top',
  },
  pickCoverButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary.subtle,
    borderWidth: 1,
    borderColor: '#D4CFF4',
    borderStyle: 'dashed',
    borderRadius: 12,
    paddingVertical: 14,
    gap: 8,
    marginBottom: 18,
  },
  pickCoverButtonText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.primary.DEFAULT,
  },
  coverPreviewContainer: {
    position: 'relative',
    width: 80,
    height: 80,
    borderRadius: 12,
    overflow: 'hidden',
    marginBottom: 18,
  },
  coverPreviewImage: {
    width: '100%',
    height: '100%',
  },
  removeCoverBtn: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 6,
  },
  modalCancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 12,
  },
  modalCancelText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text.secondary,
  },
  modalSubmitBtn: {
    backgroundColor: colors.primary.DEFAULT,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 12,
  },
  modalSubmitText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#FFFFFF',
  },

  // Lightbox Styles
  lightboxContainer: {
    flex: 1,
    backgroundColor: '#000000',
    justifyContent: 'space-between',
  },
  lightboxHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  lightboxCloseBtn: {
    padding: 8,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
  },
  lightboxCounter: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
  },
  lightboxDeleteBtn: {
    padding: 8,
    borderRadius: 20,
    backgroundColor: 'rgba(244, 123, 131, 0.25)',
  },
  lightboxImageContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  lightboxImage: {
    width: SCREEN_WIDTH,
    height: SCREEN_HEIGHT * 0.75,
  },
  lightboxLoadingContainer: {
    justifyContent: 'center',
    alignItems: 'center',
    gap: 12,
  },
  lightboxLoadingText: {
    color: 'rgba(255, 255, 255, 0.7)',
    fontSize: 13,
  },
  lightboxErrorContainer: {
    justifyContent: 'center',
    alignItems: 'center',
    gap: 12,
    padding: 24,
  },
  lightboxErrorText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
  },
  lightboxRetryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary.DEFAULT,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    gap: 6,
    marginTop: 8,
  },
  lightboxRetryText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  lightboxFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
  },
  lightboxFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    marginRight: 12,
  },
  lightboxUserCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.primary.DEFAULT,
    justifyContent: 'center',
    alignItems: 'center',
  },
  lightboxUploader: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  lightboxDate: {
    color: 'rgba(255, 255, 255, 0.6)',
    fontSize: 11,
    marginTop: 2,
  },
  setCoverButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary.DEFAULT,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 18,
    gap: 6,
  },
  setCoverButtonActive: {
    backgroundColor: 'rgba(85, 191, 165, 0.25)',
    borderWidth: 1,
    borderColor: '#55BFA5',
  },
  setCoverContentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  setCoverText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
  setCoverTextActive: {
    color: '#55BFA5',
    fontSize: 12,
    fontWeight: '600',
  },

  // Edit Modal Specific Styles
  inputLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  charCountText: {
    fontSize: 11,
    color: colors.text.muted,
  },
  editCoverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 16,
  },
  editCoverThumbnailContainer: {
    width: 68,
    height: 68,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: colors.primary.subtle,
    borderWidth: 1,
    borderColor: colors.border.DEFAULT,
    justifyContent: 'center',
    alignItems: 'center',
  },
  editCoverThumbnail: {
    width: '100%',
    height: '100%',
  },
  editCoverActionsCol: {
    flex: 1,
    gap: 8,
  },
  changeCoverBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary.subtle,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    gap: 6,
    alignSelf: 'flex-start',
  },
  changeCoverBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.primary.DEFAULT,
  },
  removeCoverActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    gap: 6,
    alignSelf: 'flex-start',
  },
  removeCoverActionText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.secondary.DEFAULT,
  },
  modalErrorBanner: {
    backgroundColor: '#FDEFF0',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    marginBottom: 12,
  },
  modalErrorText: {
    fontSize: 12,
    color: colors.secondary.DEFAULT,
    fontWeight: '500',
  },
});
