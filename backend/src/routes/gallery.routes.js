const express = require('express');
const galleryController = require('../controllers/gallery.controller');
const { authenticate } = require('../middleware/auth.middleware');
const validate = require('../middleware/validate.middleware');
const {
  createAlbumSchema,
  updateAlbumSchema,
  albumIdParamSchema,
  addPhotosSchema,
  deletePhotoSchema,
  presignGalleryUploadSchema,
  galleryDownloadUrlSchema,
} = require('../validators/gallery.validator');

const router = express.Router();

// All gallery routes strictly require authentication
router.use(authenticate);

// 1. Album Collection & Item Routes
router.get('/albums', galleryController.getAlbums);
router.post('/albums', validate(createAlbumSchema), galleryController.createAlbum);
router.get('/albums/:albumId', validate(albumIdParamSchema), galleryController.getAlbumById);
router.patch('/albums/:albumId', validate(updateAlbumSchema), galleryController.updateAlbum);
router.delete('/albums/:albumId', validate(albumIdParamSchema), galleryController.deleteAlbum);

// 2. Photos within Album
router.post('/albums/:albumId/photos', validate(addPhotosSchema), galleryController.addPhotos);
router.delete('/albums/:albumId/photos/:photoId', validate(deletePhotoSchema), galleryController.removePhoto);

// 3. Backblaze B2 Media Storage Operations
router.post('/uploads/presign', validate(presignGalleryUploadSchema), galleryController.presignUpload);
router.post('/photos/download-url', validate(galleryDownloadUrlSchema), galleryController.getDownloadUrl);

module.exports = router;
