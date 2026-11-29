import React, { useState, useEffect } from 'react';
import { Check, CheckCheck, Trash2, Edit2, AlertCircle, Loader2 } from 'lucide-react';
import { mediaService } from '../../services/media';
import { Avatar } from '../common/Avatar';

export function ChatMessage({
  message,
  currentUserId,
  conversationId,
  onEdit,
  onDelete,
  onImageClick,
}) {
  const isMe =
    message.senderId?._id === currentUserId ||
    message.senderId === currentUserId ||
    message.sender?._id === currentUserId;

  const senderName = message.senderId?.name || message.sender?.name || 'Friend';
  const senderAvatar = message.senderId?.avatar || message.sender?.avatar;
  const isDeleted = !!message.deletedAt;

  const [imageUrl, setImageUrl] = useState(null);
  const [imageLoading, setImageLoading] = useState(false);
  const [showOptions, setShowOptions] = useState(false);

  const hasAttachments =
    Array.isArray(message.attachments) && message.attachments.length > 0;
  const firstAttachment = hasAttachments ? message.attachments[0] : null;

  useEffect(() => {
    let isMounted = true;

    async function resolveImageUrl() {
      if (!firstAttachment?.objectKey || isDeleted) return;

      // If local preview URL was already provided optimistically
      if (firstAttachment.localUrl) {
        setImageUrl(firstAttachment.localUrl);
        return;
      }

      setImageLoading(true);
      try {
        const url = await mediaService.getChatDownloadUrl(
          conversationId,
          firstAttachment.objectKey
        );
        if (isMounted && url) {
          setImageUrl(url);
        }
      } catch (err) {
        console.warn('[ChatMessage] Failed to get attachment URL:', err.message);
      } finally {
        if (isMounted) setImageLoading(false);
      }
    }

    resolveImageUrl();

    return () => {
      isMounted = false;
    };
  }, [conversationId, firstAttachment, isDeleted]);

  const formatTime = (ts) => {
    if (!ts) return '';
    const date = new Date(ts);
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  if (isDeleted) {
    return (
      <div className={`flex my-1 ${isMe ? 'justify-end' : 'justify-start'}`}>
        <div className="px-3.5 py-1.5 rounded-2xl bg-gray-100 text-circle-text-secondary/60 text-xs italic border border-gray-200/50">
          This message was deleted
        </div>
      </div>
    );
  }

  return (
    <div
      className={`group flex items-end gap-2 my-1.5 relative ${
        isMe ? 'justify-end' : 'justify-start'
      }`}
      onMouseLeave={() => setShowOptions(false)}
    >
      {!isMe && (
        <Avatar name={senderName} src={senderAvatar} size="xs" className="mb-1" />
      )}

      <div
        className={`relative max-w-[80%] rounded-2xl p-3 shadow-sm transition-all ${
          isMe
            ? 'bg-circle-primary text-white rounded-br-xs'
            : 'bg-white text-circle-text-primary rounded-bl-xs border border-circle-border-subtle/70'
        }`}
      >
        {!isMe && (
          <p className="text-[10px] font-bold text-circle-primary mb-1 select-none">
            {senderName}
          </p>
        )}

        {/* Image Attachment */}
        {hasAttachments && firstAttachment && (
          <div className="mb-2 rounded-xl overflow-hidden bg-black/10 relative">
            {imageLoading && !imageUrl ? (
              <div className="w-48 h-48 flex items-center justify-center bg-gray-100 text-circle-primary">
                <Loader2 className="w-6 h-6 animate-spin" />
              </div>
            ) : imageUrl ? (
              <img
                src={imageUrl}
                alt={firstAttachment.filename || 'Attachment'}
                onClick={() => onImageClick && onImageClick(imageUrl)}
                className="max-w-full max-h-72 object-cover rounded-xl cursor-pointer hover:opacity-95 transition-opacity"
              />
            ) : (
              <div className="w-48 h-32 flex items-center justify-center text-xs text-gray-400">
                Failed to load image
              </div>
            )}
          </div>
        )}

        {/* Text message */}
        {message.text && (
          <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">
            {message.text}
          </p>
        )}

        {/* Footer timestamp & status */}
        <div
          className={`flex items-center gap-1 justify-end mt-1 text-[10px] select-none ${
            isMe ? 'text-white/70' : 'text-circle-text-secondary/70'
          }`}
        >
          {message.isEdited && <span>(edited)</span>}
          <span>{formatTime(message.createdAt)}</span>

          {isMe && (
            <span>
              {message.status === 'sending' ? (
                <Loader2 className="w-3 h-3 animate-spin text-white/80" />
              ) : message.status === 'failed' ? (
                <AlertCircle className="w-3 h-3 text-red-200" title="Sending failed" />
              ) : Array.isArray(message.readBy) && message.readBy.length > 1 ? (
                <CheckCheck className="w-3.5 h-3.5 text-blue-200" title="Read by circle" />
              ) : (
                <Check className="w-3 h-3 text-white/70" />
              )}
            </span>
          )}
        </div>
      </div>

      {/* Options trigger for user's own message */}
      {isMe && !message.status && (
        <div className="opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-1 text-circle-text-secondary">
          {message.type === 'text' && (
            <button
              onClick={() => onEdit && onEdit(message)}
              className="p-1 hover:text-circle-primary hover:bg-white rounded-full transition-colors"
              title="Edit message"
            >
              <Edit2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            onClick={() => onDelete && onDelete(message._id)}
            className="p-1 hover:text-red-500 hover:bg-white rounded-full transition-colors"
            title="Delete message"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
