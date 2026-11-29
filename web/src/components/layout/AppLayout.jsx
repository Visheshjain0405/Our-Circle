import React from 'react';
import { Outlet } from 'react-router-dom';
import { BottomNav } from './BottomNav';
import { PwaInstallPrompt } from '../common/PwaInstallPrompt';

export function AppLayout({ hideBottomNav = false }) {
  return (
    <div className="min-h-screen min-h-[100dvh] bg-neutral-100 flex justify-center selection:bg-circle-primary selection:text-white">
      {/* Mobile-first centered container with iPhone aspect constraints */}
      <div className="w-full max-w-md bg-circle-background min-h-screen min-h-[100dvh] flex flex-col relative shadow-2xl md:border-x md:border-circle-border-subtle overflow-x-hidden">
        <PwaInstallPrompt />
        <main className={`flex-1 flex flex-col ${hideBottomNav ? 'pb-4' : 'pb-20'}`}>
          <Outlet />
        </main>
        {!hideBottomNav && <BottomNav />}
      </div>
    </div>
  );
}
