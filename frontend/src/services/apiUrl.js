import Constants from 'expo-constants';

const DEFAULT_API_URL = 'https://our-circle.onrender.com';

/**
 * Returns the resolved backend API base URL.
 * Checks environment variable, expoConfig extra, or falls back to production Render URL.
 */
export const getApiBaseUrl = () => {
  if (process.env.EXPO_PUBLIC_API_URL) {
    return process.env.EXPO_PUBLIC_API_URL.replace(/\/+$/, '');
  }
  if (Constants.expoConfig?.extra?.apiUrl) {
    return Constants.expoConfig.extra.apiUrl.replace(/\/+$/, '');
  }
  return DEFAULT_API_URL;
};
