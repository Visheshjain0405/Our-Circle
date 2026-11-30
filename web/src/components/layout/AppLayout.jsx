import React from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { BottomNav } from './BottomNav';
import { PwaInstallPrompt } from '../common/PwaInstallPrompt';

export function AppLayout({ hideBottomNav = false }) {
  const location = useLocation();
  const isChat = location.pathname === '/chat';

  return (
    <div className="min-h-screen min-h-[100dvh] bg-neutral-100 flex justify-center selection:bg-circle-primary selection:text-white">
      {/* Mobile-first centered container with iPhone aspect constraints */}
      <div
        className={`w-full max-w-md bg-circle-background flex flex-col relative shadow-2xl md:border-x md:border-circle-border-subtle ${
          isChat
            ? 'h-screen h-[100dvh] max-h-[100dvh] overflow-hidden'
            : 'min-h-screen min-h-[100dvh] overflow-x-hidden'
        }`}
      >
        <PwaInstallPrompt />
        <main
          className={`flex-1 flex flex-col ${
            hideBottomNav
              ? 'pb-4'
              : isChat
              ? 'min-h-0 overflow-hidden pb-[calc(4rem+env(safe-area-inset-bottom,0px))]'
              : 'pb-20'
          }`}
        >
          <Outlet />
        </main>
        {!hideBottomNav && <BottomNav />}
      </div>
    </div>
  );
}
