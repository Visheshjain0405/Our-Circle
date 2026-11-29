import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  MessageCircle,
  Image as ImageIcon,
  Trash2,
  CheckCheck,
  UploadCloud,
  Sparkles,
  Loader2,
} from 'lucide-react';
import { useNotifications } from '../context/NotificationContext';
import { Header } from '../components/layout/Header';
import { EmptyState } from '../components/common/EmptyState';

export function Notifications() {
  const navigate = useNavigate();
  const {
    notifications,
    unreadCount,
    isLoading,
    fetchNotifications,
    markAsRead,
    markAllAsRead,
    deleteNotification,
  } = useNotifications();

  useEffect(() => {
    fetchNotifications();
  }, [fetchNotifications]);

  const handleNotificationClick = async (notif) => {
    if (!notif.isRead) {
      await markAsRead(notif._id);
    }

    // Navigate to appropriate destination
    if (notif.type === 'chat_message') {
      navigate('/chat');
    } else if (
      notif.type.startsWith('album_') ||
      notif.type.startsWith('photo_') ||
      notif.type === 'photos_added'
    ) {
      navigate('/gallery');
    }
  };

  // Group notifications into Today and Earlier
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  const todayList = [];
  const earlierList = [];

  notifications.forEach((item) => {
    const itemDate = new Date(item.createdAt);
    if (itemDate >= todayStart) {
      todayList.push(item);
    } else {
      earlierList.push(item);
    }
  });

  const getIconForType = (type) => {
    switch (type) {
      case 'chat_message':
        return <MessageCircle className="w-4 h-4 text-circle-primary" />;
      case 'album_created':
        return <Sparkles className="w-4 h-4 text-circle-yellow" />;
      case 'photos_added':
        return <UploadCloud className="w-4 h-4 text-circle-green" />;
      case 'album_updated':
        return <ImageIcon className="w-4 h-4 text-circle-primary" />;
      case 'album_deleted':
        return <Trash2 className="w-4 h-4 text-circle-secondary" />;
      default:
        return <Bell className="w-4 h-4 text-circle-primary" />;
    }
  };

  const renderNotificationItem = (notif) => {
    const isUnread = !notif.isRead;
    const timeFormatted = new Date(notif.createdAt).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });

    return (
      <div
        key={notif._id}
        onClick={() => handleNotificationClick(notif)}
        className={`p-4 rounded-3xl border transition-all cursor-pointer flex items-start gap-3.5 relative group active:scale-[0.99] ${
          isUnread
            ? 'bg-white border-circle-primary/30 shadow-soft'
            : 'bg-white/70 border-circle-border-subtle/50 text-circle-text-secondary hover:bg-white'
        }`}
      >
        {/* Type Icon Badge */}
        <div className="w-10 h-10 rounded-2xl bg-circle-primary-light flex items-center justify-center shrink-0">
          {getIconForType(notif.type)}
        </div>

        {/* Content */}
        <div className="flex-1 min-w-0 pr-6">
          <div className="flex items-center gap-1.5 mb-0.5">
            <h4
              className={`text-xs truncate ${
                isUnread ? 'font-bold text-circle-text-primary' : 'font-semibold text-circle-text-secondary'
              }`}
            >
              {notif.title}
            </h4>
          </div>

          <p className="text-xs text-circle-text-secondary line-clamp-2 leading-relaxed">
            {notif.body}
          </p>

          <span className="text-[10px] text-circle-text-secondary/60 mt-1.5 block">
            {timeFormatted}
          </span>
        </div>

        {/* Unread dot */}
        {isUnread && (
          <span className="w-2.5 h-2.5 rounded-full bg-circle-primary absolute top-4 right-4 ring-2 ring-white" />
        )}

        {/* Delete button */}
        <button
          onClick={(e) => {
            e.stopPropagation();
            deleteNotification(notif._id);
          }}
          className="opacity-0 group-hover:opacity-100 p-1.5 text-circle-text-secondary/50 hover:text-red-500 rounded-full hover:bg-red-50 transition-all absolute bottom-3 right-3"
          title="Delete notification"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  };

  return (
    <div className="flex-1 flex flex-col">
      <Header
        title="Notifications"
        showBack
        backTo="/"
        rightAction={
          unreadCount > 0 ? (
            <button
              onClick={markAllAsRead}
              className="text-xs font-semibold text-circle-primary hover:underline flex items-center gap-1"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              Mark all read
            </button>
          ) : null
        }
      />

      <div className="flex-1 px-4 py-4 space-y-6">
        {isLoading && notifications.length === 0 ? (
          <div className="h-64 flex flex-col items-center justify-center text-circle-text-secondary gap-2">
            <Loader2 className="w-6 h-6 animate-spin text-circle-primary" />
            <span className="text-xs">Loading notifications...</span>
          </div>
        ) : notifications.length === 0 ? (
          <EmptyState
            icon={Bell}
            title="All caught up!"
            description="You don't have any notifications right now. New circle updates will show up here."
          />
        ) : (
          <>
            {todayList.length > 0 && (
              <div>
                <h3 className="text-xs font-bold text-circle-text-secondary uppercase tracking-wider mb-2.5 px-1">
                  Today
                </h3>
                <div className="space-y-2">
                  {todayList.map((notif) => renderNotificationItem(notif))}
                </div>
              </div>
            )}

            {earlierList.length > 0 && (
              <div>
                <h3 className="text-xs font-bold text-circle-text-secondary uppercase tracking-wider mb-2.5 px-1">
                  Earlier
                </h3>
                <div className="space-y-2">
                  {earlierList.map((notif) => renderNotificationItem(notif))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
