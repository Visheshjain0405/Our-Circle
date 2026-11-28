import '../global.css';
import React, { useEffect } from 'react';
import { View, ActivityIndicator } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from '../src/context/AuthContext';
import { colors } from '../src/theme/tokens';
import { AppText } from '../src/components';
import {
  registerForPushNotificationsAsync,
  addNotificationResponseListener,
  getInitialNotificationResponseAsync,
} from '../src/services/notifications';

function NavigationGuard() {
  const { isAuthenticated, isLoading } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  // Push notification token registration and response listener
  useEffect(() => {
    if (!isAuthenticated) return;

    // Register push token with backend on physical device
    registerForPushNotificationsAsync().catch(() => {});

    // Helper to navigate safely based on notification payload
    const handleNotificationData = (data) => {
      if (!data) return;
      if (data.type === 'chat_message') {
        router.push('/(tabs)/chat');
      } else if (
        data.type === 'album_created' ||
        data.type === 'photos_added' ||
        data.type === 'album_updated'
      ) {
        router.push('/(tabs)/gallery');
      } else {
        router.push('/notifications');
      }
    };

    // Check cold-start launch notification tap (app was terminated when notification was tapped)
    getInitialNotificationResponseAsync()
      .then((data) => {
        if (data) handleNotificationData(data);
      })
      .catch(() => {});

    // Listen for notification taps while app is in background or foreground
    const unsubscribe = addNotificationResponseListener(handleNotificationData);

    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, [isAuthenticated, router]);

  useEffect(() => {
    if (isLoading) return;

    const currentRoute = segments[0];
    const isAuthScreen = currentRoute === 'login' || currentRoute === 'signup' || currentRoute === 'index';
    const isProtectedScreen = currentRoute === '(tabs)' || currentRoute === 'notifications';

    if (!isAuthenticated && isProtectedScreen) {
      // Unauthenticated user trying to access protected screens -> redirect to login
      router.replace('/login');
    } else if (isAuthenticated && isAuthScreen) {
      // Authenticated user on login/signup/welcome -> redirect to main tabs
      router.replace('/(tabs)');
    }
  }, [isAuthenticated, isLoading, segments, router]);

  if (isLoading) {
    return (
      <View className="flex-1 bg-background items-center justify-center">
        <ActivityIndicator size="large" color={colors.primary.DEFAULT} />
        <AppText variant="caption" className="text-text-secondary mt-3 font-medium">
          Loading Our Circle...
        </AppText>
      </View>
    );
  }

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: '#F4F1FA' },
        animation: 'slide_from_right',
      }}
    >
      <Stack.Screen name="index" options={{ title: 'Welcome' }} />
      <Stack.Screen name="login" options={{ title: 'Login' }} />
      <Stack.Screen name="signup" options={{ title: 'Sign Up' }} />
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="notifications" options={{ title: 'Notifications', headerShown: false }} />
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <NavigationGuard />
      </AuthProvider>
    </SafeAreaProvider>
  );
}
