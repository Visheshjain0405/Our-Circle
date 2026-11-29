import { api } from './api';

export const galleryService = {
  async getAlbums() {
    const res = await api.get('/api/v1/gallery/albums');
    return res.data || [];
  },

  async createAlbum({ name, description = '', coverImage = null }) {
    const res = await api.post('/api/v1/gallery/albums', {
      name,
      description,
      coverImage,
    });
    return res.data;
  },

  async getAlbumById(albumId) {
    const res = await api.get(`/api/v1/gallery/albums/${albumId}`);
    return res.data;
  },

  async updateAlbum(albumId, data) {
    const res = await api.patch(`/api/v1/gallery/albums/${albumId}`, data);
    return res.data;
  },

  async deleteAlbum(albumId) {
    const res = await api.delete(`/api/v1/gallery/albums/${albumId}`);
    return res;
  },

  async presignUpload({ albumId, filename, mimeType, size }) {
    const res = await api.post('/api/v1/gallery/uploads/presign', {
      albumId,
      filename,
      mimeType,
      size,
    });
    return res.data;
  },

  async addPhotos(albumId, photos) {
    const res = await api.post(`/api/v1/gallery/albums/${albumId}/photos`, {
      photos,
    });
    return res.data;
  },

  async deletePhoto(albumId, photoId) {
    const res = await api.delete(`/api/v1/gallery/albums/${albumId}/photos/${photoId}`);
    return res.data;
  },

  async getDownloadUrl({ albumId, objectKey }) {
    const res = await api.post('/api/v1/gallery/photos/download-url', {
      albumId,
      objectKey,
    });
    return res.data;
  },
};
