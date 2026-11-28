import React, { useState } from 'react';
import { View, TouchableOpacity, Modal } from 'react-native';
import {
  Compass,
  Plus,
  Calendar,
  MapPin,
  Users,
  Clock,
  Sparkles,
  X,
} from 'lucide-react-native';

import {
  ScreenContainer,
  AppText,
  Button,
  Card,
  Avatar,
  Input,
  EmptyState,
} from '../../src/components';
import { tripsList, circleMembers } from '../../src/data/mockData';
import { colors } from '../../src/theme/tokens';

export default function TripsScreen() {
  const [activeTab, setActiveTab] = useState('upcoming');
  const [upcoming, setUpcoming] = useState(tripsList.upcoming);
  const [past, setPast] = useState(tripsList.past);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newLocation, setNewLocation] = useState('');
  const [newDates, setNewDates] = useState('');

  const currentList = activeTab === 'upcoming' ? upcoming : past;

  const handleCreateTrip = () => {
    if (!newTitle.trim() || !newLocation.trim()) return;

    const newTrip = {
      id: `trip-${Date.now()}`,
      title: newTitle.trim(),
      location: newLocation.trim(),
      dateRange: newDates.trim() || 'TBD (Planning)',
      badge: 'Planning',
      badgeColor: colors.primary.DEFAULT,
      participants: circleMembers.map((m) => m.name),
      description: 'Newly planned circle adventure.',
      status: 'In Discussion',
    };

    setUpcoming((prev) => [newTrip, ...prev]);
    setActiveTab('upcoming');
    setNewTitle('');
    setNewLocation('');
    setNewDates('');
    setShowCreateModal(false);
  };

  return (
    <ScreenContainer scrollable={true}>
      <View className="py-2">
        {/* Header */}
        <View className="pt-2 pb-3 flex-row items-center justify-between border-b border-border/50 mb-4">
          <View>
            <AppText variant="caption" className="text-primary font-bold uppercase tracking-wider text-[11px]">
              Adventures
            </AppText>
            <AppText variant="h1" className="text-2xl font-bold text-text-primary">
              Circle Trips
            </AppText>
          </View>

          <TouchableOpacity
            onPress={() => setShowCreateModal(true)}
            activeOpacity={0.8}
            className="flex-row items-center bg-primary px-3.5 py-2 rounded-xl shadow-sm"
          >
            <Plus size={16} color="#FFFFFF" strokeWidth={2.5} />
            <AppText variant="label" className="text-white font-bold ml-1 text-xs">
              New Trip
            </AppText>
          </TouchableOpacity>
        </View>

        {/* Tab Switcher */}
        <View className="flex-row bg-surface p-1 rounded-2xl border border-border mb-5">
          <TouchableOpacity
            onPress={() => setActiveTab('upcoming')}
            className={`flex-1 py-2 rounded-xl items-center ${
              activeTab === 'upcoming' ? 'bg-primary' : 'bg-transparent'
            }`}
          >
            <AppText
              variant="label"
              className={`text-xs ${
                activeTab === 'upcoming' ? 'text-white font-bold' : 'text-text-secondary'
              }`}
            >
              Upcoming ({upcoming.length})
            </AppText>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setActiveTab('past')}
            className={`flex-1 py-2 rounded-xl items-center ${
              activeTab === 'past' ? 'bg-primary' : 'bg-transparent'
            }`}
          >
            <AppText
              variant="label"
              className={`text-xs ${
                activeTab === 'past' ? 'text-white font-bold' : 'text-text-secondary'
              }`}
            >
              Past Journeys ({past.length})
            </AppText>
          </TouchableOpacity>
        </View>

        {/* Trips List or Empty State */}
        {currentList.length > 0 ? (
          <View className="gap-y-4 mb-6">
            {currentList.map((trip) => (
              <Card key={trip.id} variant="elevated" className="overflow-hidden p-0 border border-border">
                {/* Cover Placeholder Header Banner */}
                <View className="h-28 bg-primary/15 p-4 justify-between relative">
                  <View className="flex-row items-center justify-between">
                    <View className="px-2.5 py-1 rounded-full bg-surface/90 border border-border">
                      <AppText variant="caption" className="text-primary font-bold text-[10px]">
                        {trip.badge}
                      </AppText>
                    </View>

                    <View className="px-2.5 py-1 rounded-full bg-surface/90 border border-border">
                      <AppText variant="caption" className="text-text-primary font-semibold text-[10px]">
                        {trip.status}
                      </AppText>
                    </View>
                  </View>

                  <View className="flex-row items-center justify-between">
                    <View className="w-10 h-10 rounded-xl bg-white/90 items-center justify-center border border-white">
                      <Compass size={22} color={colors.primary.DEFAULT} />
                    </View>
                    {trip.photosCount ? (
                      <View className="px-2.5 py-0.5 rounded-full bg-white/80">
                        <AppText variant="caption" className="text-[11px] font-medium text-text-secondary">
                          📸 {trip.photosCount} photos
                        </AppText>
                      </View>
                    ) : null}
                  </View>
                </View>

                {/* Card Content */}
                <View className="p-4">
                  <AppText variant="h3" className="font-bold text-text-primary text-lg mb-1">
                    {trip.title}
                  </AppText>

                  <View className="flex-row items-center gap-x-3 mb-2">
                    <View className="flex-row items-center">
                      <MapPin size={13} color={colors.text.secondary} />
                      <AppText variant="caption" className="ml-1 text-xs text-text-secondary font-medium">
                        {trip.location}
                      </AppText>
                    </View>

                    <View className="flex-row items-center">
                      <Calendar size={13} color={colors.text.secondary} />
                      <AppText variant="caption" className="ml-1 text-xs text-text-secondary font-medium">
                        {trip.dateRange}
                      </AppText>
                    </View>
                  </View>

                  <AppText variant="caption" className="text-text-secondary text-xs leading-4 mb-4">
                    {trip.description}
                  </AppText>

                  {/* Footer Crew */}
                  <View className="pt-3 border-t border-border/50 flex-row items-center justify-between">
                    <View className="flex-row items-center">
                      <AppText variant="caption" className="text-[11px] text-text-muted mr-2">
                        Crew ({trip.participants.length}):
                      </AppText>
                      <View className="flex-row -space-x-2">
                        {trip.participants.map((name, idx) => (
                          <Avatar
                            key={name}
                            name={name}
                            size="xs"
                            className={`border border-white ${idx > 0 ? '-ml-2' : ''}`}
                          />
                        ))}
                      </View>
                    </View>

                    <AppText variant="caption" className="text-primary font-bold text-xs">
                      View Itinerary →
                    </AppText>
                  </View>
                </View>
              </Card>
            ))}
          </View>
        ) : (
          <EmptyState
            icon={<Compass size={24} color={colors.primary.DEFAULT} />}
            title={activeTab === 'upcoming' ? 'No Upcoming Trips' : 'No Past Journeys'}
            description={
              activeTab === 'upcoming'
                ? 'Ready to make memories? Start brainstorming your next weekend getaway together.'
                : 'Completed adventures will be chronicled here.'
            }
            actionTitle={activeTab === 'upcoming' ? 'Plan a Getaway' : undefined}
            onAction={activeTab === 'upcoming' ? () => setShowCreateModal(true) : undefined}
          />
        )}
      </View>

      {/* Create Trip Modal */}
      <Modal
        visible={showCreateModal}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setShowCreateModal(false)}
      >
        <View className="flex-1 bg-black/50 justify-end">
          <View className="bg-surface rounded-t-3xl p-6">
            <View className="flex-row items-center justify-between pb-3 border-b border-border/50 mb-4">
              <AppText variant="h2" className="text-xl font-bold">
                Plan a New Trip
              </AppText>
              <TouchableOpacity onPress={() => setShowCreateModal(false)}>
                <X size={20} color={colors.text.secondary} />
              </TouchableOpacity>
            </View>

            <View className="gap-y-3 mb-6">
              <Input
                label="Trip Title"
                placeholder="e.g. Banff Hot Springs Retreat"
                value={newTitle}
                onChangeText={setNewTitle}
              />
              <Input
                label="Destination"
                placeholder="e.g. Banff, Alberta"
                value={newLocation}
                onChangeText={setNewLocation}
              />
              <Input
                label="Target Dates"
                placeholder="e.g. Jan 20 - Jan 24, 2027"
                value={newDates}
                onChangeText={setNewDates}
              />
            </View>

            <Button
              title="Add to Circle Trips"
              variant="primary"
              size="lg"
              onPress={handleCreateTrip}
            />
          </View>
        </View>
      </Modal>
    </ScreenContainer>
  );
}
