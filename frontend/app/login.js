import React, { useState } from 'react';
import { View, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../src/context/AuthContext';
import { getApiBaseUrl } from '../src/services/api';

import {
  ScreenContainer,
  AppText,
  Button,
  Card,
  Input,
} from '../src/components';

export default function LoginScreen() {
  const router = useRouter();
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const baseUrl = getApiBaseUrl();

  const handleLogin = async () => {
    setErrorMessage('');
    setSuccessMessage('');

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMessage('Please enter both your email address and password.');
      return;
    }

    setLoading(true);

    try {
      await login(trimmedEmail, password);
      setSuccessMessage('Logged in successfully!');
      // Route transition is handled automatically by NavigationGuard in root layout
    } catch (err) {
      setErrorMessage(
        err.message || 'Login failed. Please check your credentials.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScreenContainer scrollable={true}>
      <View className="py-4">
        {/* Navigation & Header */}
        <View className="flex-row items-center justify-between pb-3">
          <TouchableOpacity
            onPress={() => router.back()}
            activeOpacity={0.7}
            className="py-1.5 px-3.5 rounded-xl bg-surface border border-border"
          >
            <AppText variant="caption" className="text-primary font-bold">
              ← Back
            </AppText>
          </TouchableOpacity>
          <AppText variant="caption" className="text-text-muted">
            API: {baseUrl}
          </AppText>
        </View>

        {/* Title */}
        <View className="mt-2 mb-6">
          <AppText variant="caption" className="text-primary font-bold uppercase tracking-wider">
            Member Access
          </AppText>
          <AppText variant="h1" className="text-text-primary mt-1 text-3xl">
            Welcome Back
          </AppText>
          <AppText variant="bodySecondary" className="mt-1">
            Enter your credentials to access your circle.
          </AppText>
        </View>

        {/* Feedback Banners */}
        {errorMessage ? (
          <View className="p-3.5 rounded-2xl bg-secondary-subtle border border-secondary/30 mb-4">
            <AppText variant="caption" className="text-secondary font-medium">
              ⚠️ {errorMessage}
            </AppText>
          </View>
        ) : null}

        {successMessage ? (
          <View className="p-3.5 rounded-2xl bg-accent-green-subtle border border-accent-green/30 mb-4">
            <AppText variant="caption" className="text-accent-green font-medium">
              ✓ {successMessage}
            </AppText>
          </View>
        ) : null}

        {/* Input Form */}
        <Card variant="elevated" className="gap-y-4 mb-6 p-4">
          <Input
            label="Email Address"
            placeholder="e.g. visheshj865@gmail.com"
            value={email}
            onChangeText={(text) => {
              setEmail(text);
              if (errorMessage) setErrorMessage('');
            }}
            keyboardType="email-address"
            autoCapitalize="none"
          />

          <Input
            label="Password"
            placeholder="Enter your password"
            value={password}
            onChangeText={(text) => {
              setPassword(text);
              if (errorMessage) setErrorMessage('');
            }}
            secureTextEntry={true}
          />
        </Card>

        {/* Action Button */}
        <View className="gap-y-3">
          <Button
            title="Log In to Our Circle"
            variant="primary"
            size="lg"
            loading={loading}
            onPress={handleLogin}
          />

          <View className="flex-row items-center justify-center my-2">
            <AppText variant="caption" className="text-text-secondary">
              Don’t have an account?{' '}
            </AppText>
            <TouchableOpacity onPress={() => router.replace('/signup')}>
              <AppText variant="caption" className="text-primary font-bold">
                Sign Up
              </AppText>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </ScreenContainer>
  );
}
