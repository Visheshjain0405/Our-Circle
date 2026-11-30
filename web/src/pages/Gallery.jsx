import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Plus,
  Image as ImageIcon,
  Loader2,
  Trash2,
  X,
  UploadCloud,
  ChevronLeft,
  Calendar,
  AlertCircle,
  CheckCircle,
  ZoomIn,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { galleryService } from '../services/gallery';
import { mediaService } from '../services/media';
import { Header } from '../components/layout/Header';
import { Button } from '../components/common/Button';
import { Input } from '../components/common/Input';
import { EmptyState } from '../components/common/EmptyState';

export function Gallery() {
  const { user } = useAuth();
  const { socketService } = useSocket();

  const [albums, setAlbums] = useState([]);
  const [coverUrls, setCoverUrls] = useState({});
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  // Selected Album View (Detail)
  const [selectedAlbum, setSelectedAlbum] = useState(null);
  const [albumPhotos, setAlbumPhotos] = useState([]);
  const [photoUrls, setPhotoUrls] = useState({});
  const [isLoadingAlbum, setIsLoadingAlbum] = useState(false);

  // Modals state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newAlbumName, setNewAlbumName] = useState('');
  const [newAlbumDesc, setNewAlbumDesc] = useState('');
  const [isCreatingAlbum, setIsCreatingAlbum] = useState(false);
  const [createError, setCreateError] = useState('');

  // Photo Upload State
  const [uploadFiles, setUploadFiles] = useState([]);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [isUploadingPhotos, setIsUploadingPhotos] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const multiFileInputRef = useRef(null);

  // Lightbox / Fullscreen Viewer
  const [lightboxPhoto, setLightboxPhoto] = useState(null);
  const [isZoomed, setIsZoomed] = useState(false);

  // Load all albums
  const fetchAlbums = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const list = await galleryService.getAlbums();
      setAlbums(list);

      // Pre-resolve cover image presigned URLs
      const urls = {};
      await Promise.all(
        list.map(async (alb) => {
          if (alb.coverImage?.objectKey) {
            const url = await mediaService.getGalleryDownloadUrl(
              alb._id,
              alb.coverImage.objectKey
            );
            if (url) urls[alb._id] = url;
          }
        })
      );
      setCoverUrls(urls);
    } catch (err) {
      console.warn('[Gallery] Failed to load albums:', err.message);
      setError(err.message || 'Unable to load albums.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAlbums();
  }, [fetchAlbums]);

  // Load photos for selected album
  const loadAlbumDetails = useCallback(async (albumId) => {
    setIsLoadingAlbum(true);
    try {
      const album = await galleryService.getAlbumById(albumId);
      setSelectedAlbum(album);
      const photos = Array.isArray(album.photos) ? album.photos : [];
      setAlbumPhotos(photos);

      // Resolve presigned URLs for photos in parallel
      const urls = {};
      await Promise.all(
        photos.map(async (p) => {
          if (p.objectKey) {
            const url = await mediaService.getGalleryDownloadUrl(albumId, p.objectKey);
            if (url) urls[p._id || p.objectKey] = url;
          }
        })
      );
      setPhotoUrls(urls);
    } catch (err) {
      console.warn('[Gallery] Failed to load album details:', err.message);
    } finally {
      setIsLoadingAlbum(false);
    }
  }, []);

  // Real-time Gallery Socket Synchronization
  useEffect(() => {
    const onAlbumCreated = () => {
      fetchAlbums();
    };

    const onAlbumUpdated = ({ albumId }) => {
      fetchAlbums();
      if (selectedAlbum?._id === albumId) {
        loadAlbumDetails(albumId);
      }
    };

    const onAlbumDeleted = ({ albumId }) => {
      setAlbums((prev) => prev.filter((a) => a._id !== albumId));
      if (selectedAlbum?._id === albumId) {
        setSelectedAlbum(null);
      }
    };

    const onPhotosAdded = ({ albumId }) => {
      fetchAlbums();
      if (selectedAlbum?._id === albumId) {
        loadAlbumDetails(albumId);
      }
    };

    const onPhotoRemoved = ({ albumId, photoId }) => {
      fetchAlbums();
      if (selectedAlbum?._id === albumId) {
        setAlbumPhotos((prev) => prev.filter((p) => p._id !== photoId));
      }
    };

    const unsubCreate = socketService.on('album_created', onAlbumCreated);
    const unsubUpdate = socketService.on('album_updated', onAlbumUpdated);
    const unsubDelete = socketService.on('album_deleted', onAlbumDeleted);
    const unsubPhotosAdded = socketService.on('photos_added', onPhotosAdded);
    const unsubPhotoRemoved = socketService.on('photo_removed', onPhotoRemoved);

    return () => {
      unsubCreate();
      unsubUpdate();
      unsubDelete();
      unsubPhotosAdded();
      unsubPhotoRemoved();
    };
  }, [socketService, fetchAlbums, selectedAlbum?._id, loadAlbumDetails]);

  // Create Album
  const handleCreateAlbum = async (e) => {
    e.preventDefault();
    if (!newAlbumName.trim()) return;

    setIsCreatingAlbum(true);
    setCreateError('');
    try {
      const created = await galleryService.createAlbum({
        name: newAlbumName.trim(),
        description: newAlbumDesc.trim(),
      });

      setAlbums((prev) => [created, ...prev]);
      setShowCreateModal(false);
      setNewAlbumName('');
      setNewAlbumDesc('');
      loadAlbumDetails(created._id);
    } catch (err) {
      setCreateError(err.message || 'Failed to create album.');
    } finally {
      setIsCreatingAlbum(false);
    }
  };

  // Delete Album
  const handleDeleteAlbum = async (albumId) => {
    if (!window.confirm('Are you sure you want to delete this entire album and its photos?')) {
      return;
    }

    try {
      await galleryService.deleteAlbum(albumId);
      setAlbums((prev) => prev.filter((a) => a._id !== albumId));
      setSelectedAlbum(null);
    } catch (err) {
      alert(err.message || 'Only the album creator can delete this album.');
    }
  };

  // Multiple Photos Upload directly to private B2
  const handleMultiFileSelect = (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    setUploadError('');
    try {
      for (const f of files) {
        mediaService.validateImage(f);
      }
      setUploadFiles(files);
      handleUploadPhotos(files);
    } catch (err) {
      setUploadError(err.message);
    } finally {
      if (multiFileInputRef.current) multiFileInputRef.current.value = '';
    }
  };

  const handleUploadPhotos = async (files) => {
    if (!selectedAlbum?._id || files.length === 0) return;

    setIsUploadingPhotos(true);
    setUploadProgress(0);

    const uploadedPayloads = [];
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const uploadedMeta = await mediaService.uploadGalleryPhoto({
          albumId: selectedAlbum._id,
          file,
          onProgress: (p) => {
            const overall = Math.round(((i + p / 100) / files.length) * 100);
            setUploadProgress(overall);
          },
        });
        uploadedPayloads.push(uploadedMeta);
      }

      // Commit photos to MongoDB album
      await galleryService.addPhotos(selectedAlbum._id, uploadedPayloads);
      setUploadFiles([]);
      setUploadProgress(100);
      await loadAlbumDetails(selectedAlbum._id);
    } catch (err) {
      setUploadError(err.message || 'Failed to upload photos to storage.');
    } finally {
      setIsUploadingPhotos(false);
    }
  };

  // Delete single photo
  const handleDeletePhoto = async (photoId) => {
    if (!window.confirm('Remove this photo from the album?')) return;
    try {
      await galleryService.deletePhoto(selectedAlbum._id, photoId);
      setAlbumPhotos((prev) => prev.filter((p) => p._id !== photoId));
      if (lightboxPhoto?._id === photoId) {
        setLightboxPhoto(null);
      }
    } catch (err) {
      alert(err.message || 'Failed to delete photo.');
    }
  };

  return (
    <div className="flex-1 flex flex-col">
      <Header
        title={selectedAlbum ? selectedAlbum.name : 'Shared Gallery'}
        showBack={!!selectedAlbum}
        onBack={() => setSelectedAlbum(null)}
        backTo={() => setSelectedAlbum(null)}
        rightAction={
          !selectedAlbum ? (
            <Button
              size="sm"
              variant="primary"
              onClick={() => setShowCreateModal(true)}
              icon={Plus}
            >
              New Album
            </Button>
          ) : (
            <div className="flex items-center gap-2">
              <input
                type="file"
                ref={multiFileInputRef}
                onChange={handleMultiFileSelect}
                multiple
                accept="image/jpeg,image/png,image/webp,image/heic"
                className="hidden"
              />
              <Button
                size="sm"
                variant="primary"
                onClick={() => multiFileInputRef.current?.click()}
                disabled={isUploadingPhotos}
                icon={UploadCloud}
              >
                Add Photos
              </Button>
            </div>
          )
        }
      />

      <div className="flex-1 px-4 py-4">
        {/* Upload Progress Banner */}
        {isUploadingPhotos && (
          <div className="mb-4 p-4 rounded-2xl bg-white border border-circle-primary/30 shadow-soft">
            <div className="flex items-center justify-between text-xs font-bold text-circle-primary mb-2">
              <span className="flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                Uploading {uploadFiles.length} {uploadFiles.length === 1 ? 'photo' : 'photos'} to private storage...
              </span>
              <span>{uploadProgress}%</span>
            </div>
            <div className="w-full bg-circle-primary-light h-2 rounded-full overflow-hidden">
              <div
                className="bg-circle-primary h-full transition-all duration-200"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          </div>
        )}

        {uploadError && (
          <div className="mb-4 p-3 rounded-2xl bg-red-50 border border-red-200 flex items-center justify-between text-xs text-red-600 font-medium">
            <span>{uploadError}</span>
            <button onClick={() => setUploadError('')} className="p-1">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* VIEW 1: ALBUM DETAIL (PHOTOS GRID) */}
        {selectedAlbum ? (
          <div>
            {/* Album meta header */}
            <div className="bg-white rounded-3xl p-5 mb-4 shadow-soft border border-circle-border-subtle/70">
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="text-base font-bold text-circle-text-primary">
                    {selectedAlbum.name}
                  </h2>
                  {selectedAlbum.description && (
                    <p className="text-xs text-circle-text-secondary mt-1">
                      {selectedAlbum.description}
                    </p>
                  )}
                  <p className="text-[11px] text-circle-text-secondary mt-2 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5" />
                    <span>{albumPhotos.length} photos</span>
                    <span>•</span>
                    <span>Created by {selectedAlbum.createdBy?.name || 'Friend'}</span>
                  </p>
                </div>

                {selectedAlbum.createdBy?._id === user?._id && (
                  <button
                    onClick={() => handleDeleteAlbum(selectedAlbum._id)}
                    className="p-2 text-circle-text-secondary hover:text-red-500 rounded-xl hover:bg-red-50 transition-colors"
                    title="Delete entire album"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            {/* Photos Grid */}
            {isLoadingAlbum ? (
              <div className="grid grid-cols-3 gap-2">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="aspect-square rounded-2xl bg-circle-border-subtle animate-pulse" />
                ))}
              </div>
            ) : albumPhotos.length === 0 ? (
              <EmptyState
                icon={ImageIcon}
                title="No photos in this album"
                description="Tap 'Add Photos' to upload memories from your camera roll."
                action={
                  <Button
                    variant="primary"
                    size="md"
                    onClick={() => multiFileInputRef.current?.click()}
                    icon={UploadCloud}
                  >
                    Add Photos
                  </Button>
                }
              />
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {albumPhotos.map((photo) => {
                  const url = photoUrls[photo._id || photo.objectKey];
                  return (
                    <div
                      key={photo._id || photo.objectKey}
                      onClick={() => setLightboxPhoto(photo)}
                      className="aspect-square rounded-2xl overflow-hidden bg-white border border-circle-border-subtle/70 relative cursor-pointer group active:scale-95 transition-all shadow-xs"
                    >
                      {url ? (
                        <img
                          src={url}
                          alt={photo.filename || 'Memory'}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center bg-circle-primary-light text-circle-primary">
                          <Loader2 className="w-4 h-4 animate-spin" />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          /* VIEW 2: ALBUMS GRID */
          <div>
            {isLoading ? (
              <div className="grid grid-cols-2 gap-3">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="h-44 rounded-3xl bg-circle-border-subtle animate-pulse" />
                ))}
              </div>
            ) : error ? (
              <div className="p-4 rounded-2xl bg-red-50 border border-red-100 text-xs text-red-600 text-center my-8">
                <AlertCircle className="w-6 h-6 mx-auto mb-1.5 text-red-500" />
                <p className="font-semibold">{error}</p>
                <button onClick={fetchAlbums} className="mt-2 text-circle-primary font-bold underline">
                  Try Again
                </button>
              </div>
            ) : albums.length === 0 ? (
              <EmptyState
                icon={ImageIcon}
                title="No albums yet"
                description="Create an album to organize trips, hangouts and favorite memories."
                action={
                  <Button
                    variant="primary"
                    size="md"
                    onClick={() => setShowCreateModal(true)}
                    icon={Plus}
                  >
                    Create First Album
                  </Button>
                }
              />
            ) : (
              <div className="grid grid-cols-2 gap-3.5">
                {albums.map((album) => {
                  const cover = coverUrls[album._id];
                  const count = album.photosCount || album.photos?.length || 0;
                  return (
                    <div
                      key={album._id}
                      onClick={() => loadAlbumDetails(album._id)}
                      className="bg-white rounded-3xl overflow-hidden border border-circle-border-subtle/70 shadow-soft hover:border-circle-primary/30 active:scale-[0.98] transition-all cursor-pointer group flex flex-col"
                    >
                      {/* Album Cover */}
                      <div className="h-32 bg-circle-background relative overflow-hidden flex items-center justify-center">
                        {cover ? (
                          <img
                            src={cover}
                            alt={album.name}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                        ) : (
                          <div className="flex flex-col items-center justify-center text-circle-text-secondary/60">
                            <ImageIcon className="w-8 h-8 text-circle-primary/40 mb-1" />
                            <span className="text-[10px]">No cover</span>
                          </div>
                        )}
                        <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded-full bg-black/60 text-white text-[10px] font-bold backdrop-blur-xs">
                          {count} {count === 1 ? 'photo' : 'photos'}
                        </span>
                      </div>

                      {/* Album Info */}
                      <div className="p-3">
                        <h3 className="text-xs font-bold text-circle-text-primary truncate">
                          {album.name}
                        </h3>
                        <p className="text-[10px] text-circle-text-secondary truncate mt-0.5">
                          {album.description || `Created by ${album.createdBy?.name || 'Friend'}`}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* CREATE ALBUM MODAL */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 w-full max-w-sm shadow-xl border border-circle-border-subtle">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-circle-text-primary">Create New Album</h3>
              <button
                onClick={() => setShowCreateModal(false)}
                className="p-1 text-circle-text-secondary hover:text-circle-text-primary rounded-full"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {createError && (
              <p className="text-xs text-red-600 bg-red-50 p-2.5 rounded-xl mb-3 border border-red-200">
                {createError}
              </p>
            )}

            <form onSubmit={handleCreateAlbum} className="space-y-4">
              <Input
                label="Album Name"
                placeholder="e.g. Summer Road Trip"
                value={newAlbumName}
                onChange={(e) => setNewAlbumName(e.target.value)}
                required
              />

              <div>
                <label className="block text-xs font-semibold text-circle-text-secondary mb-1.5">
                  Description (optional)
                </label>
                <textarea
                  rows={2}
                  placeholder="Memories from our weekend..."
                  value={newAlbumDesc}
                  onChange={(e) => setNewAlbumDesc(e.target.value)}
                  className="w-full p-3 rounded-2xl border border-circle-border-subtle text-sm text-circle-text-primary focus:border-circle-primary outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="md"
                  onClick={() => setShowCreateModal(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  isLoading={isCreatingAlbum}
                >
                  Create Album
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* FULLSCREEN LIGHTBOX / IMAGE VIEWER WITH ZOOM */}
      {lightboxPhoto && (
        <div
          className="fixed inset-0 z-50 bg-black/95 flex flex-col justify-between p-4 select-none"
          onClick={() => {
            setLightboxPhoto(null);
            setIsZoomed(false);
          }}
        >
          {/* Top Bar */}
          <div className="flex items-center justify-between pt-[env(safe-area-inset-top,0px)] text-white">
            <span className="text-xs text-white/70">
              {lightboxPhoto.uploadedBy?.name ? `Uploaded by ${lightboxPhoto.uploadedBy.name}` : ''}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsZoomed(!isZoomed);
                }}
                className="p-2 text-white/80 hover:text-white rounded-full bg-white/10"
                title="Toggle zoom"
              >
                <ZoomIn className="w-5 h-5" />
              </button>

              {(lightboxPhoto.uploadedBy?._id === user?._id ||
                selectedAlbum?.createdBy?._id === user?._id) && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDeletePhoto(lightboxPhoto._id);
                  }}
                  className="p-2 text-red-300 hover:text-red-400 rounded-full bg-red-500/20"
                  title="Delete photo"
                >
                  <Trash2 className="w-5 h-5" />
                </button>
              )}

              <button
                type="button"
                onClick={() => setLightboxPhoto(null)}
                className="p-2 text-white/80 hover:text-white rounded-full bg-white/10"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Photo Container */}
          <div className="flex-1 flex items-center justify-center p-2 overflow-auto">
            <img
              src={photoUrls[lightboxPhoto._id || lightboxPhoto.objectKey]}
              alt={lightboxPhoto.filename || 'Fullscreen Photo'}
              onClick={(e) => {
                e.stopPropagation();
                setIsZoomed(!isZoomed);
              }}
              className={`rounded-2xl shadow-2xl transition-all duration-200 cursor-zoom-in ${
                isZoomed
                  ? 'max-h-none max-w-none scale-150 cursor-zoom-out'
                  : 'max-h-[80vh] max-w-full object-contain'
              }`}
            />
          </div>

          {/* Bottom Caption / Dismiss note */}
          <div className="text-center text-xs text-white/60 pb-[env(safe-area-inset-bottom,0px)]">
            Tap photo to zoom • Tap background to close
          </div>
        </div>
      )}
    </div>
  );
}
