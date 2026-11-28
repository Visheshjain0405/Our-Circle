import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import { notificationApi } from './api';

let currentExpoPushToken = null;
let lastHandledNotificationId = null;

// Configure foreground notification behavior for mobile devices
if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
    }),
  });
}

/**
 * Registers this device for Expo push notifications and syncs the token with the backend.
 * Gracefully no-ops on web or emulators without breaking application flow.
 */
export async function registerForPushNotificationsAsync() {
  if (Platform.OS === 'web') {
    return null;
  }

  try {
    if (!Device.isDevice) {
      console.log('[Push] Must use physical device for Expo Push Notifications');
      return null;
    }

    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;

    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }

    if (finalStatus !== 'granted') {
      console.log('[Push] Notification permission not granted');
      return null;
    }

    // Android 8.0+ notification channel configuration
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Our Circle Notifications',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#6655D9',
      });
    }

    const tokenResponse = await Notifications.getExpoPushTokenAsync();
    const token = tokenResponse?.data;

    if (token) {
      currentExpoPushToken = token;
      // Register token with backend server
      await notificationApi.registerPushToken({
        expoPushToken: token,
        deviceId: Device.modelName || null,
        platform: Platform.OS,
      });
    }

    return token;
  } catch (error) {
    console.warn('[Push] Error registering for push notifications:', error.message);
    return null;
  }
}

/**
 * Deactivates this device's push token on logout to prevent cross-account notification delivery.
 */
export async function deactivatePushTokenAsync() {
  if (!currentExpoPushToken) {
    return;
  }

  try {
    await notificationApi.deactivatePushToken({ expoPushToken: currentExpoPushToken });
    currentExpoPushToken = null;
  } catch (err) {
    console.warn('[Push] Error deactivating push token on logout:', err.message);
  }
}

/**
 * Checks for a cold-start notification response (when app was opened from a notification tap while terminated).
 * Avoids duplicate navigation by remembering the last processed notification identifier.
 * @returns {Promise<object|null>} Notification data object or null
 */
export async function getInitialNotificationResponseAsync() {
  if (Platform.OS === 'web') {
    return null;
  }

  try {
    const response = await Notifications.getLastNotificationResponseAsync();
    if (response) {
      const id = response.notification?.request?.identifier;
      if (id && id === lastHandledNotificationId) {
        return null;
      }
      lastHandledNotificationId = id;
      return response.notification?.request?.content?.data || null;
    }
  } catch (err) {
    console.warn('[Push] Error getting initial notification response:', err.message);
  }
  return null;
}

/**
 * Attaches a listener for notification taps (when user opens notification from system tray)
 * Deduplicates responses using notification identifier.
 * @param {Function} onResponse Callback receiving the parsed notification payload
 * @returns {Function} Unsubscribe cleanup function
 */
export function addNotificationResponseListener(onResponse) {
  if (Platform.OS === 'web') {
    return () => {};
  }

  const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
    try {
      const id = response?.notification?.request?.identifier;
      if (id && id === lastHandledNotificationId) {
        return; // Avoid duplicate navigation
      }
      lastHandledNotificationId = id;

      const data = response?.notification?.request?.content?.data;
      if (typeof onResponse === 'function') {
        onResponse(data);
      }
    } catch (err) {
      console.warn('[Push] Error processing notification tap response:', err.message);
    }
  });

  return () => {
    subscription.remove();
  };
}
