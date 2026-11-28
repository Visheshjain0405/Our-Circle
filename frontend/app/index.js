import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';

import {
  ScreenContainer,
  AppText,
  Button,
  Card,
  Avatar,
} from '../src/components';

export default function WelcomeScreen() {
  const router = useRouter();

  // The 4 circle members
  const friends = [
    { name: 'Alex Rivera', role: 'Organizer', status: 'green' },
    { name: 'Sam Chen', role: 'Photographer', status: 'yellow' },
    { name: 'Jordan Taylor', role: 'Foodie', status: 'secondary' },
    { name: 'Maya Patel', role: 'DJ', status: 'primary' },
  ];

  // The 4 core circle features
  const features = [
    {
      id: 'chat',
      title: 'Group Chat',
      description: 'Private messages, audio notes, and daily moments for just the four of us.',
      icon: '💬',
      bgClass: 'bg-primary-subtle',
      borderClass: 'border-primary/20',
    },
    {
      id: 'trips',
      title: 'Trips',
      description: 'Plan weekend getaways, cabin stays, shared itineraries, and countdowns.',
      icon: '🏕️',
      bgClass: 'bg-accent-yellow-subtle',
      borderClass: 'border-accent-yellow/20',
    },
    {
      id: 'gallery',
      title: 'Circle Gallery',
      description: 'Full-resolution albums, private vaults, and real-time photo synchronization.',
      icon: '🖼️',
      bgClass: 'bg-accent-green-subtle',
      borderClass: 'border-accent-green/20',
    },
    {
      id: 'memories',
      title: 'Memories',
      description: 'A private shared vault for our favorite photos, milestones, and inside jokes.',
      icon: '📸',
      bgClass: 'bg-secondary-subtle',
      borderClass: 'border-secondary/20',
    },
  ];

  return (
    <ScreenContainer scrollable={true}>
      <View className="py-4">
        {/* Top Bar with quick Log In shortcut */}
        <View className="flex-row items-center justify-between w-full px-1 mb-2">
          <View className="px-3 py-1 rounded-full bg-primary-subtle border border-primary/20">
            <AppText variant="caption" className="text-primary font-bold uppercase tracking-wider text-[11px]">
              Private 4-Friend Space
            </AppText>
          </View>

          <TouchableOpacity
            onPress={() => router.push('/login')}
            activeOpacity={0.7}
            className="py-1.5 px-3.5 rounded-full bg-surface border border-border shadow-sm flex-row items-center"
          >
            <AppText variant="caption" className="text-primary font-bold">
              Log In →
            </AppText>
          </TouchableOpacity>
        </View>

        {/* Branding & Overlapping Avatars */}
        <View className="items-center mt-2 mb-6">
          {/* 4 Overlapping Friend Avatars */}
          <View className="flex-row items-center justify-center my-2">
            {friends.map((friend, idx) => (
              <Avatar
                key={friend.name}
                name={friend.name}
                size="lg"
                showBadge
                badgeColor={friend.status}
                className={`border-4 border-white ${idx > 0 ? '-ml-4' : ''}`}
                style={{ zIndex: 4 - idx }}
              />
            ))}
          </View>

          {/* Title and Subtitle */}
          <AppText variant="h1" className="text-center text-4xl text-text-primary mt-3">
            Our Circle
          </AppText>
          <AppText variant="body" className="text-center text-text-secondary text-base mt-1.5 px-4 font-medium">
            Your little world, together.
          </AppText>
        </View>

        {/* 4 Feature Cards */}
        <View className="gap-y-3 mb-8">
          <View className="px-1">
            <AppText variant="subheading" className="text-text-muted mb-1">
              What we share
            </AppText>
          </View>

          {features.map((feature) => (
            <Card
              key={feature.id}
              variant="elevated"
              className="p-3.5 flex-row items-center"
            >
              <View
                className={`w-12 h-12 rounded-2xl items-center justify-center mr-3.5 border ${feature.bgClass} ${feature.borderClass}`}
              >
                <Text className="text-2xl">{feature.icon}</Text>
              </View>
              <View className="flex-1 pr-1">
                <AppText variant="h4" className="text-text-primary text-base">
                  {feature.title}
                </AppText>
                <AppText variant="caption" className="text-text-secondary mt-0.5 leading-4">
                  {feature.description}
                </AppText>
              </View>
            </Card>
          ))}
        </View>

        {/* Action Buttons */}
        <View className="gap-y-3 pb-6">
          <Button
            title="Log In to Our Circle"
            variant="primary"
            size="lg"
            onPress={() => router.push('/login')}
          />
          <Button
            title="Create New Account"
            variant="outline"
            size="md"
            onPress={() => router.push('/signup')}
          />
          <AppText variant="caption" className="text-center text-text-muted mt-2">
            Strictly invite-only • Exactly 4 members
          </AppText>
        </View>
      </View>
    </ScreenContainer>
  );
}
