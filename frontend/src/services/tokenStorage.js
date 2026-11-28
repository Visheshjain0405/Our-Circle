import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const ACCESS_TOKEN_KEY = 'our_circle_access_token';
const REFRESH_TOKEN_KEY = 'our_circle_refresh_token';
const USER_DATA_KEY = 'our_circle_user_data';

// In-memory fallback if SecureStore is unavailable (e.g. web testing)
const memoryStorage = {};

async function isSecureStoreAvailable() {
  if (Platform.OS === 'web') return false;
  return await SecureStore.isAvailableAsync();
}

export async function getAccessToken() {
  try {
    if (await isSecureStoreAvailable()) {
      return await SecureStore.getItemAsync(ACCESS_TOKEN_KEY);
    }
    return memoryStorage[ACCESS_TOKEN_KEY] || null;
  } catch (error) {
    console.warn('Error reading access token from storage:', error);
    return memoryStorage[ACCESS_TOKEN_KEY] || null;
  }
}

export async function getRefreshToken() {
  try {
    if (await isSecureStoreAvailable()) {
      return await SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
    }
    return memoryStorage[REFRESH_TOKEN_KEY] || null;
  } catch (error) {
    console.warn('Error reading refresh token from storage:', error);
    return memoryStorage[REFRESH_TOKEN_KEY] || null;
  }
}

export async function setTokens(accessToken, refreshToken) {
  try {
    if (await isSecureStoreAvailable()) {
      if (accessToken) {
        await SecureStore.setItemAsync(ACCESS_TOKEN_KEY, accessToken);
      } else {
        await SecureStore.deleteItemAsync(ACCESS_TOKEN_KEY);
      }

      if (refreshToken) {
        await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, refreshToken);
      } else {
        await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY);
      }
    } else {
      if (accessToken) memoryStorage[ACCESS_TOKEN_KEY] = accessToken;
      else delete memoryStorage[ACCESS_TOKEN_KEY];

      if (refreshToken) memoryStorage[REFRESH_TOKEN_KEY] = refreshToken;
      else delete memoryStorage[REFRESH_TOKEN_KEY];
    }
  } catch (error) {
    console.warn('Error saving tokens to storage:', error);
    if (accessToken) memoryStorage[ACCESS_TOKEN_KEY] = accessToken;
    if (refreshToken) memoryStorage[REFRESH_TOKEN_KEY] = refreshToken;
  }
}

export async function getUserData() {
  try {
    let raw;
    if (await isSecureStoreAvailable()) {
      raw = await SecureStore.getItemAsync(USER_DATA_KEY);
    } else {
      raw = memoryStorage[USER_DATA_KEY];
    }
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    console.warn('Error reading user data from storage:', error);
    return null;
  }
}

export async function setUserData(user) {
  try {
    const raw = user ? JSON.stringify(user) : null;
    if (await isSecureStoreAvailable()) {
      if (raw) {
        await SecureStore.setItemAsync(USER_DATA_KEY, raw);
      } else {
        await SecureStore.deleteItemAsync(USER_DATA_KEY);
      }
    } else {
      if (raw) memoryStorage[USER_DATA_KEY] = raw;
      else delete memoryStorage[USER_DATA_KEY];
    }
  } catch (error) {
    console.warn('Error saving user data to storage:', error);
  }
}

export async function clearAuthStorage() {
  try {
    if (await isSecureStoreAvailable()) {
      await SecureStore.deleteItemAsync(ACCESS_TOKEN_KEY);
      await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY);
      await SecureStore.deleteItemAsync(USER_DATA_KEY);
    }
  } catch (error) {
    console.warn('Error clearing secure storage:', error);
  } finally {
    delete memoryStorage[ACCESS_TOKEN_KEY];
    delete memoryStorage[REFRESH_TOKEN_KEY];
    delete memoryStorage[USER_DATA_KEY];
  }
}
