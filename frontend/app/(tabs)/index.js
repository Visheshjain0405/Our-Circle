import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Modal,
  RefreshControl,
  Image,
  ActivityIndicator,
  StyleSheet,
  Dimensions,
  AppState,
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  MessageCircle,
  Images,
  Camera,
  Users,
  X,
  ArrowRight,
  ImageIcon,
  Sparkles,
  Bell,
} from 'lucide-react-native';

import {
  ScreenContainer,
  AppText,
  Card,
  Avatar,
  SectionHeader,
  ActivityItem,
  EmptyState,
} from '../../src/components';
import { useAuth } from '../../src/context/AuthContext';
import { dashboardApi, notificationApi } from '../../src/services/api';
import { socketService } from '../../src/services/socket';
import { mediaService } from '../../src/services/mediaService';
import { colors, borderRadius, typography } from '../../src/theme/tokens';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

/**
 * Format relative date helper for real timestamps
 */
function formatRelativeDate(dateString) {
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
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/**
 * Friendly time-based greeting based on real local time
 */
function getGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

/**
 * Friendly formatted today date
 */
function getFormattedDate() {
  return new Date().toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });
}

/**
 * Recent Photo Card - Loads signed B2 download URL using existing cache
 */
function DashboardPhotoCard({ photo, onPress }) {
  const [url, setUrl] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let isMounted = true;
    async function fetchUrl() {
      if (!photo.albumId || !photo.objectKey) {
        setLoading(false);
        return;
      }
      try {
        setLoading(true);
        setError(false);
        const signedUrl = await mediaService.getAlbumPhotoDownloadUrl(
          photo.albumId,
          photo.objectKey
        );
        if (isMounted) {
          setUrl(signedUrl);
        }
      } catch (err) {
        if (isMounted) setError(true);
      } finally {
        if (isMounted) setLoading(false);
      }
    }
    fetchUrl();
    return () => {
      isMounted = false;
    };
  }, [photo.albumId, photo.objectKey]);

  const uploaderFirstName = photo.uploadedBy?.name
    ? photo.uploadedBy.name.split(' ')[0]
    : 'Member';

  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={onPress}
      style={styles.recentPhotoCard}
    >
      {loading ? (
        <View style={styles.recentPhotoPlaceholder}>
          <ActivityIndicator size="small" color={colors.primary.DEFAULT} />
        </View>
      ) : url && !error ? (
        <Image source={{ uri: url }} style={styles.recentPhotoImage} resizeMode="cover" />
      ) : (
        <View style={[styles.recentPhotoPlaceholder, { backgroundColor: colors.primary.subtle }]}>
          <Images size={28} color={colors.primary.DEFAULT} />
        </View>
      )}

      {/* Info Overlay */}
      <View style={styles.recentPhotoOverlay}>
        <Text style={styles.recentPhotoAlbum} numberOfLines={1}>
          {photo.albumName}
        </Text>
        <Text style={styles.recentPhotoMeta} numberOfLines={1}>
          {uploaderFirstName} • {formatRelativeDate(photo.createdAt)}
        </Text>
      </View>
    </TouchableOpacity>
  );
}

