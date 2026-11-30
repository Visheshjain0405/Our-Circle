import axios from 'axios';
import { tokenStorage } from './tokenStorage';

const DEFAULT_API_URL = 'https://our-circle.onrender.com';

export const getApiBaseUrl = () => {
  const url = import.meta.env.VITE_API_BASE_URL || DEFAULT_API_URL;
  return url.replace(/\/+$/, '');
};

let onUnauthorizedCallback = null;
let isRefreshing = false;
let failedQueue = [];

export const getAccessToken = () => tokenStorage.getAccessToken();

export const setAccessToken = (token) => {
  tokenStorage.setTokens(token, tokenStorage.getRefreshToken());
};

export const clearAccessToken = () => {
  tokenStorage.clearAuthStorage();
};

export const setOnUnauthorized = (callback) => {
  onUnauthorizedCallback = callback;
};

const processQueue = (error, token = null) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  });
  failedQueue = [];
};

export const api = axios.create({
  baseURL: getApiBaseUrl(),
  withCredentials: true, // Sends and receives secure HttpOnly cookies where supported
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 15000,
});

// Request interceptor: attach Bearer token
api.interceptors.request.use(
  (config) => {
    const token = tokenStorage.getAccessToken();
    if (token && !config.headers.Authorization) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor: auto-refresh on 401 with queuing
api.interceptors.response.use(
  (response) => response.data,
  async (error) => {
    const originalRequest = error.config;

    // Do not attempt refresh on auth login, signup or refresh itself
    if (
      error.response?.status === 401 &&
      !originalRequest._retry &&
      !originalRequest.url?.includes('/auth/login') &&
      !originalRequest.url?.includes('/auth/signup') &&
      !originalRequest.url?.includes('/auth/refresh')
    ) {
      const refreshToken = tokenStorage.getRefreshToken();
      if (!refreshToken) {
        tokenStorage.clearAuthStorage();
        if (typeof onUnauthorizedCallback === 'function') {
          onUnauthorizedCallback();
        }
        return Promise.reject(error);
      }

      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        })
          .then((token) => {
            originalRequest.headers.Authorization = `Bearer ${token}`;
            return api(originalRequest);
          })
          .catch((err) => Promise.reject(err));
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const refreshResponse = await axios.post(
          `${getApiBaseUrl()}/api/v1/auth/refresh`,
          { refreshToken },
          { withCredentials: true }
        );

        const tokens = refreshResponse.data?.data?.tokens;
        const newAccessToken = tokens?.accessToken;
        const newRefreshToken = tokens?.refreshToken || refreshToken;

        if (!newAccessToken) {
          throw new Error('No access token returned from refresh');
        }

        tokenStorage.setTokens(newAccessToken, newRefreshToken);
        processQueue(null, newAccessToken);

        originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
        return api(originalRequest);
      } catch (refreshErr) {
        processQueue(refreshErr, null);
        tokenStorage.clearAuthStorage();
        if (typeof onUnauthorizedCallback === 'function') {
          onUnauthorizedCallback();
        }
        return Promise.reject(new Error('Your session has expired. Please log in again.'));
      } finally {
        isRefreshing = false;
      }
    }

    const message =
      error.response?.data?.message ||
      error.response?.data?.details?.[0]?.message ||
      error.message ||
      'An unexpected error occurred. Please try again.';

    const customError = new Error(message);
    customError.status = error.response?.status;
    customError.data = error.response?.data;
    return Promise.reject(customError);
  }
);
