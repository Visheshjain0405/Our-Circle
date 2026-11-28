const galleryService = require('../services/gallery.service');
const asyncHandler = require('../utils/asyncHandler');

const getAlbums = asyncHandler(async (req, res) => {
  const albums = await galleryService.getAlbums(req.user._id);

  res.status(200).json({
    success: true,
    data: albums,
  });
});

const createAlbum = asyncHandler(async (req, res) => {
  const { name, description, coverImage } = req.body;
  const album = await galleryService.createAlbum({
    userId: req.user._id,
    name,
    description,
    coverImage,
  });

  res.status(201).json({
    success: true,
    message: 'Album created successfully',
    data: album,
  });
});

const getAlbumById = asyncHandler(async (req, res) => {
  const { albumId } = req.params;
  const album = await galleryService.getAlbumById({
    albumId,
    userId: req.user._id,
  });

  res.status(200).json({
    success: true,
    data: album,
  });
});

const updateAlbum = asyncHandler(async (req, res) => {
  const { albumId } = req.params;
  const { name, description, coverImage } = req.body;
  const album = await galleryService.updateAlbum({
    albumId,
    userId: req.user._id,
    name,
    description,
    coverImage,
  });

  res.status(200).json({
    success: true,
    message: 'Album updated successfully',
    data: album,
  });
});

const deleteAlbum = asyncHandler(async (req, res) => {
  const { albumId } = req.params;
  const result = await galleryService.deleteAlbum({
    albumId,
    userId: req.user._id,
  });

  res.status(200).json({
    success: true,
    message: result.message,
    data: result,
  });
});

const addPhotos = asyncHandler(async (req, res) => {
  const { albumId } = req.params;
  const { photos } = req.body;
  const album = await galleryService.addPhotosToAlbum({
    albumId,
    userId: req.user._id,
    photos,
  });

  res.status(201).json({
    success: true,
    message: 'Photos added successfully',
    data: album,
  });
});

const removePhoto = asyncHandler(async (req, res) => {
  const { albumId, photoId } = req.params;
  const result = await galleryService.removePhotoFromAlbum({
    albumId,
    photoId,
    userId: req.user._id,
  });

  res.status(200).json({
    success: true,
    message: result.message,
    data: result,
  });
});

const presignUpload = asyncHandler(async (req, res) => {
  const { albumId, filename, mimeType, size, mediaType } = req.body;
  const result = await galleryService.getPresignedAlbumUploadUrl({
    albumId,
    userId: req.user._id,
    filename,
    mimeType,
    size,
    mediaType,
  });

  res.status(200).json({
    success: true,
    data: result,
  });
});

const getDownloadUrl = asyncHandler(async (req, res) => {
  const { albumId, objectKey } = req.body;
  const result = await galleryService.getPhotoDownloadUrl({
    albumId,
    userId: req.user._id,
    objectKey,
  });

  res.status(200).json({
    success: true,
    data: result,
  });
});

module.exports = {
  getAlbums,
  createAlbum,
  getAlbumById,
  updateAlbum,
  deleteAlbum,
  addPhotos,
  removePhoto,
  presignUpload,
  getDownloadUrl,
};
