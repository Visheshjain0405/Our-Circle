import React, { useState, useRef } from 'react';
import { Send, Image as ImageIcon, X, Loader2, AlertCircle } from 'lucide-react';
import { mediaService } from '../../services/media';

export function ChatInput({
  onSendMessage,
  onTypingStart,
  onTypingStop,
  disabled = false,
}) {
  const [text, setText] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [isUploading, setIsUploading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const fileInputRef = useRef(null);
  const typingTimerRef = useRef(null);
  const isTypingRef = useRef(false);

  const handleTextChange = (e) => {
    setText(e.target.value);
    setErrorMessage('');

    // Trigger typing indicator
    if (!isTypingRef.current && onTypingStart) {
      isTypingRef.current = true;
      onTypingStart();
    }

    if (typingTimerRef.current) {
      clearTimeout(typingTimerRef.current);
    }

    typingTimerRef.current = setTimeout(() => {
      isTypingRef.current = false;
      if (onTypingStop) onTypingStop();
    }, 2500);
  };

  const handleFileSelect = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setErrorMessage('');
    try {
      mediaService.validateImage(file);
      setSelectedFile(file);
      const localUrl = URL.createObjectURL(file);
      setPreviewUrl(localUrl);
    } catch (err) {
      setErrorMessage(err.message);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRemoveFile = () => {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }
    setSelectedFile(null);
    setPreviewUrl(null);
    setUploadProgress(0);
  };

  const handleSend = async (e) => {
    if (e) e.preventDefault();
    if (disabled || isUploading) return;

    const trimmedText = text.trim();
    if (!trimmedText && !selectedFile) return;

    if (typingTimerRef.current) {
      clearTimeout(typingTimerRef.current);
    }
    if (isTypingRef.current && onTypingStop) {
      isTypingRef.current = false;
      onTypingStop();
    }

    try {
      setIsUploading(true);
      await onSendMessage({
        text: trimmedText,
        file: selectedFile,
        previewUrl,
        onProgress: (p) => setUploadProgress(p),
      });

      // Clear state on successful queueing
      setText('');
      handleRemoveFile();
    } catch (err) {
      setErrorMessage(err.message || 'Failed to send message.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <div className="bg-white border-t border-circle-border-subtle p-3 pb-[calc(env(safe-area-inset-bottom,0px)+12px)] shadow-nav relative">
      {errorMessage && (
        <div className="mb-2 p-2 rounded-xl bg-red-50 border border-red-100 flex items-center justify-between text-xs text-red-600">
          <div className="flex items-center gap-1.5">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button onClick={() => setErrorMessage('')} className="p-0.5 text-red-400 hover:text-red-600">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Selected Image Thumbnail Preview */}
      {previewUrl && (
        <div className="mb-2 flex items-center gap-3 p-2 bg-circle-background rounded-2xl border border-circle-border-subtle">
          <div className="relative w-14 h-14 rounded-xl overflow-hidden bg-black/10 shrink-0">
            <img src={previewUrl} alt="Upload preview" className="w-full h-full object-cover" />
            {isUploading && (
              <div className="absolute inset-0 bg-black/50 flex flex-col items-center justify-center text-white text-[10px] font-bold">
                <Loader2 className="w-4 h-4 animate-spin mb-0.5" />
                <span>{uploadProgress}%</span>
              </div>
            )}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold text-circle-text-primary truncate">
              {selectedFile?.name || 'Photo'}
            </p>
            <p className="text-[10px] text-circle-text-secondary">
              {(selectedFile?.size / (1024 * 1024)).toFixed(1)} MB
            </p>
          </div>
          {!isUploading && (
            <button
              onClick={handleRemoveFile}
              className="p-1 rounded-full bg-white text-circle-text-secondary hover:text-red-500 shadow-sm border border-circle-border-subtle"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {/* Input bar */}
      <div className="flex items-center gap-2">
        <input
          type="file"
          ref={fileInputRef}
          onChange={handleFileSelect}
          accept="image/jpeg,image/png,image/webp,image/heic"
          className="hidden"
        />

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={disabled || isUploading}
          className="w-10 h-10 rounded-full bg-circle-primary-light text-circle-primary flex items-center justify-center hover:bg-circle-primary/20 active:scale-95 transition-all shrink-0"
          title="Share photo"
        >
          <ImageIcon className="w-5 h-5" />
        </button>

        <div className="flex-1 relative">
          <input
            type="text"
            value={text}
            onChange={handleTextChange}
            onKeyDown={handleKeyDown}
            disabled={disabled || isUploading}
            placeholder={isUploading ? 'Uploading photo...' : 'Type a message...'}
            className="w-full h-11 bg-circle-background text-circle-text-primary placeholder:text-circle-text-secondary/60 text-sm rounded-2xl px-4 border border-circle-border-subtle focus:border-circle-primary focus:bg-white outline-none transition-all"
          />
        </div>

        <button
          type="button"
          onClick={handleSend}
          disabled={disabled || isUploading || (!text.trim() && !selectedFile)}
          className="w-10 h-10 rounded-full bg-circle-primary text-white flex items-center justify-center hover:bg-circle-primary-dark disabled:opacity-40 disabled:pointer-events-none active:scale-95 transition-all shadow-sm shadow-circle-primary/25 shrink-0"
          title="Send"
        >
          {isUploading ? (
            <Loader2 className="w-4 h-4 animate-spin text-white" />
          ) : (
            <Send className="w-4 h-4 ml-0.5" />
          )}
        </button>
      </div>
    </div>
  );
}
