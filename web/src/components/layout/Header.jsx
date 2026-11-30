import React from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Bell, ArrowLeft } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useNotifications } from '../../context/NotificationContext';
import { Avatar } from '../common/Avatar';

export function Header({
  title,
  showBack = false,
  backTo = -1,
  onBack,
  rightAction,
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const { unreadCount } = useNotifications();

  const handleBack = () => {
    if (typeof onBack === 'function') {
      onBack();
    } else if (typeof backTo === 'function') {
      backTo();
    } else if (typeof backTo === 'string' || typeof backTo === 'number') {
      navigate(backTo);
    } else {
      navigate(-1);
    }
  };

  const isHome = location.pathname === '/';

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  };

  return (
    <header className="sticky top-0 z-30 bg-circle-background/95 backdrop-blur-md border-b border-circle-border-subtle/40 pt-[env(safe-area-inset-top,0px)] shrink-0">
      <div className="max-w-md mx-auto px-4 h-16 flex items-center justify-between">
        {showBack ? (
          <div className="flex items-center gap-3">
            <button
              onClick={handleBack}
              className="w-9 h-9 rounded-full bg-white border border-circle-border-subtle flex items-center justify-center text-circle-text-primary hover:bg-circle-background active:scale-95 transition-all shadow-sm"
              aria-label="Go back"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <h1 className="text-base font-semibold text-circle-text-primary tracking-tight">
              {title}
            </h1>
          </div>
        ) : isHome ? (
          <div className="flex items-center gap-3">
            <Avatar name={user?.name || 'Friend'} src={user?.avatar} size="md" />
            <div>
              <p className="text-[11px] font-semibold text-circle-text-secondary uppercase tracking-wider">
                {getGreeting()}
              </p>
              <h2 className="text-sm font-bold text-circle-text-primary leading-tight">
                {user?.name || 'Circle Friend'}
              </h2>
            </div>
          </div>
        ) : (
          <h1 className="text-lg font-bold text-circle-text-primary tracking-tight">{title}</h1>
        )}

        <div className="flex items-center gap-2">
          {rightAction}

          {/* Notification Bell Button */}
          <button
            onClick={() => navigate('/notifications')}
            className="relative w-10 h-10 rounded-full bg-white border border-circle-border-subtle flex items-center justify-center text-circle-text-primary hover:text-circle-primary hover:border-circle-primary/30 active:scale-95 transition-all shadow-sm"
            aria-label="Notifications"
          >
            <Bell className="w-5 h-5 text-circle-text-secondary" />
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 bg-circle-secondary text-white text-[10px] font-bold rounded-full flex items-center justify-center ring-2 ring-white animate-pulse">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
