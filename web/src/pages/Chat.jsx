import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Loader2, Users, AlertCircle, X, ChevronDown } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { chatService } from '../services/chat';
import { mediaService } from '../services/media';
import { Header } from '../components/layout/Header';
import { ChatMessage } from '../components/chat/ChatMessage';
import { ChatInput } from '../components/chat/ChatInput';

export function Chat() {
  const { user } = useAuth();
  const { socketService, isConnected, typingUsers } = useSocket();

  const [conversation, setConversation] = useState(null);
  const [messages, setMessages] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState(null);
  const [error, setError] = useState(null);

  // Modals state
  const [selectedImageUrl, setSelectedImageUrl] = useState(null);
  const [editingMessage, setEditingMessage] = useState(null);
  const [editText, setEditText] = useState('');
  const [isEditingSaving, setIsEditingSaving] = useState(false);

  const messagesEndRef = useRef(null);
  const messagesContainerRef = useRef(null);
  const prevScrollHeightRef = useRef(0);

  // Fetch conversation and initial messages
  const loadInitialChat = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const conv = await chatService.getConversation();
      setConversation(conv);

      if (conv?._id) {
        socketService.joinConversation(conv._id);

        const res = await chatService.getMessages({
          conversationId: conv._id,
          limit: 30,
        });

        // Messages come newest first from backend API, reverse for ascending chronological chat display
        const history = Array.isArray(res.data) ? [...res.data].reverse() : [];
        setMessages(history);
        setHasMore(!!res.pagination?.hasMore);
        setNextCursor(res.pagination?.nextCursor || null);
      }
    } catch (err) {
      console.warn('[Chat] Failed to load chat conversation:', err.message);
      setError(err.message || 'Unable to load conversation.');
    } finally {
      setIsLoading(false);
    }
  }, [socketService]);

  useEffect(() => {
    loadInitialChat();

    return () => {
      if (conversation?._id) {
        socketService.leaveConversation(conversation._id);
      }
    };
  }, [loadInitialChat]);

  // Scroll to bottom on initial load and when new messages arrive
  const scrollToBottom = useCallback((smooth = true) => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({
        behavior: smooth ? 'smooth' : 'auto',
      });
    }
  }, []);

  useEffect(() => {
    if (!isLoading) {
      scrollToBottom(false);
    }
  }, [isLoading, scrollToBottom]);

  // Socket event listeners for real-time chat
  useEffect(() => {
    if (!conversation?._id) return;

    const onNewMessage = (newMsg) => {
      if (!newMsg) return;

      setMessages((prev) => {
        // If this is the sender's device and we have an optimistic message with matching clientMsgId
        if (newMsg.clientMsgId) {
          const index = prev.findIndex((m) => m.clientMsgId === newMsg.clientMsgId);
          if (index !== -1) {
            const next = [...prev];
            next[index] = { ...newMsg, status: 'sent' };
            return next;
          }
        }

        // Avoid duplicate message by ID
        if (prev.some((m) => m._id === newMsg._id)) {
          return prev;
        }

        return [...prev, newMsg];
      });

      // Automatically mark read if incoming message is from another friend
      if (newMsg.senderId !== user?._id && newMsg._id) {
        socketService.markAsRead(conversation._id, newMsg._id);
      }

      setTimeout(() => scrollToBottom(true), 50);
    };

    const onMessageUpdated = (updatedMsg) => {
      if (!updatedMsg?._id) return;
      setMessages((prev) =>
        prev.map((m) => (m._id === updatedMsg._id ? { ...m, ...updatedMsg } : m))
      );
    };

    const onMessageDeleted = ({ messageId }) => {
      if (!messageId) return;
      setMessages((prev) =>
        prev.map((m) => (m._id === messageId ? { ...m, deletedAt: new Date().toISOString() } : m))
      );
    };

    const onMessageRead = ({ messageId, userId, readAt }) => {
      if (!messageId || !userId) return;
      setMessages((prev) =>
        prev.map((m) => {
          if (m._id === messageId) {
            const currentReadBy = Array.isArray(m.readBy) ? m.readBy : [];
            if (!currentReadBy.some((r) => r.userId === userId || r === userId)) {
              return {
                ...m,
                readBy: [...currentReadBy, { userId, readAt: readAt || new Date().toISOString() }],
              };
            }
          }
          return m;
        })
      );
    };

    const unsubNew = socketService.on('new_message', onNewMessage);
    const unsubUpdate = socketService.on('message_updated', onMessageUpdated);
    const unsubDelete = socketService.on('message_deleted', onMessageDeleted);
    const unsubRead = socketService.on('message_read', onMessageRead);

    return () => {
      unsubNew();
      unsubUpdate();
      unsubDelete();
      unsubRead();
    };
  }, [conversation?._id, user?._id, socketService, scrollToBottom]);

  // Load older messages on scroll top
  const loadMoreMessages = async () => {
    if (!hasMore || isLoadingMore || !nextCursor || !conversation?._id) return;

    const container = messagesContainerRef.current;
    if (container) {
      prevScrollHeightRef.current = container.scrollHeight;
    }

    setIsLoadingMore(true);
    try {
      const res = await chatService.getMessages({
        conversationId: conversation._id,
        limit: 30,
        cursor: nextCursor,
      });

      const olderMessages = Array.isArray(res.data) ? [...res.data].reverse() : [];
      setMessages((prev) => [...olderMessages, ...prev]);
      setHasMore(!!res.pagination?.hasMore);
      setNextCursor(res.pagination?.nextCursor || null);

      // Preserve scroll position
      setTimeout(() => {
        if (container) {
          const newScrollHeight = container.scrollHeight;
          container.scrollTop = newScrollHeight - prevScrollHeightRef.current;
        }
      }, 20);
    } catch (err) {
      console.warn('[Chat] Failed to load older messages:', err.message);
    } finally {
      setIsLoadingMore(false);
    }
  };

  // Handle message sending with optimistic UI & rollback
  const handleSendMessage = async ({ text, file, previewUrl, onProgress }) => {
    if (!conversation?._id) {
      throw new Error('Conversation not ready.');
    }

    const clientMsgId = `temp_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    let attachments = [];

    // 1. If photo is attached, upload directly to Backblaze B2 first
    if (file) {
      const uploadedAttachment = await mediaService.uploadChatImage({
        conversationId: conversation._id,
        file,
        onProgress,
      });
      attachments = [
        {
          ...uploadedAttachment,
          localUrl: previewUrl,
        },
      ];
    }

    // 2. Build optimistic message object
    const optimisticMessage = {
      _id: clientMsgId,
      clientMsgId,
      conversationId: conversation._id,
      senderId: {
        _id: user._id,
        name: user.name,
        avatar: user.avatar,
      },
      type: attachments.length > 0 ? 'image' : 'text',
      text: text || '',
      attachments,
      createdAt: new Date().toISOString(),
      status: 'sending',
      readBy: [{ userId: user._id, readAt: new Date().toISOString() }],
    };

    setMessages((prev) => [...prev, optimisticMessage]);
    setTimeout(() => scrollToBottom(true), 50);

    // 3. Send via real-time Socket.IO (or REST fallback if disconnected)
    try {
      if (isConnected) {
        await socketService.sendMessage({
          conversationId: conversation._id,
          text: text || '',
          type: attachments.length > 0 ? 'image' : 'text',
          attachments: attachments.map(({ localUrl, ...rest }) => rest),
          clientMsgId,
        });
      } else {
        const savedMsg = await chatService.sendMessage({
          conversationId: conversation._id,
          text: text || '',
          type: attachments.length > 0 ? 'image' : 'text',
          attachments: attachments.map(({ localUrl, ...rest }) => rest),
        });

        setMessages((prev) =>
          prev.map((m) => (m.clientMsgId === clientMsgId ? { ...savedMsg, status: 'sent' } : m))
        );
      }
    } catch (err) {
      console.warn('[Chat] Failed to send message:', err.message);
      // Mark optimistic message as failed
      setMessages((prev) =>
        prev.map((m) => (m.clientMsgId === clientMsgId ? { ...m, status: 'failed' } : m))
      );
      throw err;
    }
  };

  const handleEditSave = async (e) => {
    e.preventDefault();
    if (!editingMessage || !editText.trim()) return;

    setIsEditingSaving(true);
    try {
      const updated = await chatService.editMessage({
        messageId: editingMessage._id,
        text: editText.trim(),
      });
      setMessages((prev) =>
        prev.map((m) => (m._id === editingMessage._id ? { ...m, ...updated, text: editText.trim(), isEdited: true } : m))
      );
      setEditingMessage(null);
      setEditText('');
    } catch (err) {
      alert(err.message || 'Failed to edit message.');
    } finally {
      setIsEditingSaving(false);
    }
  };

  const handleDeleteMessage = async (messageId) => {
    if (!window.confirm('Delete this message for everyone in Our Circle?')) return;
    try {
      await chatService.deleteMessage(messageId);
      setMessages((prev) =>
        prev.map((m) => (m._id === messageId ? { ...m, deletedAt: new Date().toISOString() } : m))
      );
    } catch (err) {
      alert(err.message || 'Failed to delete message.');
    }
  };

  const activeTyping = conversation?._id ? typingUsers[conversation._id.toString()] || [] : [];

  return (
    <div className="flex-1 flex flex-col h-[calc(100dvh-4rem-env(safe-area-inset-bottom,0px))]">
      <Header
        title={conversation?.name || 'Our Circle Chat'}
        showBack
        backTo="/"
        rightAction={
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-circle-border-subtle text-xs font-semibold text-circle-text-primary shadow-sm">
            <span
              className={`w-2 h-2 rounded-full ${
                isConnected ? 'bg-circle-green animate-pulse' : 'bg-amber-400'
              }`}
            />
            <span className="text-[11px]">{isConnected ? 'Live' : 'Connecting'}</span>
          </div>
        }
      />

      {/* Messages Scroll Area */}
      <div
        ref={messagesContainerRef}
        className="flex-1 overflow-y-auto px-4 py-3 space-y-1 overscroll-contain"
      >
        {/* Load more button */}
        {hasMore && (
          <div className="text-center py-2">
            <button
              onClick={loadMoreMessages}
              disabled={isLoadingMore}
              className="px-3 py-1.5 rounded-full bg-white border border-circle-border-subtle text-xs font-semibold text-circle-primary shadow-sm hover:bg-circle-background active:scale-95 transition-all inline-flex items-center gap-1.5"
            >
              {isLoadingMore ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Loading older...</span>
                </>
              ) : (
                <span>Load earlier messages</span>
              )}
            </button>
          </div>
        )}

        {isLoading ? (
          <div className="h-64 flex flex-col items-center justify-center text-circle-text-secondary gap-2">
            <Loader2 className="w-6 h-6 animate-spin text-circle-primary" />
            <span className="text-xs">Loading circle messages...</span>
          </div>
        ) : error ? (
          <div className="p-4 rounded-2xl bg-red-50 border border-red-100 text-xs text-red-600 text-center my-8">
            <AlertCircle className="w-6 h-6 mx-auto mb-1.5 text-red-500" />
            <p className="font-semibold">{error}</p>
            <button
              onClick={loadInitialChat}
              className="mt-2 text-circle-primary font-bold underline"
            >
              Try Again
            </button>
          </div>
        ) : messages.length === 0 ? (
          <div className="h-64 flex flex-col items-center justify-center text-center text-circle-text-secondary px-6">
            <div className="w-12 h-12 rounded-2xl bg-circle-primary-light text-circle-primary flex items-center justify-center mb-2">
              <Users className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold text-circle-text-primary">No messages yet</h3>
            <p className="text-xs text-circle-text-secondary mt-1">
              Say hello to the circle! Messages and photos are shared instantly with all four members.
            </p>
          </div>
        ) : (
          messages.map((message) => (
            <ChatMessage
              key={message._id || message.clientMsgId}
              message={message}
              currentUserId={user?._id}
              conversationId={conversation?._id}
              onEdit={(msg) => {
                setEditingMessage(msg);
                setEditText(msg.text || '');
              }}
              onDelete={handleDeleteMessage}
              onImageClick={(url) => setSelectedImageUrl(url)}
            />
          ))
        )}

        {/* Real-time typing indicators */}
        {activeTyping.length > 0 && (
          <div className="flex items-center gap-2 py-1 text-xs text-circle-text-secondary italic">
            <div className="flex gap-1 items-center px-3 py-1.5 bg-white rounded-full border border-circle-border-subtle shadow-sm">
              <span className="w-1.5 h-1.5 rounded-full bg-circle-primary animate-bounce" />
              <span className="w-1.5 h-1.5 rounded-full bg-circle-primary animate-bounce [animation-delay:0.2s]" />
              <span className="w-1.5 h-1.5 rounded-full bg-circle-primary animate-bounce [animation-delay:0.4s]" />
              <span className="ml-1 font-medium not-italic text-circle-text-primary text-[11px]">
                {activeTyping.map((u) => u.name?.split(' ')[0]).join(', ')}{' '}
                {activeTyping.length === 1 ? 'is' : 'are'} typing...
              </span>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input bar */}
      <ChatInput
        onSendMessage={handleSendMessage}
        onTypingStart={() => conversation?._id && socketService.startTyping(conversation._id)}
        onTypingStop={() => conversation?._id && socketService.stopTyping(conversation._id)}
        disabled={isLoading}
      />

      {/* Fullscreen Image Preview Modal */}
      {selectedImageUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/95 flex flex-col justify-between p-4"
          onClick={() => setSelectedImageUrl(null)}
        >
          <div className="flex justify-end pt-[env(safe-area-inset-top,0px)]">
            <button
              onClick={() => setSelectedImageUrl(null)}
              className="p-2 text-white/80 hover:text-white rounded-full bg-white/10"
              aria-label="Close photo"
            >
              <X className="w-6 h-6" />
            </button>
          </div>
          <div className="flex-1 flex items-center justify-center p-2">
            <img
              src={selectedImageUrl}
              alt="Shared Memory"
              className="max-h-[85vh] max-w-full object-contain rounded-2xl shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            />
          </div>
          <div className="text-center text-xs text-white/60 pb-[env(safe-area-inset-bottom,0px)]">
            Tap anywhere to close
          </div>
        </div>
      )}

      {/* Edit Message Modal */}
      {editingMessage && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-5 w-full max-w-sm shadow-xl border border-circle-border-subtle">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-circle-text-primary">Edit Message</h3>
              <button
                onClick={() => setEditingMessage(null)}
                className="p-1 text-circle-text-secondary hover:text-circle-text-primary rounded-full"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleEditSave} className="space-y-3">
              <textarea
                value={editText}
                onChange={(e) => setEditText(e.target.value)}
                rows={3}
                className="w-full p-3 rounded-2xl border border-circle-border-subtle text-sm text-circle-text-primary focus:border-circle-primary outline-none"
                required
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingMessage(null)}
                  className="px-4 py-2 text-xs font-semibold text-circle-text-secondary hover:bg-circle-background rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isEditingSaving || !editText.trim()}
                  className="px-4 py-2 text-xs font-semibold text-white bg-circle-primary rounded-xl hover:bg-circle-primary-dark disabled:opacity-50 flex items-center gap-1.5"
                >
                  {isEditingSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
