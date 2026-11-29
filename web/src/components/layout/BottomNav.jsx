import React from 'react';
import { NavLink } from 'react-router-dom';
import { Home, MessageCircle, Image as ImageIcon, User } from 'lucide-react';

const NAV_ITEMS = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/chat', label: 'Chat', icon: MessageCircle },
  { to: '/gallery', label: 'Gallery', icon: ImageIcon },
  { to: '/profile', label: 'Profile', icon: User },
];

export function BottomNav() {
  return (
    <nav className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-circle-border-subtle shadow-nav pb-[env(safe-area-inset-bottom,0px)]">
      <div className="max-w-md mx-auto flex items-center justify-around h-16 px-2">
        {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `flex flex-col items-center justify-center flex-1 h-full py-1 gap-1 transition-all duration-150 relative select-none ${
                isActive
                  ? 'text-circle-primary font-semibold'
                  : 'text-circle-text-secondary/70 hover:text-circle-text-primary'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <div
                  className={`relative p-1.5 rounded-xl transition-all duration-150 ${
                    isActive ? 'bg-circle-primary-light text-circle-primary scale-105' : ''
                  }`}
                >
                  <Icon className="w-5 h-5" strokeWidth={isActive ? 2.3 : 1.8} />
                </div>
                <span className="text-[11px] leading-tight tracking-tight">{label}</span>
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
