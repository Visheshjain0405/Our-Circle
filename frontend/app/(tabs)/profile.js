import React, { useState, useEffect } from 'react';
import { View, TouchableOpacity, Alert, Switch, Modal } from 'react-native';
import { useRouter } from 'expo-router';
import {
  User,
  Shield,
  Bell,
  LogOut,
  ChevronRight,
  Sparkles,
  Camera,
  X,
  KeyRound,
  MessageCircle,
  Images,
} from 'lucide-react-native';

import {
  ScreenContainer,
  AppText,
  Button,
  Card,
  Avatar,
  Input,
  SectionHeader,
} from '../../src/components';
import { useAuth } from '../../src/context/AuthContext';
import { notificationApi } from '../../src/services/api';
import { colors } from '../../src/theme/tokens';

export default function ProfileScreen() {
  const router = useRouter();
  const { user, logout, changePassword } = useAuth();

  // Real notification preferences from backend
  const [pushEnabled, setPushEnabled] = useState(true);
  const [chatPush, setChatPush] = useState(true);
  const [galleryPush, setGalleryPush] = useState(true);

  useEffect(() => {
    async function loadPreferences() {
      try {
        const res = await notificationApi.getPreferences();
        if (res?.success && res?.data) {
          setPushEnabled(res.data.pushEnabled ?? true);
          setChatPush(res.data.chatPush ?? true);
          setGalleryPush(res.data.galleryPush ?? true);
        }
      } catch (err) {
        console.warn('[Profile] Failed to fetch notification preferences:', err.message);
      }
    }
    loadPreferences();
  }, []);

  const handleTogglePush = async (val) => {
    setPushEnabled(val);
    try {
      await notificationApi.updatePreferences({ pushEnabled: val, chatPush, galleryPush });
    } catch {
      setPushEnabled(!val);
      Alert.alert('Error', 'Unable to update push notification setting.');
    }
  };

  const handleToggleChat = async (val) => {
    setChatPush(val);
    try {
      await notificationApi.updatePreferences({ pushEnabled, chatPush: val, galleryPush });
    } catch {
      setChatPush(!val);
      Alert.alert('Error', 'Unable to update chat notification setting.');
    }
  };

  const handleToggleGallery = async (val) => {
    setGalleryPush(val);
    try {
      await notificationApi.updatePreferences({ pushEnabled, chatPush, galleryPush: val });
    } catch {
      setGalleryPush(!val);
      Alert.alert('Error', 'Unable to update gallery notification setting.');
    }
  };

  // Change Password state
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [passwordSuccess, setPasswordSuccess] = useState('');
  const [passwordLoading, setPasswordLoading] = useState(false);

  // Logging out state
  const [logoutLoading, setLogoutLoading] = useState(false);

  const displayName = user?.name || 'Friend';
  const displayEmail = user?.email || 'member@ourcircle.app';

  const handleLogout = () => {
    Alert.alert(
      'Sign Out of Our Circle?',
      'You will be returned to the Welcome screen. Your session will be securely revoked.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign Out',
          style: 'destructive',
          onPress: async () => {
            setLogoutLoading(true);
            try {
              await logout();
              // NavigationGuard automatically redirects to login
            } catch (err) {
              Alert.alert('Sign Out Error', err.message);
            } finally {
              setLogoutLoading(false);
            }
          },
        },
      ]
    );
  };

  const handleChangePassword = async () => {
    setPasswordError('');
    setPasswordSuccess('');

    if (!currentPassword || !newPassword) {
      setPasswordError('Please fill in both current and new passwords.');
      return;
    }

    if (newPassword.length < 8) {
      setPasswordError('New password must be at least 8 characters long.');
      return;
    }

    if (currentPassword === newPassword) {
      setPasswordError('New password must be different from current password.');
      return;
    }

    setPasswordLoading(true);

    try {
      await changePassword(currentPassword, newPassword);
      setPasswordSuccess('Password changed successfully! Fresh session tokens issued.');
      setCurrentPassword('');
      setNewPassword('');
      setTimeout(() => {
        setShowPasswordModal(false);
        setPasswordSuccess('');
      }, 1200);
    } catch (err) {
      setPasswordError(err.message || 'Failed to change password.');
    } finally {
      setPasswordLoading(false);
    }
  };

  return (
    <ScreenContainer scrollable={true}>
      <View className="py-2">
        {/* Header */}
        <View className="pt-2 pb-3 border-b border-border/50 mb-4">
          <AppText variant="caption" className="text-primary font-bold uppercase tracking-wider text-[11px]">
            Circle Profile
          </AppText>
          <AppText variant="h1" className="text-2xl font-bold text-text-primary">
            Settings & Account
          </AppText>
        </View>

        {/* User Card with Real User Information */}
        <Card variant="elevated" className="p-5 items-center mb-6">
          <View className="relative mb-3">
            <Avatar
              name={displayName}
              size="xl"
              showBadge
              badgeColor="green"
              className="border-4 border-primary/20"
            />
          </View>

          <AppText variant="h2" className="text-xl font-bold text-text-primary text-center">
            {displayName}
          </AppText>
          <AppText variant="caption" className="text-text-secondary text-xs mt-0.5 text-center">
            {displayEmail}
          </AppText>

          <View className="flex-row items-center mt-2.5 px-3 py-1 rounded-full bg-primary-subtle border border-primary/20">
            <Sparkles size={12} color={colors.primary.DEFAULT} />
            <AppText variant="caption" className="text-primary font-bold text-[10px] ml-1.5">
              Verified Circle Member
            </AppText>
          </View>
        </Card>

        {/* Account & Security Section */}
        <View className="mb-6">
          <SectionHeader
            title="Account & Security"
            subtitle="Credentials and privacy"
          />

          <Card variant="elevated" className="p-0 overflow-hidden">
            {/* Change Password */}
            <TouchableOpacity
              onPress={() => {
                setPasswordError('');
                setPasswordSuccess('');
                setShowPasswordModal(true);
              }}
              className="flex-row items-center justify-between p-4 border-b border-border/40"
              activeOpacity={0.7}
            >
              <View className="flex-row items-center flex-1">
                <View className="w-9 h-9 rounded-xl bg-primary-subtle items-center justify-center mr-3">
                  <KeyRound size={18} color={colors.primary.DEFAULT} />
                </View>
                <View className="flex-1">
                  <AppText variant="bodyMedium" className="text-sm font-semibold">
                    Change Password
                  </AppText>
                  <AppText variant="caption" className="text-[11px] text-text-muted">
                    Update your account password
                  </AppText>
                </View>
              </View>
              <ChevronRight size={18} color={colors.text.secondary} />
            </TouchableOpacity>

            {/* Privacy Settings */}
            <View className="flex-row items-center justify-between p-4">
              <View className="flex-row items-center flex-1">
                <View className="w-9 h-9 rounded-xl bg-accent-green-subtle items-center justify-center mr-3">
                  <Shield size={18} color={colors.accent.green} />
                </View>
                <View className="flex-1">
                  <AppText variant="bodyMedium" className="text-sm font-semibold">
                    Circle Privacy
                  </AppText>
                  <AppText variant="caption" className="text-[11px] text-text-muted">
                    Strictly 4 members • Zero outsiders
                  </AppText>
                </View>
              </View>
              <View className="px-2 py-0.5 rounded-full bg-accent-green/20">
                <AppText variant="caption" className="text-accent-green font-bold text-[10px]">
                  Encrypted
                </AppText>
              </View>
            </View>
          </Card>
        </View>

        {/* Notification Preferences */}
        <View className="mb-6">
          <SectionHeader
            title="Notification Preferences"
            subtitle="Control alerts from the circle"
          />

          <Card variant="elevated" className="p-0 overflow-hidden">
            {/* Master Push Notifications */}
            <View className="flex-row items-center justify-between p-4 border-b border-border/40">
              <View className="flex-row items-center flex-1 mr-3">
                <View className="w-9 h-9 rounded-xl bg-secondary-subtle items-center justify-center mr-3">
                  <Bell size={18} color={colors.secondary.DEFAULT} />
                </View>
                <View className="flex-1">
                  <AppText variant="bodyMedium" className="text-sm font-semibold">
                    Push Notifications
                  </AppText>
                  <AppText variant="caption" className="text-[11px] text-text-muted">
                    Master alert switch for this device
                  </AppText>
                </View>
              </View>
              <Switch
                value={pushEnabled}
                onValueChange={handleTogglePush}
                trackColor={{ false: '#E9E5F0', true: colors.primary.DEFAULT }}
                thumbColor="#FFFFFF"
              />
            </View>

            {/* Chat Push */}
            <View className="flex-row items-center justify-between p-4 border-b border-border/40">
              <View className="flex-row items-center flex-1 mr-3">
                <View className="w-9 h-9 rounded-xl bg-primary-subtle items-center justify-center mr-3">
                  <MessageCircle size={18} color={colors.primary.DEFAULT} />
                </View>
                <View className="flex-1">
                  <AppText variant="bodyMedium" className="text-sm font-semibold">
                    Chat Messages
                  </AppText>
                  <AppText variant="caption" className="text-[11px] text-text-muted">
                    Alerts for new messages and photos in chat
                  </AppText>
                </View>
              </View>
              <Switch
                value={chatPush}
                onValueChange={handleToggleChat}
                disabled={!pushEnabled}
                trackColor={{ false: '#E9E5F0', true: colors.primary.DEFAULT }}
                thumbColor="#FFFFFF"
              />
            </View>

            {/* Gallery Push */}
            <View className="flex-row items-center justify-between p-4">
              <View className="flex-row items-center flex-1 mr-3">
                <View className="w-9 h-9 rounded-xl bg-accent-green-subtle items-center justify-center mr-3">
                  <Images size={18} color={colors.accent.green} />
                </View>
                <View className="flex-1">
                  <AppText variant="bodyMedium" className="text-sm font-semibold">
                    Gallery & Albums
                  </AppText>
                  <AppText variant="caption" className="text-[11px] text-text-muted">
                    Alerts for new albums, uploads & updates
                  </AppText>
                </View>
              </View>
              <Switch
                value={galleryPush}
                onValueChange={handleToggleGallery}
                disabled={!pushEnabled}
                trackColor={{ false: '#E9E5F0', true: colors.accent.green }}
                thumbColor="#FFFFFF"
              />
            </View>
          </Card>
        </View>

        {/* App Info & Logout */}
        <View className="gap-y-3 mb-8">
          <View className="p-3 bg-surface rounded-2xl border border-border items-center">
            <AppText variant="caption" className="text-text-muted text-xs">
              Our Circle • Version 1.0.0
            </AppText>
            <AppText variant="caption" className="text-text-muted text-[10px] mt-0.5">
              Secure Private Space
            </AppText>
          </View>

          <Button
            title="Sign Out of Circle"
            variant="outlineSecondary"
            size="lg"
            loading={logoutLoading}
            onPress={handleLogout}
            leftIcon={<LogOut size={18} color={colors.secondary.DEFAULT} />}
          />
        </View>
      </View>

      {/* Change Password Modal */}
      <Modal
        visible={showPasswordModal}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setShowPasswordModal(false)}
      >
        <View className="flex-1 bg-black/50 justify-end">
          <View className="bg-surface rounded-t-3xl p-6">
            <View className="flex-row items-center justify-between pb-3 border-b border-border/50 mb-4">
              <AppText variant="h2" className="text-xl font-bold">
                Change Password
              </AppText>
              <TouchableOpacity onPress={() => setShowPasswordModal(false)}>
                <X size={20} color={colors.text.secondary} />
              </TouchableOpacity>
            </View>

            {passwordError ? (
              <View className="p-3.5 rounded-2xl bg-secondary-subtle border border-secondary/30 mb-4">
                <AppText variant="caption" className="text-secondary font-medium">
                  ⚠️ {passwordError}
                </AppText>
              </View>
            ) : null}

            {passwordSuccess ? (
              <View className="p-3.5 rounded-2xl bg-accent-green-subtle border border-accent-green/30 mb-4">
                <AppText variant="caption" className="text-accent-green font-medium">
                  ✓ {passwordSuccess}
                </AppText>
              </View>
            ) : null}

            <View className="gap-y-3 mb-6">
              <Input
                label="Current Password"
                placeholder="Enter your current password"
                value={currentPassword}
                onChangeText={(text) => {
                  setCurrentPassword(text);
                  if (passwordError) setPasswordError('');
                }}
                secureTextEntry={true}
              />
              <Input
                label="New Password"
                placeholder="Min 8 characters (different from old)"
                value={newPassword}
                onChangeText={(text) => {
                  setNewPassword(text);
                  if (passwordError) setPasswordError('');
                }}
                secureTextEntry={true}
              />
            </View>

            <Button
              title="Update Password"
              variant="primary"
              size="lg"
              loading={passwordLoading}
              onPress={handleChangePassword}
            />
          </View>
        </View>
      </Modal>
    </ScreenContainer>
  );
}
