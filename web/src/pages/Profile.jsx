import React, { useState, useEffect } from 'react';
import {
  Bell,
  Lock,
  LogOut,
  Smartphone,
  CheckCircle,
  AlertCircle,
  ChevronRight,
  Shield,
  Loader2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../context/NotificationContext';
import { notificationService } from '../services/notifications';
import { authService } from '../services/auth';
import { Header } from '../components/layout/Header';
import { Avatar } from '../components/common/Avatar';
import { Button } from '../components/common/Button';
import { Input } from '../components/common/Input';

export function Profile() {
  const { user, logout } = useAuth();
  const {
    isWebPushSupported,
    isWebPushSubscribed,
    subscribeToWebPush,
    unsubscribeFromWebPush,
  } = useNotifications();

  const [preferences, setPreferences] = useState({
    pushEnabled: true,
    chatPush: true,
    galleryPush: true,
  });
  const [isUpdatingPrefs, setIsUpdatingPrefs] = useState(false);
  const [prefStatusMsg, setPrefStatusMsg] = useState('');

  // Password change state
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [passwordMsg, setPasswordMsg] = useState({ type: '', text: '' });

  // Load preferences
  useEffect(() => {
    async function loadPrefs() {
      try {
        const prefs = await notificationService.getPreferences();
        if (prefs) setPreferences(prefs);
      } catch (err) {
        console.warn('[Profile] Failed to load preferences:', err.message);
      }
    }
    loadPrefs();
  }, []);

  const handleTogglePref = async (key) => {
    const nextVal = !preferences[key];
    const newPrefs = { ...preferences, [key]: nextVal };
    setPreferences(newPrefs);
    setIsUpdatingPrefs(true);
    setPrefStatusMsg('');

    try {
      // If toggling pushEnabled ON and not yet subscribed, request permission
      if (key === 'pushEnabled' && nextVal && isWebPushSupported && !isWebPushSubscribed) {
        try {
          await subscribeToWebPush();
        } catch (pushErr) {
          setPrefStatusMsg(`Push permission note: ${pushErr.message}`);
        }
      } else if (key === 'pushEnabled' && !nextVal && isWebPushSubscribed) {
        await unsubscribeFromWebPush();
      }

      await notificationService.updatePreferences(newPrefs);
    } catch (err) {
      console.warn('[Profile] Failed to update preferences:', err.message);
      setPreferences(preferences); // revert
    } finally {
      setIsUpdatingPrefs(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPasswordMsg({ type: '', text: '' });

    if (!currentPassword || !newPassword) {
      setPasswordMsg({ type: 'error', text: 'Please fill in both password fields.' });
      return;
    }

    if (newPassword.length < 8) {
      setPasswordMsg({ type: 'error', text: 'New password must be at least 8 characters long.' });
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordMsg({ type: 'error', text: 'Passwords do not match.' });
      return;
    }

    setIsChangingPassword(true);
    try {
      await authService.changePassword({ currentPassword, newPassword });
      setPasswordMsg({ type: 'success', text: 'Password updated successfully!' });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setTimeout(() => setShowPasswordModal(false), 1500);
    } catch (err) {
      setPasswordMsg({ type: 'error', text: err.message || 'Failed to update password.' });
    } finally {
      setIsChangingPassword(false);
    }
  };

  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true;

  return (
    <div className="flex-1 flex flex-col">
      <Header title="Profile" />

      <div className="flex-1 px-4 py-4 space-y-4">
        {/* User Card */}
        <section className="bg-white rounded-3xl p-6 shadow-soft border border-circle-border-subtle/70 text-center">
          <Avatar
            name={user?.name || 'Friend'}
            src={user?.avatar}
            size="2xl"
            className="mx-auto mb-3"
          />
          <h2 className="text-lg font-bold text-circle-text-primary">{user?.name || 'Member'}</h2>
          <p className="text-xs text-circle-text-secondary mt-0.5">{user?.email}</p>

          <div className="mt-4 pt-4 border-t border-circle-border-subtle/50 flex items-center justify-center gap-2">
            <span className="w-2 h-2 rounded-full bg-circle-green" />
            <span className="text-xs font-semibold text-circle-text-primary">
              Our Circle Member (4 friends)
            </span>
          </div>
        </section>

        {/* PWA Installation Info Card */}
        <section className="bg-white rounded-3xl p-5 shadow-soft border border-circle-border-subtle/70">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-2xl bg-circle-primary-light text-circle-primary flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5" />
            </div>
            <div className="flex-1">
              <h3 className="text-sm font-bold text-circle-text-primary">App Installation</h3>
              <p className="text-xs text-circle-text-secondary mt-1 leading-relaxed">
                {isStandalone ? (
                  <span className="text-circle-green font-medium flex items-center gap-1">
                    <CheckCircle className="w-3.5 h-3.5" /> Installed as Home Screen App
                  </span>
                ) : (
                  'For push notifications on iPhone, open Safari, tap Share, and select "Add to Home Screen".'
                )}
              </p>
            </div>
          </div>
        </section>

        {/* Notification Preferences Card */}
        <section className="bg-white rounded-3xl p-5 shadow-soft border border-circle-border-subtle/70">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-circle-primary" />
              <h3 className="text-sm font-bold text-circle-text-primary">Notification Settings</h3>
            </div>
            {isUpdatingPrefs && <Loader2 className="w-4 h-4 animate-spin text-circle-primary" />}
          </div>

          {prefStatusMsg && (
            <p className="text-xs text-amber-600 bg-amber-50 p-2.5 rounded-xl mb-3 border border-amber-200">
              {prefStatusMsg}
            </p>
          )}

          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-circle-text-primary">Push Notifications</p>
                <p className="text-[11px] text-circle-text-secondary">
                  Receive alerts when friends message or post
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleTogglePref('pushEnabled')}
                className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors ${
                  preferences.pushEnabled ? 'bg-circle-primary' : 'bg-gray-300'
                }`}
              >
                <div
                  className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform ${
                    preferences.pushEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-circle-text-primary">Chat Notifications</p>
                <p className="text-[11px] text-circle-text-secondary">Alerts for new chat messages</p>
              </div>
              <button
                type="button"
                disabled={!preferences.pushEnabled}
                onClick={() => handleTogglePref('chatPush')}
                className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors ${
                  preferences.pushEnabled && preferences.chatPush ? 'bg-circle-primary' : 'bg-gray-300 opacity-60'
                }`}
              >
                <div
                  className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform ${
                    preferences.pushEnabled && preferences.chatPush ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-circle-text-primary">Gallery Notifications</p>
                <p className="text-[11px] text-circle-text-secondary">Alerts for new albums and photos</p>
              </div>
              <button
                type="button"
                disabled={!preferences.pushEnabled}
                onClick={() => handleTogglePref('galleryPush')}
                className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors ${
                  preferences.pushEnabled && preferences.galleryPush ? 'bg-circle-primary' : 'bg-gray-300 opacity-60'
                }`}
              >
                <div
                  className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform ${
                    preferences.pushEnabled && preferences.galleryPush ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>
        </section>

        {/* Security & Password */}
        <section className="bg-white rounded-3xl p-5 shadow-soft border border-circle-border-subtle/70">
          <button
            onClick={() => setShowPasswordModal(!showPasswordModal)}
            className="w-full flex items-center justify-between text-left"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-2xl bg-circle-primary-light text-circle-primary flex items-center justify-center">
                <Lock className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-circle-text-primary">Change Password</h4>
                <p className="text-[11px] text-circle-text-secondary">Update your account password</p>
              </div>
            </div>
            <ChevronRight className={`w-4 h-4 text-circle-text-secondary transition-transform ${showPasswordModal ? 'rotate-90' : ''}`} />
          </button>

          {showPasswordModal && (
            <form onSubmit={handleChangePassword} className="mt-4 pt-4 border-t border-circle-border-subtle/50 space-y-3">
              {passwordMsg.text && (
                <div
                  className={`p-3 rounded-xl text-xs font-medium flex items-center gap-2 ${
                    passwordMsg.type === 'success'
                      ? 'bg-green-50 text-green-700 border border-green-200'
                      : 'bg-red-50 text-red-600 border border-red-200'
                  }`}
                >
                  {passwordMsg.type === 'success' ? (
                    <CheckCircle className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0" />
                  )}
                  <span>{passwordMsg.text}</span>
                </div>
              )}

              <Input
                label="Current Password"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="••••••••"
                required
              />

              <Input
                label="New Password"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="At least 8 characters"
                required
              />

              <Input
                label="Confirm New Password"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter new password"
                required
              />

              <Button
                type="submit"
                variant="primary"
                size="md"
                className="w-full"
                isLoading={isChangingPassword}
              >
                Save New Password
              </Button>
            </form>
          )}
        </section>

        {/* Log Out Button */}
        <div className="pt-2">
          <Button
            onClick={logout}
            variant="danger"
            size="lg"
            className="w-full"
            icon={LogOut}
          >
            Sign Out
          </Button>
        </div>
      </div>
    </div>
  );
}
