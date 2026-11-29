import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useAuth } from './AuthContext';
import { useSocket } from './SocketContext';
import { notificationService } from '../services/notifications';

const NotificationContext = createContext(null);

// Utility to convert VAPID base64url string to Uint8Array
function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function NotificationProvider({ children }) {
  const { isAuthenticated, user } = useAuth();
  const { socketService } = useSocket();

  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [isWebPushSupported, setIsWebPushSupported] = useState(false);
  const [isWebPushSubscribed, setIsWebPushSubscribed] = useState(false);

  // Check Web Push capability on mount
  useEffect(() => {
    if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) {
      setIsWebPushSupported(true);
      navigator.serviceWorker.ready.then((reg) => {
        reg.pushManager.getSubscription().then((sub) => {
          setIsWebPushSubscribed(!!sub);
        });
      });
    }
  }, []);

  // Fetch initial unread count and notifications on auth
  const fetchUnreadCount = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const count = await notificationService.getUnreadCount();
      setUnreadCount(count);
    } catch (err) {
      console.warn('[NotificationContext] Failed to fetch unread count:', err.message);
    }
  }, [isAuthenticated]);

  const fetchNotifications = useCallback(async () => {
    if (!isAuthenticated) return;
    setIsLoading(true);
    try {
      const res = await notificationService.getNotifications({ limit: 30 });
      setNotifications(res.data || []);
      setUnreadCount(res.unreadCount || 0);
    } catch (err) {
      console.warn('[NotificationContext] Failed to fetch notifications:', err.message);
    } finally {
      setIsLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (isAuthenticated) {
      fetchUnreadCount();
      fetchNotifications();
    } else {
      setNotifications([]);
      setUnreadCount(0);
    }
  }, [isAuthenticated, fetchUnreadCount, fetchNotifications]);

  // Listen for real-time Socket.IO notification events
  useEffect(() => {
    if (!isAuthenticated) return;

    const onNotificationNew = ({ notification }) => {
      if (!notification) return;
      setNotifications((prev) => [notification, ...prev]);
      setUnreadCount((prev) => prev + 1);
    };

    const onUnreadCount = ({ unreadCount: count }) => {
      if (typeof count === 'number') {
        setUnreadCount(count);
      }
    };

    const unsubNew = socketService.on('notification:new', onNotificationNew);
    const unsubCount = socketService.on('notification:unread_count', onUnreadCount);

    return () => {
      unsubNew();
      unsubCount();
    };
  }, [isAuthenticated, socketService]);

  const markAsRead = async (notificationId) => {
    try {
      await notificationService.markAsRead(notificationId);
      setNotifications((prev) =>
        prev.map((n) => (n._id === notificationId ? { ...n, isRead: true } : n))
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
    } catch (err) {
      console.warn('[NotificationContext] Error marking notification as read:', err.message);
    }
  };

  const markAllAsRead = async () => {
    try {
      await notificationService.markAllAsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch (err) {
      console.warn('[NotificationContext] Error marking all as read:', err.message);
    }
  };

  const deleteNotification = async (notificationId) => {
    try {
      const toDelete = notifications.find((n) => n._id === notificationId);
      await notificationService.deleteNotification(notificationId);
      setNotifications((prev) => prev.filter((n) => n._id !== notificationId));
      if (toDelete && !toDelete.isRead) {
        setUnreadCount((prev) => Math.max(0, prev - 1));
      }
    } catch (err) {
      console.warn('[NotificationContext] Error deleting notification:', err.message);
    }
  };

  // Register Web Push subscription
  const subscribeToWebPush = async () => {
    if (!isWebPushSupported) {
      throw new Error('Web Push is not supported by your current browser.');
    }

    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      throw new Error('Notification permission was not granted.');
    }

    const reg = await navigator.serviceWorker.ready;
    const vapidKey =
      import.meta.env.VITE_VAPID_PUBLIC_KEY ||
      (await notificationService.getVapidKey());

    if (!vapidKey) {
      throw new Error('VAPID public key not found on server.');
    }

    const convertedVapidKey = urlBase64ToUint8Array(vapidKey);

    let subscription = await reg.pushManager.getSubscription();
    if (!subscription) {
      subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: convertedVapidKey,
      });
    }

    const subJson = subscription.toJSON();
    const platform = /iPhone|iPad|iPod/.test(navigator.userAgent)
      ? 'ios'
      : /Android/.test(navigator.userAgent)
      ? 'android'
      : 'desktop';

    await notificationService.subscribeWebPush(subJson, platform);
    setIsWebPushSubscribed(true);
    return true;
  };

  const unsubscribeFromWebPush = async () => {
    try {
      const reg = await navigator.serviceWorker.ready;
      const subscription = await reg.pushManager.getSubscription();
      if (subscription) {
        await notificationService.unsubscribeWebPush(subscription.endpoint);
        await subscription.unsubscribe();
      }
      setIsWebPushSubscribed(false);
    } catch (err) {
      console.warn('[NotificationContext] Failed to unsubscribe from Web Push:', err.message);
    }
  };

  const value = {
    notifications,
    unreadCount,
    isLoading,
    isWebPushSupported,
    isWebPushSubscribed,
    fetchNotifications,
    markAsRead,
    markAllAsRead,
    deleteNotification,
    subscribeToWebPush,
    unsubscribeFromWebPush,
  };

  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
}

export function useNotifications() {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error('useNotifications must be used within a NotificationProvider');
  }
  return context;
}
