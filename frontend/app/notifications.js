import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
  StyleSheet,
  Alert,
  AppState,
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  ArrowLeft,
  CheckCheck,
  MessageCircle,
  Images,
  FolderPlus,
  Edit3,
  Trash2,
  Bell,
  BellOff,
  ChevronRight,
} from 'lucide-react-native';

import { ScreenContainer, AppText, Card, EmptyState, Avatar } from '../src/components';
import { notificationApi } from '../src/services/api';
import { socketService } from '../src/services/socket';
import { colors, borderRadius, typography } from '../src/theme/tokens';

function formatNotificationTime(dateString) {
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
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function isToday(dateString) {
  if (!dateString) return false;
  const date = new Date(dateString);
  const today = new Date();
  return (
    date.getDate() === today.getDate() &&
    date.getMonth() === today.getMonth() &&
    date.getFullYear() === today.getFullYear()
  );
}

function getNotificationIcon(type) {
  switch (type) {
    case 'chat_message':
      return {
        icon: <MessageCircle size={18} color="#FFFFFF" />,
        bgColor: colors.primary.DEFAULT,
      };
    case 'album_created':
      return {
        icon: <FolderPlus size={18} color="#FFFFFF" />,
        bgColor: colors.accent.yellow,
      };
    case 'photos_added':
      return {
        icon: <Images size={18} color="#FFFFFF" />,
        bgColor: colors.accent.green,
      };
    case 'album_updated':
      return {
        icon: <Edit3 size={18} color="#FFFFFF" />,
        bgColor: colors.secondary.DEFAULT,
      };
    case 'album_deleted':
      return {
        icon: <Trash2 size={18} color="#FFFFFF" />,
        bgColor: '#E05666',
      };
    default:
      return {
        icon: <Bell size={18} color="#FFFFFF" />,
        bgColor: colors.primary.DEFAULT,
      };
  }
}

export default function NotificationCenterScreen() {
  const router = useRouter();
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);

  const fetchNotifications = useCallback(async (isRefresh = false) => {
    if (!isRefresh) setLoading(true);
    setError(null);
    try {
      const res = await notificationApi.getNotifications({ limit: 40 });
      if (res?.success) {
        setNotifications(res.data || []);
        setUnreadCount(res.unreadCount || 0);
      }
    } catch (err) {
      setError(err.message || 'Failed to load notifications.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchNotifications();
  }, [fetchNotifications]);

  // Real-time Socket.IO listeners and foreground recovery
  useEffect(() => {
    socketService.connect().catch(() => {});

    const unsubs = [];

    // 1. New incoming notification
    unsubs.push(
      socketService.on('notification:new', (newNotif) => {
        if (!newNotif?._id) return;
        setNotifications((prev) => {
          if (prev.some((n) => n._id === newNotif._id)) return prev;
          return [newNotif, ...prev];
        });
        setUnreadCount((count) => count + 1);
      })
    );

    // 2. Notification marked as read
    unsubs.push(
      socketService.on('notification:read', ({ notificationId }) => {
        setNotifications((prev) =>
          prev.map((n) =>
            n._id === notificationId ? { ...n, isRead: true, readAt: new Date() } : n
          )
        );
        setUnreadCount((count) => Math.max(0, count - 1));
      })
    );

    // 3. All notifications marked as read
    unsubs.push(
      socketService.on('notification:read_all', () => {
        setNotifications((prev) =>
          prev.map((n) => ({ ...n, isRead: true, readAt: new Date() }))
        );
        setUnreadCount(0);
      })
    );

    // 4. Notification deleted
    unsubs.push(
      socketService.on('notification:deleted', ({ notificationId }) => {
        setNotifications((prev) => prev.filter((n) => n._id !== notificationId));
      })
    );

    // 5. Unread count update
    unsubs.push(
      socketService.on('notification:unread_count', ({ unreadCount: count }) => {
        if (typeof count === 'number') setUnreadCount(count);
      })
    );

    // 6. Socket reconnect
    unsubs.push(
      socketService.on('connect', () => {
        fetchNotifications(true);
      })
    );

    // 7. AppState foreground recovery
    let currentAppState = AppState.currentState;
    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (
        currentAppState &&
        currentAppState.match(/inactive|background/) &&
        nextState === 'active'
      ) {
        socketService.connect().catch(() => {});
        fetchNotifications(true);
      }
      currentAppState = nextState;
    });

    return () => {
      for (const unsub of unsubs) {
        if (typeof unsub === 'function') unsub();
      }
      appStateSub?.remove?.();
    };
  }, [fetchNotifications]);

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchNotifications(true);
  };

  const handleMarkAllRead = async () => {
    try {
      await notificationApi.markAllAsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch (err) {
      Alert.alert('Error', 'Unable to mark all as read. Please try again.');
    }
  };

  const handleNotificationPress = async (notif) => {
    // 1. Mark as read immediately if not yet read
    if (!notif.isRead) {
      setNotifications((prev) =>
        prev.map((n) => (n._id === notif._id ? { ...n, isRead: true } : n))
      );
      setUnreadCount((count) => Math.max(0, count - 1));
      notificationApi.markAsRead(notif._id).catch(() => {});
    }

    // 2. Route based on type
    switch (notif.type) {
      case 'chat_message':
        router.push('/(tabs)/chat');
        break;
      case 'album_created':
      case 'photos_added':
      case 'album_updated':
        router.push('/(tabs)/gallery');
        break;
      case 'album_deleted':
        Alert.alert(
          'Album Deleted',
          `The album "${notif.metadata?.albumName || 'Album'}" was removed by ${
            notif.actorId?.name || 'a member'
          }.`
        );
        break;
      default:
        break;
    }
  };

  const handleDeleteNotification = async (notificationId) => {
    try {
      setNotifications((prev) => prev.filter((n) => n._id !== notificationId));
      await notificationApi.deleteNotification(notificationId);
    } catch {
      // Re-fetch if deletion failed on server
      fetchNotifications(true);
    }
  };

  // Group notifications into Today and Earlier
  const { todayList, earlierList } = useMemo(() => {
    const today = [];
    const earlier = [];

    notifications.forEach((item) => {
      if (isToday(item.createdAt)) {
        today.push(item);
      } else {
        earlier.push(item);
      }
    });

    return { todayList: today, earlierList: earlier };
  }, [notifications]);

  const renderNotificationCard = (item) => {
    const { icon, bgColor } = getNotificationIcon(item.type);

    return (
      <TouchableOpacity
        key={item._id}
        activeOpacity={0.85}
        onPress={() => handleNotificationPress(item)}
        style={[styles.notifCard, !item.isRead && styles.notifCardUnread]}
      >
        {/* Unread accent bar */}
        {!item.isRead && <View style={styles.unreadAccentDot} />}

        {/* Type Icon Badge */}
        <View style={[styles.iconCircle, { backgroundColor: bgColor }]}>{icon}</View>

        {/* Body Content */}
        <View style={styles.notifContent}>
          <View style={styles.notifHeaderRow}>
            <Text style={[styles.notifTitle, !item.isRead && styles.notifTitleUnread]}>
              {item.title}
            </Text>
            <Text style={styles.notifTime}>{formatNotificationTime(item.createdAt)}</Text>
          </View>

          <Text style={styles.notifBody} numberOfLines={2}>
            {item.body}
          </Text>

          {item.actorId && (
            <View style={styles.actorRow}>
              <Avatar name={item.actorId.name || 'Member'} size="xs" />
              <Text style={styles.actorName}>{item.actorId.name}</Text>
            </View>
          )}
        </View>

        {/* Delete Quick Action */}
        <TouchableOpacity
          onPress={() => handleDeleteNotification(item._id)}
          style={styles.deleteButton}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          accessibilityLabel="Delete notification"
        >
          <Trash2 size={16} color={colors.text.muted} />
        </TouchableOpacity>
      </TouchableOpacity>
    );
  };

  return (
    <ScreenContainer
      scrollable={true}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          tintColor={colors.primary.DEFAULT}
          colors={[colors.primary.DEFAULT]}
        />
      }
    >
      <View style={styles.container}>
        {/* Top Header Bar */}
        <View style={styles.header}>
          <TouchableOpacity
            onPress={() => router.back()}
            style={styles.backButton}
            accessibilityLabel="Go back"
          >
            <ArrowLeft size={22} color={colors.text.DEFAULT} />
          </TouchableOpacity>

          <View style={styles.headerTitleContainer}>
            <AppText variant="h2" style={styles.headerTitle}>
              Notifications
            </AppText>
            {unreadCount > 0 && (
              <View style={styles.badgePill}>
                <Text style={styles.badgeText}>{unreadCount > 99 ? '99+' : unreadCount} new</Text>
              </View>
            )}
          </View>

          {unreadCount > 0 ? (
            <TouchableOpacity
              onPress={handleMarkAllRead}
              style={styles.markReadButton}
              accessibilityLabel="Mark all as read"
            >
              <CheckCheck size={18} color={colors.primary.DEFAULT} />
              <Text style={styles.markReadText}>Read all</Text>
            </TouchableOpacity>
          ) : (
            <View style={{ width: 60 }} />
          )}
        </View>

        {/* Loading State */}
        {loading && !refreshing ? (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color={colors.primary.DEFAULT} />
            <Text style={styles.loadingText}>Syncing notifications…</Text>
          </View>
        ) : error ? (
          <Card variant="elevated" style={styles.emptyContainer}>
            <EmptyState
              icon={<BellOff size={32} color={colors.secondary.DEFAULT} />}
              title="Unable to load notifications"
              description={error}
              actionTitle="Retry"
              onAction={() => fetchNotifications(false)}
            />
          </Card>
        ) : notifications.length === 0 ? (
          <Card variant="elevated" style={styles.emptyContainer}>
            <EmptyState
              icon={<Bell size={36} color={colors.secondary.DEFAULT} />}
              title="All caught up!"
              description="No notifications right now. When circle members share photos or chat, you'll see them here."
              actionTitle="Back to Home"
              onAction={() => router.push('/(tabs)')}
            />
          </Card>
        ) : (
          <View style={styles.listContainer}>
            {/* Today Section */}
            {todayList.length > 0 && (
              <View style={styles.section}>
                <Text style={styles.sectionHeading}>Today</Text>
                {todayList.map(renderNotificationCard)}
              </View>
            )}

            {/* Earlier Section */}
            {earlierList.length > 0 && (
              <View style={styles.section}>
                <Text style={styles.sectionHeading}>Earlier</Text>
                {earlierList.map(renderNotificationCard)}
              </View>
            )}
          </View>
        )}
      </View>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 40,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 20,
    marginTop: 4,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 2,
  },
  headerTitleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: colors.text.DEFAULT,
  },
  badgePill: {
    backgroundColor: colors.secondary.DEFAULT,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  markReadButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F3F0FC',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
  },
  markReadText: {
    color: colors.primary.DEFAULT,
    fontSize: 12,
    fontWeight: '600',
  },
  loadingContainer: {
    paddingVertical: 60,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  loadingText: {
    color: colors.text.muted,
    fontSize: 14,
  },
  emptyContainer: {
    paddingVertical: 48,
    marginTop: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: borderRadius.xl,
  },
  listContainer: {
    gap: 20,
  },
  section: {
    gap: 10,
  },
  sectionHeading: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 4,
    marginLeft: 4,
  },
  notifCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: borderRadius.xl,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
    borderWidth: 1,
    borderColor: 'transparent',
    position: 'relative',
  },
  notifCardUnread: {
    borderColor: '#E6E1FA',
    backgroundColor: '#FAF8FE',
  },
  unreadAccentDot: {
    position: 'absolute',
    top: 16,
    left: 6,
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.primary.DEFAULT,
  },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  notifContent: {
    flex: 1,
  },
  notifHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 3,
  },
  notifTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.text.DEFAULT,
    flex: 1,
    marginRight: 6,
  },
  notifTitleUnread: {
    fontWeight: '700',
    color: colors.primary.DEFAULT,
  },
  notifTime: {
    fontSize: 12,
    color: colors.text.muted,
  },
  notifBody: {
    fontSize: 13,
    color: colors.text.light,
    lineHeight: 18,
    marginBottom: 6,
  },
  actorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  actorName: {
    fontSize: 12,
    color: colors.text.muted,
    fontWeight: '500',
  },
  deleteButton: {
    padding: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
