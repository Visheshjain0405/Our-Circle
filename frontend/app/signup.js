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

export default function SignupScreen() {
  const router = useRouter();
  const { signup } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const baseUrl = getApiBaseUrl();

  const handleSignup = async () => {
    setErrorMessage('');
    setSuccessMessage('');

    if (!name.trim()) {
      setErrorMessage('Please enter your full name.');
      return;
    }
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMessage('Please enter both your email address and password.');
      return;
    }
    if (password.length < 8) {
      setErrorMessage('Password must be at least 8 characters long.');
      return;
    }

    setLoading(true);

    try {
      await signup(name.trim(), trimmedEmail, password);
      setSuccessMessage('Account created! Entering Our Circle...');
      // Route transition is handled automatically by NavigationGuard in root layout
    } catch (err) {
      setErrorMessage(
        err.message || 'Unable to create account. Please try again.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScreenContainer scrollable={true}>
      <View className="py-4">
        {/* Header */}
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
            Join The Circle
          </AppText>
          <AppText variant="h1" className="text-text-primary mt-1 text-3xl">
            Create Account
          </AppText>
          <AppText variant="bodySecondary" className="mt-1">
            Join your friends in a private, encrypted space.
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

        {/* Form */}
        <Card variant="elevated" className="gap-y-4 mb-6 p-4">
          <Input
            label="Full Name"
            placeholder="e.g. Vishesh Jain"
            value={name}
            onChangeText={(text) => {
              setName(text);
              if (errorMessage) setErrorMessage('');
            }}
            autoCapitalize="words"
          />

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
            placeholder="Min 8 characters"
            value={password}
            onChangeText={(text) => {
              setPassword(text);
              if (errorMessage) setErrorMessage('');
            }}
            secureTextEntry={true}
          />
        </Card>

        {/* Actions */}
        <View className="gap-y-3">
          <Button
            title="Create Circle Account"
            variant="primary"
            size="lg"
            loading={loading}
            onPress={handleSignup}
          />

          <View className="flex-row items-center justify-center my-2">
            <AppText variant="caption" className="text-text-secondary">
              Already have an account?{' '}
            </AppText>
            <TouchableOpacity onPress={() => router.replace('/login')}>
              <AppText variant="caption" className="text-primary font-bold">
                Log In
              </AppText>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </ScreenContainer>
  );
}
