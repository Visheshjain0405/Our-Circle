import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  TouchableOpacity,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  FlatList,
  ActivityIndicator,
  Modal,
  Alert,
  AppState,
  Image,
} from 'react-native';
import {
  MessageCircle,
  Send,
  Sparkles,
  Users,
  Check,
  CheckCheck,
  Edit2,
  Trash2,
  X,
  RefreshCw,
  AlertCircle,
  MoreVertical,
  Image as ImageIcon,
} from 'lucide-react-native';

import {
  ScreenContainer,
  AppText,
  Card,
  Avatar,
  EmptyState,
  Button,
  ChatMessageImage,
} from '../../src/components';
import { useAuth } from '../../src/context/AuthContext';
import { chatApi } from '../../src/services/api';
import { socketService } from '../../src/services/socket';
import { mediaService } from '../../src/services/mediaService';
import { colors } from '../../src/theme/tokens';

function formatMessageTime(dateString) {
  if (!dateString) return '';
  const d = new Date(dateString);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export default function ChatScreen() {
  const { user } = useAuth();

  // Conversation & Message State
  const [conversation, setConversation] = useState(null);
  const [messages, setMessages] = useState([]);
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState(null);

  // Image Attachment & Upload State
  const [selectedImage, setSelectedImage] = useState(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [fullScreenImage, setFullScreenImage] = useState(null);

  // Real-time Presence & Typing State
  const [onlineUserIds, setOnlineUserIds] = useState([]);
  const [typingUsers, setTypingUsers] = useState(new Map()); // userId -> name
  const typingTimeoutRef = useRef(null);

  // Message Editing & Action State
  const [selectedMessage, setSelectedMessage] = useState(null);
  const [isEditing, setIsEditing] = useState(false);
  const [editingText, setEditingText] = useState('');
  const [actionModalVisible, setActionModalVisible] = useState(false);

  const flatListRef = useRef(null);

  // ----------------------------------------------------
  // 1. Fetch Conversation & Initial Message History
  // ----------------------------------------------------
  const loadChatData = useCallback(async () => {
    setIsLoading(true);
    setError(null);

    try {
      // 1. Fetch circle group conversation
      const convRes = await chatApi.getConversation();
      const convData = convRes.data;

      if (!convData || !convData._id) {
        throw new Error('No active circle conversation found.');
      }

      setConversation(convData);

      // 2. Fetch latest messages (default 30)
      const msgRes = await chatApi.getMessages({
        conversationId: convData._id,
        limit: 30,
      });

      const msgList = Array.isArray(msgRes.data) ? msgRes.data : [];
      setMessages(msgList);
      setHasMore(msgRes.pagination?.hasMore || false);
      setNextCursor(msgRes.pagination?.nextCursor || null);

      // 3. Connect Socket and Join Room
      await socketService.connect();
      await socketService.joinConversation(convData._id);

      // 4. Query initial online members
      const onlineIds = await socketService.getOnlineUsers();
      if (Array.isArray(onlineIds)) {
        setOnlineUserIds(onlineIds);
      }

      // Mark unread messages as read
      msgList.forEach((m) => {
        const isFromOther =
          m.senderId?._id?.toString() !== user?._id?.toString() &&
          m.senderId?.toString() !== user?._id?.toString();
        const notReadYet = !m.readBy?.some(
          (r) => r.userId?.toString() === user?._id?.toString()
        );
        if (isFromOther && notReadYet && !m.deletedAt) {
          socketService.markRead(m._id);
        }
      });
    } catch (err) {
      console.warn('Failed to load chat data:', err.message);
      setError(err.message || 'Failed to load conversation.');
    } finally {
      setIsLoading(false);
    }
  }, [user?._id]);

  useEffect(() => {
    loadChatData();
  }, [loadChatData]);

  // ----------------------------------------------------
  // 2. AppState Lifecycle & Foreground Reconnection
  // ----------------------------------------------------
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState === 'active') {
        socketService.connect().catch(() => {});
        if (conversation?._id) {
          socketService.joinConversation(conversation._id);
        }
      }
    });

    return () => {
      subscription.remove();
    };
  }, [conversation?._id]);

  // ----------------------------------------------------
  // 3. Real-Time Socket Event Listeners
  // ----------------------------------------------------
  useEffect(() => {
    if (!conversation?._id) return;

    // A. New Incoming Message
    const unsubscribeNewMessage = socketService.on('new_message', (newMsg) => {
      setMessages((prev) => {
        // Prevent duplicates
        if (prev.some((m) => m._id === newMsg._id || (newMsg.clientMsgId && m.clientMsgId === newMsg.clientMsgId))) {
          return prev.map((m) =>
            m.clientMsgId === newMsg.clientMsgId ? newMsg : m
          );
        }
        return [...prev, newMsg];
      });

      // Auto-mark read if sent by someone else
      const isFromOther =
        newMsg.senderId?._id?.toString() !== user?._id?.toString() &&
        newMsg.senderId?.toString() !== user?._id?.toString();

      if (isFromOther) {
        socketService.markRead(newMsg._id);
      }

      // Auto-scroll to bottom
      setTimeout(() => {
        flatListRef.current?.scrollToEnd({ animated: true });
      }, 100);
    });

    // B. Message Updated (Edited)
    const unsubscribeMessageUpdated = socketService.on('message_updated', (updatedMsg) => {
      setMessages((prev) =>
        prev.map((m) => (m._id === updatedMsg._id ? updatedMsg : m))
      );
    });

    // C. Message Deleted (Soft Delete)
    const unsubscribeMessageDeleted = socketService.on('message_deleted', (payload) => {
      setMessages((prev) =>
        prev.map((m) =>
          m._id === payload.messageId
            ? { ...m, deletedAt: payload.deletedAt, text: null, attachments: [] }
            : m
        )
      );
    });

    // D. Read Receipt Updates
    const unsubscribeMessageRead = socketService.on('message_read', (readData) => {
      setMessages((prev) =>
        prev.map((m) => {
          if (m._id === readData.messageId) {
            const alreadyIn = m.readBy?.some(
              (r) => r.userId?.toString() === readData.reader?._id?.toString()
            );
            if (!alreadyIn) {
              const updatedReadBy = [
                ...(m.readBy || []),
                { userId: readData.reader?._id, readAt: readData.readAt },
              ];
              return { ...m, readBy: updatedReadBy };
            }
          }
          return m;
        })
      );
    });

    // E. Typing Start
    const unsubscribeTypingStart = socketService.on('typing_start', (data) => {
      if (data.user?._id && data.user._id.toString() !== user?._id?.toString()) {
        setTypingUsers((prev) => {
          const updated = new Map(prev);
          updated.set(data.user._id.toString(), data.user.name || 'Friend');
          return updated;
        });
      }
    });

    // F. Typing Stop
    const unsubscribeTypingStop = socketService.on('typing_stop', (data) => {
      if (data.user?._id) {
        setTypingUsers((prev) => {
          const updated = new Map(prev);
          updated.delete(data.user._id.toString());
          return updated;
        });
      }
    });

    // G. Presence: User Online
    const unsubscribeUserOnline = socketService.on('user_online', (data) => {
      if (data.userId) {
        setOnlineUserIds((prev) =>
          prev.includes(data.userId) ? prev : [...prev, data.userId]
        );
      }
    });

    // H. Presence: User Offline
    const unsubscribeUserOffline = socketService.on('user_offline', (data) => {
      if (data.userId) {
        setOnlineUserIds((prev) => prev.filter((id) => id !== data.userId));
      }
    });

    return () => {
      unsubscribeNewMessage();
      unsubscribeMessageUpdated();
      unsubscribeMessageDeleted();
      unsubscribeMessageRead();
      unsubscribeTypingStart();
      unsubscribeTypingStop();
      unsubscribeUserOnline();
      unsubscribeUserOffline();
    };
  }, [conversation?._id, user?._id]);

  // ----------------------------------------------------
  // 4. Cursor-Based Pagination for Older Messages
  // ----------------------------------------------------
  const handleLoadOlderMessages = async () => {
    if (!hasMore || !nextCursor || isLoadingOlder || !conversation?._id) return;

    setIsLoadingOlder(true);
    try {
      const res = await chatApi.getMessages({
        conversationId: conversation._id,
        limit: 30,
        cursor: nextCursor,
      });

      const olderMessages = Array.isArray(res.data) ? res.data : [];
      if (olderMessages.length > 0) {
        setMessages((prev) => {
          const existingIds = new Set(prev.map((m) => m._id));
          const filtered = olderMessages.filter((m) => !existingIds.has(m._id));
          return [...filtered, ...prev];
        });
      }

      setHasMore(res.pagination?.hasMore || false);
      setNextCursor(res.pagination?.nextCursor || null);
    } catch (err) {
      console.warn('Failed to load older messages:', err);
    } finally {
      setIsLoadingOlder(false);
    }
  };

  // ----------------------------------------------------
  // 5. Image Picker & Message Handlers
  // ----------------------------------------------------
  const handlePickImage = async () => {
    if (isUploading || isSending) return;
    const asset = await mediaService.pickImage();
    if (asset) {
      setSelectedImage(asset);
      setUploadProgress(0);
    }
  };

  const handleCancelSelectedImage = () => {
    if (isUploading) return;
    setSelectedImage(null);
    setUploadProgress(0);
  };

  const handleSend = async () => {
    const textToSend = inputText.trim();
    if ((!textToSend && !selectedImage) || !conversation?._id || isSending || isUploading) return;

    setIsSending(true);

    // Stop typing indicator on send
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }
    socketService.stopTyping(conversation._id);

    // Unique clientMsgId for idempotency and delivery confirmation
    const clientMsgId = `msg-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;

    try {
      let sentMessage;

      if (selectedImage) {
        setIsUploading(true);
        setUploadProgress(0);

        // 1. Direct upload to Backblaze B2 via presigned PUT URL
        const uploadResult = await mediaService.uploadImageToB2({
          conversationId: conversation._id,
          asset: selectedImage,
          onProgress: (ratio) => setUploadProgress(ratio),
        });

        // 2. Format attachment metadata matching backend Message schema
        const attachment = {
          objectKey: uploadResult.objectKey,
          key: uploadResult.objectKey,
          mediaType: 'image',
          type: 'image',
          mimeType: uploadResult.mimeType,
          size: uploadResult.size,
          filename: uploadResult.filename,
          width: uploadResult.width,
          height: uploadResult.height,
        };

        // 3. Send image message via Socket.IO with REST fallback
        try {
          sentMessage = await socketService.sendMessage({
            conversationId: conversation._id,
            type: 'image',
            text: textToSend || null,
            attachments: [attachment],
            clientMsgId,
          });
        } catch (socketErr) {
          const restRes = await chatApi.sendMessage({
            conversationId: conversation._id,
            type: 'image',
            text: textToSend || null,
            attachments: [attachment],
          });
          sentMessage = restRes.data;
        }

        // Clear preview after successful upload and send
        setSelectedImage(null);
        setUploadProgress(0);
      } else {
        // Standard text message
        try {
          sentMessage = await socketService.sendMessage({
            conversationId: conversation._id,
            type: 'text',
            text: textToSend,
            clientMsgId,
          });
        } catch (socketErr) {
          const restRes = await chatApi.sendMessage({
            conversationId: conversation._id,
            type: 'text',
            text: textToSend,
          });
          sentMessage = restRes.data;
        }
      }

      setInputText('');

      if (sentMessage) {
        setMessages((prev) => {
          if (prev.some((m) => m._id === sentMessage._id || (m.clientMsgId && m.clientMsgId === sentMessage.clientMsgId))) {
            return prev;
          }
          return [...prev, sentMessage];
        });

        setTimeout(() => {
          flatListRef.current?.scrollToEnd({ animated: true });
        }, 100);
      }
    } catch (err) {
      console.warn('[ChatScreen] Send failed:', err.message);
      Alert.alert('Send Failed', err.message || 'Unable to send message.');
    } finally {
      setIsSending(false);
      setIsUploading(false);
    }
  };

  // ----------------------------------------------------
  // 6. Typing Event Triggers
  // ----------------------------------------------------
  const handleInputChange = (text) => {
    setInputText(text);

    if (!conversation?._id) return;

    if (text.trim().length > 0) {
      socketService.startTyping(conversation._id);

      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }

      // Auto stop typing indicator after 2.5s of inactivity
      typingTimeoutRef.current = setTimeout(() => {
        socketService.stopTyping(conversation._id);
      }, 2500);
    } else {
      socketService.stopTyping(conversation._id);
    }
  };

  // ----------------------------------------------------
  // 7. Message Edit & Delete Actions
  // ----------------------------------------------------
  const handleOpenMessageActions = (msg) => {
    const isMe =
      msg.senderId?._id?.toString() === user?._id?.toString() ||
      msg.senderId?.toString() === user?._id?.toString();

    if (!isMe || msg.deletedAt) return;

    setSelectedMessage(msg);
    setActionModalVisible(true);
  };

  const handleStartEdit = () => {
    if (!selectedMessage) return;
    setActionModalVisible(false);
    setIsEditing(true);
    setEditingText(selectedMessage.text || '');
  };

  const handleSaveEdit = async () => {
    if (!selectedMessage || !editingText.trim()) return;

    try {
      const updated = await socketService.editMessage(
        selectedMessage._id,
        editingText.trim()
      );

      setMessages((prev) =>
        prev.map((m) => (m._id === selectedMessage._id ? updated : m))
      );

      setIsEditing(false);
      setSelectedMessage(null);
      setEditingText('');
    } catch (err) {
      Alert.alert('Edit Failed', err.message || 'Unable to update message.');
    }
  };

  const handleDeleteMessage = () => {
    if (!selectedMessage) return;
    setActionModalVisible(false);

    Alert.alert(
      'Delete Message',
      'Are you sure you want to delete this message from Our Circle?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              const result = await socketService.deleteMessage(selectedMessage._id);
              setMessages((prev) =>
                prev.map((m) =>
                  m._id === selectedMessage._id
                    ? { ...m, deletedAt: result.deletedAt, text: null, attachments: [] }
                    : m
                )
              );
              setSelectedMessage(null);
            } catch (err) {
              Alert.alert('Delete Failed', err.message || 'Unable to delete message.');
            }
          },
        },
      ]
    );
  };

  // ----------------------------------------------------
  // 8. Render Message Item
  // ----------------------------------------------------
  const renderMessageItem = ({ item: msg }) => {
    const isMe =
      msg.senderId?._id?.toString() === user?._id?.toString() ||
      msg.senderId?.toString() === user?._id?.toString();

    const senderName = msg.senderId?.name || (isMe ? 'You' : 'Friend');
    const isDeleted = !!msg.deletedAt;
    const timeFormatted = formatMessageTime(msg.createdAt);

    // Read receipt indicator
    const readCount = Array.isArray(msg.readBy)
      ? msg.readBy.filter((r) => r.userId?.toString() !== user?._id?.toString()).length
      : 0;

    return (
      <View className={`flex-row mb-3 ${isMe ? 'justify-end' : 'justify-start'}`}>
        {!isMe && (
          <Avatar
            name={senderName}
            size="sm"
            showBadge={onlineUserIds.includes(msg.senderId?._id?.toString())}
            badgeColor="green"
            className="mr-2 mt-1"
          />
        )}

        <TouchableOpacity
          activeOpacity={isMe && !isDeleted ? 0.75 : 1}
          onLongPress={() => handleOpenMessageActions(msg)}
          className={`max-w-[78%] p-3.5 rounded-2xl ${
            isDeleted
              ? 'bg-border/40 border border-border/80'
              : isMe
              ? 'bg-primary rounded-tr-none shadow-sm'
              : 'bg-surface border border-border rounded-tl-none shadow-sm'
          }`}
        >
          {!isMe && (
            <AppText
              variant="caption"
              className="font-bold text-primary text-[11px] mb-1"
            >
              {senderName}
            </AppText>
          )}

          {isDeleted ? (
            <AppText variant="body" className="italic text-text-muted text-xs">
              This message was deleted
            </AppText>
          ) : (
            <>
              {msg.type === 'image' && msg.attachments && msg.attachments.length > 0 && (
                <ChatMessageImage
                  attachment={msg.attachments[0]}
                  conversationId={conversation?._id || msg.conversationId}
                  isMe={isMe}
                  onPress={(url) =>
                    setFullScreenImage({
                      url,
                      senderName,
                      time: timeFormatted,
                    })
                  }
                />
              )}
              {msg.text ? (
                <AppText
                  variant="body"
                  className={`text-sm leading-5 ${
                    msg.type === 'image' && msg.attachments?.length > 0 ? 'mt-1.5' : ''
                  } ${isMe ? 'text-white' : 'text-text-primary'}`}
                >
                  {msg.text}
                </AppText>
              ) : null}
            </>
          )}

          <View className="flex-row items-center justify-end mt-1 space-x-1">
            {msg.editedAt && !isDeleted && (
              <AppText
                variant="caption"
                className={`text-[9px] mr-1 ${isMe ? 'text-white/60' : 'text-text-muted'}`}
              >
                (edited)
              </AppText>
            )}

            <AppText
              variant="caption"
              className={`text-[10px] ${isMe ? 'text-white/70' : 'text-text-muted'}`}
            >
              {timeFormatted}
            </AppText>

            {isMe && !isDeleted && (
              <View className="ml-1">
                {readCount > 0 ? (
                  <CheckCheck size={13} color="#FFFFFF" />
                ) : (
                  <Check size={13} color="rgba(255,255,255,0.7)" />
                )}
              </View>
            )}
          </View>
        </TouchableOpacity>
      </View>
    );
  };

  // ----------------------------------------------------
  // Compute Members & Online Counts
  // ----------------------------------------------------
  const membersList = conversation?.members || [];
  const activeCount = membersList.filter((m) =>
    onlineUserIds.includes(m._id?.toString())
  ).length;

  const typingArray = Array.from(typingUsers.values());

  // ----------------------------------------------------
  // UI Loading and Error States
  // ----------------------------------------------------
  if (isLoading) {
    return (
      <ScreenContainer scrollable={false}>
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color={colors.primary.DEFAULT} />
          <AppText variant="caption" className="text-text-secondary mt-3 font-medium">
            Connecting to Our Circle...
          </AppText>
        </View>
      </ScreenContainer>
    );
  }

  if (error && !conversation) {
    return (
      <ScreenContainer scrollable={false}>
        <View className="flex-1 items-center justify-center px-4">
          <AlertCircle size={48} color={colors.accent.yellow} />
          <AppText variant="h3" className="font-bold text-text-primary mt-4 mb-2 text-center">
            Unable to Load Chat
          </AppText>
          <AppText variant="body" className="text-text-secondary text-sm text-center mb-6">
            {error}
          </AppText>
          <Button
            title="Retry Connection"
            onPress={loadChatData}
            variant="primary"
            icon={<RefreshCw size={16} color="#FFFFFF" />}
          />
        </View>
      </ScreenContainer>
    );
  }

  return (
    <ScreenContainer scrollable={false} className="px-0">
      <View className="flex-1">
        {/* Chat Header */}
        <View className="px-4 pt-2 pb-3 flex-row items-center justify-between border-b border-border/50 bg-background">
          <View className="flex-row items-center flex-1">
            <View className="flex-row -space-x-2 mr-3">
              {membersList.slice(0, 4).map((m, idx) => (
                <Avatar
                  key={m._id || idx}
                  name={m.name}
                  size="sm"
                  showBadge={onlineUserIds.includes(m._id?.toString())}
                  badgeColor="green"
                  className={`border border-white ${idx > 0 ? '-ml-2' : ''}`}
                />
              ))}
            </View>

            <View className="flex-1">
              <AppText variant="h3" className="font-bold text-text-primary text-base">
                {conversation?.name || 'Our Circle'}
              </AppText>
              <AppText variant="caption" className="text-accent-green font-medium text-xs">
                ● {activeCount > 0 ? `${activeCount} online now` : 'All quiet'}
              </AppText>
            </View>
          </View>

          <TouchableOpacity
            onPress={loadChatData}
            className="p-2 rounded-xl bg-surface border border-border"
          >
            <RefreshCw size={16} color={colors.text.secondary} />
          </TouchableOpacity>
        </View>

        {/* Group Conversation Info Banner */}
        <View className="px-4 py-2">
          <Card variant="primary" className="p-3 flex-row items-center justify-between">
            <View className="flex-row items-center flex-1 pr-2">
              <Sparkles size={16} color={colors.primary.DEFAULT} />
              <AppText variant="caption" className="text-primary font-medium text-xs ml-2">
                Private circle channel. Encrypted & real-time.
              </AppText>
            </View>
            <View className="px-2 py-0.5 rounded-full bg-primary/20">
              <AppText variant="caption" className="text-primary text-[10px] font-bold">
                {membersList.length} Members
              </AppText>
            </View>
          </Card>
        </View>

        {/* Messages Feed or Empty State */}
        {messages.length > 0 ? (
          <FlatList
            ref={flatListRef}
            data={messages}
            keyExtractor={(item) => item._id || item.clientMsgId || Math.random().toString()}
            renderItem={renderMessageItem}
            contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 12 }}
            onContentSizeChange={() => {
              if (!hasMore || messages.length <= 30) {
                flatListRef.current?.scrollToEnd({ animated: false });
              }
            }}
            ListHeaderComponent={
              hasMore ? (
                <View className="py-2 items-center">
                  {isLoadingOlder ? (
                    <ActivityIndicator size="small" color={colors.primary.DEFAULT} />
                  ) : (
                    <TouchableOpacity
                      onPress={handleLoadOlderMessages}
                      className="px-3 py-1.5 rounded-full bg-surface border border-border"
                    >
                      <AppText variant="caption" className="text-primary font-semibold text-xs">
                        Load Older Messages
                      </AppText>
                    </TouchableOpacity>
                  )}
                </View>
              ) : null
            }
          />
        ) : (
          <View className="flex-1 justify-center px-4">
            <EmptyState
              icon={<MessageCircle size={28} color={colors.primary.DEFAULT} />}
              title="No Messages Yet"
              description="The circle is quiet right now. Break the ice and share what you’re up to!"
              actionTitle="Say Hello 👋"
              onAction={() => {
                setInputText('Hey everyone! What are we doing this weekend?');
              }}
            />
          </View>
        )}

        {/* Typing Indicator Bar */}
        {typingArray.length > 0 && (
          <View className="px-4 py-1.5 flex-row items-center bg-background/80">
            <ActivityIndicator size="small" color={colors.primary.DEFAULT} className="scale-75 mr-2" />
            <AppText variant="caption" className="italic text-text-muted text-xs">
              {typingArray.join(', ')} {typingArray.length > 1 ? 'are' : 'is'} typing...
            </AppText>
          </View>
        )}

        {/* Editing Banner */}
        {isEditing && (
          <View className="px-4 py-2 bg-primary/10 border-t border-primary/20 flex-row items-center justify-between">
            <View className="flex-row items-center flex-1 pr-2">
              <Edit2 size={14} color={colors.primary.DEFAULT} />
              <AppText variant="caption" className="text-primary font-semibold text-xs ml-2">
                Editing message
              </AppText>
            </View>
            <TouchableOpacity
              onPress={() => {
                setIsEditing(false);
                setSelectedMessage(null);
                setEditingText('');
              }}
            >
              <X size={16} color={colors.text.secondary} />
            </TouchableOpacity>
          </View>
        )}

        {/* Selected Image Preview Banner */}
        {selectedImage && (
          <View className="px-4 py-2.5 bg-surface border-t border-border/80 flex-row items-center justify-between shadow-sm">
            <View className="flex-row items-center flex-1 pr-2">
              <View className="relative w-12 h-12 rounded-xl overflow-hidden bg-black/5 mr-3 border border-border">
                <Image
                  source={{ uri: selectedImage.uri }}
                  style={{ width: 48, height: 48 }}
                  resizeMode="cover"
                />
                {isUploading && (
                  <View className="absolute inset-0 bg-black/50 items-center justify-center">
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  </View>
                )}
              </View>

              <View className="flex-1">
                <AppText
                  variant="caption"
                  numberOfLines={1}
                  className="font-semibold text-text-primary text-xs"
                >
                  {selectedImage.filename}
                </AppText>
                <AppText variant="caption" className="text-text-muted text-[11px] mt-0.5">
                  {isUploading
                    ? `Uploading to B2... ${Math.round(uploadProgress * 100)}%`
                    : selectedImage.fileSize
                    ? `${(selectedImage.fileSize / (1024 * 1024)).toFixed(2)} MB`
                    : 'Ready to send'}
                </AppText>
              </View>
            </View>

            <TouchableOpacity
              onPress={handleCancelSelectedImage}
              disabled={isUploading}
              className="p-1.5 rounded-full bg-border/50"
            >
              <X size={16} color={colors.text.secondary} />
            </TouchableOpacity>
          </View>
        )}

        {/* Input Bar */}
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
          className="p-4 bg-background border-t border-border/50"
        >
          <View className="flex-row items-center bg-surface border border-border rounded-2xl p-2 shadow-sm">
            {/* Gallery Image Attachment Button */}
            {!isEditing && (
              <TouchableOpacity
                onPress={handlePickImage}
                disabled={isSending || isUploading}
                className="w-9 h-9 rounded-xl items-center justify-center bg-primary/10 mr-1"
                activeOpacity={0.7}
              >
                <ImageIcon size={19} color={colors.primary.DEFAULT} />
              </TouchableOpacity>
            )}

            <TextInput
              placeholder={
                isEditing
                  ? 'Update message...'
                  : selectedImage
                  ? 'Add a caption...'
                  : 'Message Our Circle...'
              }
              placeholderTextColor={colors.text.muted}
              value={isEditing ? editingText : inputText}
              onChangeText={isEditing ? setEditingText : handleInputChange}
              className="flex-1 px-3 text-sm text-text-primary py-2"
              multiline={false}
              onSubmitEditing={isEditing ? handleSaveEdit : handleSend}
              editable={!isSending && !isUploading}
            />

            <TouchableOpacity
              onPress={isEditing ? handleSaveEdit : handleSend}
              disabled={
                isSending ||
                isUploading ||
                !(isEditing ? editingText.trim() : (inputText.trim() || selectedImage))
              }
              className={`w-9 h-9 rounded-xl items-center justify-center ${
                !isSending &&
                !isUploading &&
                (isEditing ? editingText.trim() : (inputText.trim() || selectedImage))
                  ? 'bg-primary'
                  : 'bg-primary/30'
              }`}
            >
              {isSending || isUploading ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Send size={16} color="#FFFFFF" />
              )}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>

        {/* Message Actions Modal */}
        <Modal
          visible={actionModalVisible}
          transparent={true}
          animationType="fade"
          onRequestClose={() => setActionModalVisible(false)}
        >
          <TouchableOpacity
            activeOpacity={1}
            onPress={() => setActionModalVisible(false)}
            className="flex-1 bg-black/40 justify-end p-4"
          >
            <View className="bg-surface rounded-2xl p-4 shadow-xl border border-border mb-4">
              <AppText variant="h3" className="font-bold text-text-primary text-base mb-3">
                Message Options
              </AppText>

              <TouchableOpacity
                onPress={handleStartEdit}
                className="flex-row items-center py-3 border-b border-border/50"
              >
                <Edit2 size={18} color={colors.primary.DEFAULT} />
                <AppText variant="body" className="font-semibold text-text-primary text-sm ml-3">
                  Edit Message
                </AppText>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleDeleteMessage}
                className="flex-row items-center py-3"
              >
                <Trash2 size={18} color="#EF4444" />
                <AppText variant="body" className="font-semibold text-red-500 text-sm ml-3">
                  Delete Message
                </AppText>
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </Modal>

        {/* Full-Screen Image Lightbox Modal */}
        <Modal
          visible={!!fullScreenImage}
          transparent={true}
          animationType="fade"
          onRequestClose={() => setFullScreenImage(null)}
        >
          <View className="flex-1 bg-black/95 justify-between">
            {/* Lightbox Header */}
            <View className="pt-12 pb-4 px-4 flex-row items-center justify-between">
              <View>
                <AppText variant="body" className="font-bold text-white text-base">
                  {fullScreenImage?.senderName || 'Photo'}
                </AppText>
                {fullScreenImage?.time ? (
                  <AppText variant="caption" className="text-white/60 text-xs">
                    {fullScreenImage.time}
                  </AppText>
                ) : null}
              </View>

              <TouchableOpacity
                onPress={() => setFullScreenImage(null)}
                className="w-9 h-9 rounded-full bg-white/20 items-center justify-center"
              >
                <X size={20} color="#FFFFFF" />
              </TouchableOpacity>
            </View>

            {/* Lightbox Image View */}
            <View className="flex-1 items-center justify-center px-2">
              {fullScreenImage?.url && (
                <Image
                  source={{ uri: fullScreenImage.url }}
                  style={{ width: '100%', height: '80%' }}
                  resizeMode="contain"
                />
              )}
            </View>

            {/* Lightbox Footer */}
            <View className="pb-8 items-center">
              <AppText variant="caption" className="text-white/50 text-xs">
                Tap close to return to chat
              </AppText>
            </View>
          </View>
        </Modal>
      </View>
    </ScreenContainer>
  );
}