export default function HomeDashboard() {
  const router = useRouter();
  const { user, refreshUser } = useAuth();
  const [dashboardData, setDashboardData] = useState(null);
  const [unreadNotifCount, setUnreadNotifCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showMemberModal, setShowMemberModal] = useState(false);

  const greeting = getGreeting();
  const todayFormatted = getFormattedDate();
  const displayName = user?.name || 'Friend';
  const firstName = user?.name ? user.name.split(' ')[0] : 'Friend';

  // Load real consolidated dashboard data & unread notifications
  const loadDashboard = useCallback(async (isRefresh = false) => {
    if (!isRefresh) setLoading(true);
    try {
      const [dashRes, unreadRes] = await Promise.all([
        dashboardApi.getDashboardData(),
        notificationApi.getUnreadCount().catch(() => null),
      ]);

      if (dashRes?.success && dashRes?.data) {
        setDashboardData(dashRes.data);
      }
      if (unreadRes?.success && typeof unreadRes?.data?.unreadCount === 'number') {
        setUnreadNotifCount(unreadRes.data.unreadCount);
      }
    } catch (err) {
      console.warn('[Dashboard] Failed to fetch real dashboard data:', err.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  // Real-time Socket.IO listeners and AppState reconnection recovery
  useEffect(() => {
    socketService.connect().catch(() => {});

    const unsubs = [];

    // 1. Real-time online/offline presence tracking
    unsubs.push(
      socketService.on('user_online', ({ userId }) => {
        setDashboardData((prev) => {
          if (!prev) return prev;
          const updatedMembers = (prev.members || []).map((m) =>
            m._id === userId ? { ...m, isOnline: true } : m
          );
          const onlineCount = updatedMembers.filter((m) => m.isOnline).length;
          return {
            ...prev,
            members: updatedMembers,
            circle: { ...prev.circle, onlineCount },
          };
        });
      })
    );

    unsubs.push(
      socketService.on('user_offline', ({ userId }) => {
        setDashboardData((prev) => {
          if (!prev) return prev;
          const updatedMembers = (prev.members || []).map((m) =>
            m._id === userId ? { ...m, isOnline: false } : m
          );
          const onlineCount = updatedMembers.filter((m) => m.isOnline).length;
          return {
            ...prev,
            members: updatedMembers,
            circle: { ...prev.circle, onlineCount },
          };
        });
      })
    );

    // 2. Real-time gallery events -> refresh dashboard
    const handleGalleryEvent = () => {
      loadDashboard(true);
    };
    unsubs.push(socketService.on('album_created', handleGalleryEvent));
    unsubs.push(socketService.on('album_updated', handleGalleryEvent));
    unsubs.push(socketService.on('album_deleted', handleGalleryEvent));
    unsubs.push(socketService.on('photos_added', handleGalleryEvent));
    unsubs.push(socketService.on('photo_removed', handleGalleryEvent));

    // 3. Real-time chat events -> refresh dashboard
    unsubs.push(
      socketService.on('new_message', () => {
        loadDashboard(true);
      })
    );

    // 4. Real-time notification synchronization
    unsubs.push(
      socketService.on('notification:new', () => {
        setUnreadNotifCount((prev) => prev + 1);
      })
    );
    unsubs.push(
      socketService.on('notification:read', () => {
        setUnreadNotifCount((prev) => Math.max(0, prev - 1));
      })
    );
    unsubs.push(
      socketService.on('notification:read_all', () => {
        setUnreadNotifCount(0);
      })
    );
    unsubs.push(
      socketService.on('notification:unread_count', ({ unreadCount: count }) => {
        if (typeof count === 'number') setUnreadNotifCount(count);
      })
    );

    // 5. Socket reconnect -> refresh dashboard & unread count
    unsubs.push(
      socketService.on('connect', () => {
        loadDashboard(true);
      })
    );

    // 6. AppState background to foreground recovery
    let currentAppState = AppState.currentState;
    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (
        currentAppState &&
        currentAppState.match(/inactive|background/) &&
        nextState === 'active'
      ) {
        socketService.connect().catch(() => {});
        loadDashboard(true);
      }
      currentAppState = nextState;
    });

    return () => {
      for (const unsub of unsubs) {
        if (typeof unsub === 'function') unsub();
      }
      appStateSub?.remove?.();
    };
  }, [loadDashboard]);

  // Pull-to-refresh
  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([refreshUser(), loadDashboard(true)]);
    } catch {
      // Handled silently
    } finally {
      setRefreshing(false);
    }
  };

  const circle = dashboardData?.circle || { name: 'Our Circle', memberCount: 4, onlineCount: 1 };
  const members = dashboardData?.members || [];
  const stats = dashboardData?.stats || { totalAlbums: 0, totalPhotos: 0, totalMessages: 0 };
  const recentPhotos = dashboardData?.recentPhotos || [];
  const recentMessages = dashboardData?.recentMessages || [];
  const recentActivities = dashboardData?.recentActivities || [];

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
        {/* A. Personalized Greeting Header */}
        <View style={styles.headerRow}>
          <View style={styles.greetingContainer}>
            <Text style={styles.dateText}>{todayFormatted}</Text>
            <AppText variant="h1" style={styles.greetingTitle}>
              {greeting}, {firstName} 👋
            </AppText>
            <Text style={styles.greetingSubtitle}>Your little corner of memories.</Text>
          </View>

          <View style={styles.headerRightActions}>
            <TouchableOpacity
              onPress={() => router.push('/notifications')}
              activeOpacity={0.8}
              style={styles.bellButton}
              accessibilityLabel="Open Notifications"
            >
              <Bell size={21} color={colors.text.DEFAULT} />
              {unreadNotifCount > 0 && (
                <View style={styles.bellBadge}>
                  <Text style={styles.bellBadgeText}>
                    {unreadNotifCount > 99 ? '99+' : unreadNotifCount}
                  </Text>
                </View>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => router.push('/(tabs)/profile')}
              activeOpacity={0.8}
              style={styles.avatarButton}
              accessibilityLabel="Open Profile"
            >
              <Avatar
                name={displayName}
                size="md"
                showBadge={true}
                badgeColor="green"
                className="border-2 border-primary/20"
              />
            </TouchableOpacity>
          </View>
        </View>

        {loading && !dashboardData ? (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color={colors.primary.DEFAULT} />
            <Text style={styles.loadingText}>Syncing circle activity…</Text>
          </View>
        ) : (
          <>
            {/* B. Circle Overview Hero Card */}
            <View style={styles.heroCard}>
              <View style={styles.heroTopRow}>
                <View style={styles.circlePill}>
                  <Sparkles size={12} color="#FFFFFF" />
                  <Text style={styles.circlePillText}>{circle.name}</Text>
                </View>

                <View style={styles.presencePill}>
                  <View style={styles.onlineDot} />
                  <Text style={styles.presencePillText}>
                    {circle.onlineCount} Online
                  </Text>
                </View>
              </View>

              {/* Members Avatar Cluster */}
              <View style={styles.avatarClusterRow}>
                <View style={styles.overlappingAvatars}>
                  {members.map((member, index) => (
                    <View
                      key={member._id}
                      style={[
                        styles.clusterAvatarItem,
                        { left: index * 26, zIndex: 10 - index },
                      ]}
                    >
                      <Avatar
                        name={member.name}
                        size="sm"
                        showBadge={true}
                        badgeColor={member.isOnline ? 'green' : 'offline'}
                      />
                    </View>
                  ))}
                </View>

                <View style={styles.clusterInfo}>
                  <Text style={styles.heroTitle}>4 Friends, One Circle ❤️</Text>
                  <Text style={styles.heroSubtitle}>
                    {stats.totalPhotos} photos shared • {stats.totalAlbums} albums
                  </Text>
                </View>
              </View>
            </View>

            {/* C. Quick Actions (3 Core Shortcuts) */}
            <View style={styles.quickActionsContainer}>
              {/* 1. Open Chat */}
              <TouchableOpacity
                activeOpacity={0.8}
                style={[styles.quickActionCard, { backgroundColor: '#F3F0FC' }]}
                onPress={() => router.push('/(tabs)/chat')}
              >
                <View style={[styles.quickActionIconCircle, { backgroundColor: colors.primary.DEFAULT }]}>
                  <MessageCircle size={20} color="#FFFFFF" />
                </View>
                <Text style={styles.quickActionTitle}>Group Chat</Text>
                <Text style={styles.quickActionSubtitle}>
                  {stats.totalMessages > 0 ? `${stats.totalMessages} notes` : 'Say hello'}
                </Text>
              </TouchableOpacity>

              {/* 2. Open Gallery */}
              <TouchableOpacity
                activeOpacity={0.8}
                style={[styles.quickActionCard, { backgroundColor: '#EEF9F6' }]}
                onPress={() => router.push('/(tabs)/gallery')}
              >
                <View style={[styles.quickActionIconCircle, { backgroundColor: colors.accent.green }]}>
                  <Images size={20} color="#FFFFFF" />
                </View>
                <Text style={styles.quickActionTitle}>Gallery</Text>
                <Text style={styles.quickActionSubtitle}>
                  {stats.totalPhotos > 0 ? `${stats.totalPhotos} photos` : 'Upload'}
                </Text>
              </TouchableOpacity>

              {/* 3. View Members */}
              <TouchableOpacity
                activeOpacity={0.8}
                style={[styles.quickActionCard, { backgroundColor: '#FEF8EC' }]}
                onPress={() => setShowMemberModal(true)}
              >
                <View style={[styles.quickActionIconCircle, { backgroundColor: colors.accent.yellow }]}>
                  <Users size={20} color="#24213A" />
                </View>
                <Text style={styles.quickActionTitle}>The Circle</Text>
                <Text style={styles.quickActionSubtitle}>4 friends</Text>
              </TouchableOpacity>
            </View>

            {/* D. Recent Gallery Memories */}
            <View style={styles.sectionContainer}>
              <SectionHeader
                title="Recent Memories"
                subtitle="Captured across circle albums"
                actionLabel="View All"
                onActionPress={() => router.push('/(tabs)/gallery')}
              />

              {recentPhotos.length > 0 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.photosScrollContent}
                >
                  {recentPhotos.map((photo) => (
                    <DashboardPhotoCard
                      key={photo._id}
                      photo={photo}
                      onPress={() => router.push('/(tabs)/gallery')}
                    />
                  ))}
                </ScrollView>
              ) : (
                <Card variant="elevated" style={styles.emptyCardContainer}>
                  <EmptyState
                    icon={<Camera size={28} color={colors.secondary.DEFAULT} />}
                    title="No memories yet"
                    description="Create an album or upload your first photo to start building our vault!"
                    actionTitle="Open Gallery"
                    onAction={() => router.push('/(tabs)/gallery')}
                  />
                </Card>
              )}
            </View>

            {/* E. Circle Members Row */}
            <View style={styles.sectionContainer}>
              <SectionHeader
                title="The Circle"
                subtitle="The four of us"
                actionLabel="Details"
                onActionPress={() => setShowMemberModal(true)}
              />

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.membersScrollContent}
              >
                {members.map((member) => {
                  const isCurrent = member._id === user?._id?.toString();
                  const memberFirstName = member.name ? member.name.split(' ')[0] : 'Member';

                  return (
                    <TouchableOpacity
                      key={member._id}
                      onPress={() => setShowMemberModal(true)}
                      activeOpacity={0.8}
                      style={[
                        styles.memberPillCard,
                        isCurrent && styles.memberPillCardCurrent,
                      ]}
                    >
                      <Avatar
                        name={member.name}
                        size="md"
                        showBadge={true}
                        badgeColor={member.isOnline ? 'green' : 'offline'}
                      />
                      <Text
                        style={[
                          styles.memberName,
                          isCurrent && { color: colors.primary.DEFAULT, fontWeight: '700' },
                        ]}
                        numberOfLines={1}
                      >
                        {memberFirstName} {isCurrent ? '(You)' : ''}
                      </Text>
                      <View style={styles.memberStatusRow}>
                        <View
                          style={[
                            styles.memberStatusDot,
                            { backgroundColor: member.isOnline ? colors.accent.green : colors.text.muted },
                          ]}
                        />
                        <Text style={styles.memberStatusText}>
                          {member.isOnline ? 'Online' : 'Offline'}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>

            {/* F. Recent Chat Preview */}
            <View style={styles.sectionContainer}>
              <SectionHeader
                title="Latest in Chat"
                subtitle="Conversation with the circle"
                actionLabel="Open Chat"
                onActionPress={() => router.push('/(tabs)/chat')}
              />

              {recentMessages.length > 0 ? (
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => router.push('/(tabs)/chat')}
                  style={styles.chatPreviewCard}
                >
                  <View style={styles.chatPreviewHeader}>
                    <View style={styles.chatPreviewSenderRow}>
                      <Avatar
                        name={recentMessages[0].sender?.name || 'Friend'}
                        size="sm"
                      />
                      <View style={styles.chatPreviewSenderInfo}>
                        <Text style={styles.chatPreviewSenderName}>
                          {recentMessages[0].sender?.name || 'Circle Member'}
                        </Text>
                        <Text style={styles.chatPreviewTime}>
                          {formatRelativeDate(recentMessages[0].createdAt)}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.chatBadge}>
                      <Text style={styles.chatBadgeText}>Group Chat</Text>
                    </View>
                  </View>

                  <Text style={styles.chatPreviewText} numberOfLines={2}>
                    {recentMessages[0].hasImages ? (
                      <Text style={{ color: colors.primary.DEFAULT, fontWeight: '600' }}>
                        📷 Shared a photo •{' '}
                      </Text>
                    ) : null}
                    {recentMessages[0].text || 'Shared a media attachment'}
                  </Text>
                </TouchableOpacity>
              ) : (
                <Card variant="elevated" style={styles.emptyCardContainer}>
                  <EmptyState
                    icon={<MessageCircle size={26} color={colors.primary.DEFAULT} />}
                    title="No messages yet"
                    description="Say hello to your friends in the private circle chat!"
                    actionTitle="Open Chat"
                    onAction={() => router.push('/(tabs)/chat')}
                  />
                </Card>
              )}
            </View>

            {/* G. Recent Activity */}
            <View style={[styles.sectionContainer, { marginBottom: 24 }]}>
              <SectionHeader
                title="Recent Activity"
                subtitle="Real updates across the circle"
              />

              {recentActivities.length > 0 ? (
                <Card variant="elevated" style={styles.activityCard}>
                  {recentActivities.map((act, index) => (
                    <ActivityItem
                      key={act.id}
                      actor={act.actor?.name || 'Member'}
                      action={act.action}
                      target={act.target}
                      time={formatRelativeDate(act.timestamp)}
                      isLast={index === recentActivities.length - 1}
                      onPress={() => {
                        if (act.navigation?.tab === 'gallery') {
                          router.push('/(tabs)/gallery');
                        } else if (act.navigation?.tab === 'chat') {
                          router.push('/(tabs)/chat');
                        }
                      }}
                      icon={
                        act.type === 'album_created' ? (
                          <Images size={11} color={colors.primary.DEFAULT} />
                        ) : act.type === 'photos_added' ? (
                          <Camera size={11} color={colors.secondary.DEFAULT} />
                        ) : (
                          <MessageCircle size={11} color={colors.accent.green} />
                        )
                      }
                    />
                  ))}
                </Card>
              ) : (
                <Card variant="elevated" style={styles.emptyCardContainer}>
                  <EmptyState
                    icon={<Sparkles size={24} color={colors.primary.DEFAULT} />}
                    title="All quiet for now"
                    description="When anyone shares a photo or sends a message, it will show up right here."
                  />
                </Card>
              )}
            </View>
          </>
        )}
      </View>

      {/* Member Details Modal */}
      <Modal
        visible={showMemberModal}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setShowMemberModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <View style={styles.modalTitleRow}>
                <Users size={20} color={colors.primary.DEFAULT} />
                <Text style={styles.modalTitle}>The Circle Members</Text>
              </View>
              <TouchableOpacity
                onPress={() => setShowMemberModal(false)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <X size={20} color={colors.text.secondary} />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalMemberList}>
              {members.map((member) => {
                const isCurrent = member._id === user?._id?.toString();

                return (
                  <View key={member._id} style={styles.modalMemberRow}>
                    <Avatar
                      name={member.name}
                      size="md"
                      showBadge={true}
                      badgeColor={member.isOnline ? 'green' : 'offline'}
                    />
                    <View style={styles.modalMemberInfo}>
                      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <Text style={styles.modalMemberName}>{member.name}</Text>
                        {isCurrent ? (
                          <Text style={styles.modalYouBadge}>You</Text>
                        ) : null}
                      </View>
                      <Text style={styles.modalMemberEmail}>{member.email}</Text>
                    </View>

                    <View style={styles.modalStatusBadge}>
                      <View
                        style={[
                          styles.modalStatusDot,
                          { backgroundColor: member.isOnline ? colors.accent.green : colors.text.muted },
                        ]}
                      />
                      <Text
                        style={[
                          styles.modalStatusText,
                          { color: member.isOnline ? colors.accent.green : colors.text.secondary },
                        ]}
                      >
                        {member.isOnline ? 'Online' : 'Offline'}
                      </Text>
                    </View>
                  </View>
                );
              })}
            </ScrollView>

            <View style={styles.modalFooter}>
              <Text style={styles.modalFooterText}>
                Our Circle • Strictly four private members ❤️
              </Text>
            </View>
          </View>
        </View>
      </Modal>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 20,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'between',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(230, 228, 240, 0.7)',
    marginBottom: 16,
  },
  greetingContainer: {
    flex: 1,
    marginRight: 12,
  },
  dateText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary.DEFAULT,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: 3,
  },
  greetingTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.text.primary,
  },
  greetingSubtitle: {
    fontSize: 13,
    color: colors.text.secondary,
    marginTop: 2,
  },
  headerRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  bellButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(230, 228, 240, 0.9)',
    position: 'relative',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
    elevation: 1,
  },
  bellBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    backgroundColor: colors.secondary.DEFAULT,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  bellBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
  },
  avatarButton: {
    padding: 2,
  },
  loadingContainer: {
    paddingVertical: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 13,
    color: colors.text.secondary,
    fontWeight: '500',
  },

  // B. Hero Card
  heroCard: {
    backgroundColor: '#6655D9',
    borderRadius: 24,
    padding: 18,
    marginBottom: 18,
    shadowColor: '#6655D9',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 6,
  },
  heroTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  circlePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
  },
  circlePillText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
    marginLeft: 5,
  },
  presencePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.2)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
  },
  onlineDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#55BFA5',
    marginRight: 6,
  },
  presencePillText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '600',
  },
  avatarClusterRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  overlappingAvatars: {
    width: 115,
    height: 38,
    position: 'relative',
    justifyContent: 'center',
  },
  clusterAvatarItem: {
    position: 'absolute',
    borderWidth: 2,
    borderColor: '#6655D9',
    borderRadius: 20,
  },
  clusterInfo: {
    flex: 1,
    marginLeft: 12,
  },
  heroTitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  heroSubtitle: {
    color: 'rgba(255, 255, 255, 0.85)',
    fontSize: 11,
    marginTop: 2,
  },

  // C. Quick Actions
  quickActionsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  quickActionCard: {
    flex: 1,
    marginHorizontal: 4,
    paddingVertical: 14,
    paddingHorizontal: 10,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.04)',
    elevation: 2,
    shadowColor: '#24213A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
  },
  quickActionIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  quickActionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text.primary,
  },
  quickActionSubtitle: {
    fontSize: 10,
    color: colors.text.secondary,
    marginTop: 2,
    fontWeight: '500',
  },

  // Sections
  sectionContainer: {
    marginBottom: 20,
  },

  // D. Recent Photos
  photosScrollContent: {
    paddingVertical: 4,
  },
  recentPhotoCard: {
    width: 145,
    height: 175,
    borderRadius: 18,
    overflow: 'hidden',
    marginRight: 12,
    backgroundColor: '#F4F1FA',
    position: 'relative',
    elevation: 3,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.1,
    shadowRadius: 6,
  },
  recentPhotoImage: {
    width: '100%',
    height: '100%',
  },
  recentPhotoPlaceholder: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  recentPhotoOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(20, 16, 40, 0.65)',
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  recentPhotoAlbum: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  recentPhotoMeta: {
    color: 'rgba(255, 255, 255, 0.8)',
    fontSize: 10,
    marginTop: 2,
  },
  emptyCardContainer: {
    padding: 16,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
  },

  // E. Members row
  membersScrollContent: {
    paddingVertical: 4,
  },
  memberPillCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.border.DEFAULT,
    borderRadius: 18,
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
    width: 105,
    marginRight: 10,
    elevation: 2,
    shadowColor: '#24213A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
  },
  memberPillCardCurrent: {
    borderColor: 'rgba(102, 85, 217, 0.35)',
    backgroundColor: '#FAF9FF',
  },
  memberName: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.text.primary,
    marginTop: 6,
    textAlign: 'center',
  },
  memberStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  memberStatusDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    marginRight: 4,
  },
  memberStatusText: {
    fontSize: 10,
    color: colors.text.secondary,
    fontWeight: '500',
  },

  // F. Chat Preview
  chatPreviewCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border.DEFAULT,
    elevation: 2,
    shadowColor: '#24213A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 5,
  },
  chatPreviewHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  chatPreviewSenderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  chatPreviewSenderInfo: {
    marginLeft: 8,
    flex: 1,
  },
  chatPreviewSenderName: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text.primary,
  },
  chatPreviewTime: {
    fontSize: 10,
    color: colors.text.muted,
    marginTop: 1,
  },
  chatBadge: {
    backgroundColor: 'rgba(102, 85, 217, 0.1)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
  },
  chatBadgeText: {
    color: colors.primary.DEFAULT,
    fontSize: 10,
    fontWeight: '700',
  },
  chatPreviewText: {
    fontSize: 13,
    color: colors.text.secondary,
    lineHeight: 18,
  },

  // G. Activity Card
  activityCard: {
    paddingHorizontal: 14,
    paddingVertical: 4,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
  },

  // Modal
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 32,
    maxHeight: '75%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.DEFAULT,
    marginBottom: 16,
  },
  modalTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text.primary,
    marginLeft: 8,
  },
  modalMemberList: {
    marginBottom: 16,
  },
  modalMemberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(230, 228, 240, 0.5)',
  },
  modalMemberInfo: {
    flex: 1,
    marginLeft: 12,
  },
  modalMemberName: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text.primary,
  },
  modalYouBadge: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.primary.DEFAULT,
    backgroundColor: 'rgba(102, 85, 217, 0.1)',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 8,
    marginLeft: 6,
  },
  modalMemberEmail: {
    fontSize: 12,
    color: colors.text.muted,
    marginTop: 2,
  },
  modalStatusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  modalStatusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 5,
  },
  modalStatusText: {
    fontSize: 11,
    fontWeight: '600',
  },
  modalFooter: {
    alignItems: 'center',
    paddingTop: 8,
  },
  modalFooterText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.text.muted,
  },
});
