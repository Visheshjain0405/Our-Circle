import React, { useState, useEffect, useCallback } from 'react';
import { View, Image, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native';
import { AlertCircle, RefreshCw } from 'lucide-react-native';
import { AppText } from './AppText';
import { mediaService } from '../services/mediaService';
import { colors } from '../theme/tokens';

export function ChatMessageImage({
  attachment,
  conversationId,
  isMe = false,
  onPress,
}) {
  const [downloadUrl, setDownloadUrl] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);

  const objectKey = attachment?.objectKey || attachment?.key;

  // Calculate proportional dimensions while keeping bubbles constrained
  const rawWidth = attachment?.width || 800;
  const rawHeight = attachment?.height || 600;
  const rawRatio = rawWidth / rawHeight;
  const clampedRatio = Math.max(0.65, Math.min(1.75, rawRatio));

  const displayWidth = 220;
  const displayHeight = Math.round(displayWidth / clampedRatio);

  const fetchUrl = useCallback(async (forceRefresh = false) => {
    if (!objectKey || !conversationId) return;

    if (forceRefresh) {
      mediaService.invalidateDownloadUrl(objectKey);
    }

    setIsLoading(true);
    setHasError(false);

    try {
      const url = await mediaService.getAttachmentDownloadUrl(conversationId, objectKey);
      setDownloadUrl(url);
    } catch (err) {
      console.warn('[ChatMessageImage] Failed to get download URL:', err.message);
      setHasError(true);
    } finally {
      setIsLoading(false);
    }
  }, [conversationId, objectKey]);

  useEffect(() => {
    fetchUrl(false);
  }, [fetchUrl]);

  const handleImageError = () => {
    console.warn('[ChatMessageImage] Image failed to render or URL expired.');
    setHasError(true);
    mediaService.invalidateDownloadUrl(objectKey);
  };

  const handleRetry = () => {
    fetchUrl(true);
  };

  if (hasError) {
    return (
      <View
        style={[styles.container, { width: displayWidth, height: 120 }]}
        className={`items-center justify-center rounded-xl p-3 ${
          isMe ? 'bg-primary-dark/40' : 'bg-surface border border-border'
        }`}
      >
        <AlertCircle size={22} color={isMe ? '#FFFFFF' : '#EF4444'} />
        <AppText
          variant="caption"
          className={`text-xs mt-1 text-center font-medium ${
            isMe ? 'text-white/90' : 'text-text-secondary'
          }`}
        >
          Failed to load image
        </AppText>
        <TouchableOpacity
          onPress={handleRetry}
          className={`flex-row items-center mt-2 px-3 py-1 rounded-lg ${
            isMe ? 'bg-white/20' : 'bg-primary/10'
          }`}
        >
          <RefreshCw size={12} color={isMe ? '#FFFFFF' : colors.primary.DEFAULT} />
          <AppText
            variant="caption"
            className={`text-[11px] font-semibold ml-1.5 ${
              isMe ? 'text-white' : 'text-primary'
            }`}
          >
            Retry
          </AppText>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <TouchableOpacity
      activeOpacity={0.9}
      onPress={() => downloadUrl && onPress && onPress(downloadUrl)}
      disabled={!downloadUrl || isLoading}
      style={[styles.container, { width: displayWidth, height: displayHeight }]}
      className="rounded-xl overflow-hidden mb-1"
    >
      {/* Loading Placeholder */}
      {isLoading && (
        <View
          style={[styles.loadingOverlay, { width: displayWidth, height: displayHeight }]}
          className={`items-center justify-center ${
            isMe ? 'bg-white/10' : 'bg-black/5'
          }`}
        >
          <ActivityIndicator
            size="small"
            color={isMe ? '#FFFFFF' : colors.primary.DEFAULT}
          />
        </View>
      )}

      {/* Actual Image */}
      {downloadUrl && (
        <Image
          source={{ uri: downloadUrl }}
          style={{ width: displayWidth, height: displayHeight }}
          resizeMode="cover"
          onLoadStart={() => setIsLoading(true)}
          onLoadEnd={() => setIsLoading(false)}
          onError={handleImageError}
        />
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: 12,
    overflow: 'hidden',
  },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    zIndex: 1,
  },
});
