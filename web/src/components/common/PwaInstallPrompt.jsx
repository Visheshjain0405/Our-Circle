import React, { useState, useEffect } from 'react';
import { Share, PlusSquare, X } from 'lucide-react';

export function PwaInstallPrompt() {
  const [showPrompt, setShowPrompt] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState(null);

  useEffect(() => {
    // Check if running in standalone mode (already installed as PWA)
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true;

    if (isStandalone) {
      return;
    }

    // Dismissal check in sessionStorage
    if (sessionStorage.getItem('pwa_prompt_dismissed') === 'true') {
      return;
    }

    const userAgent = window.navigator.userAgent.toLowerCase();
    const isAppleDevice = /iphone|ipad|ipod/.test(userAgent);
    const isSafari =
      isAppleDevice &&
      userAgent.includes('safari') &&
      !userAgent.includes('crios') &&
      !userAgent.includes('fxios');

    if (isSafari) {
      setIsIos(true);
      setShowPrompt(true);
    }

    // Capture Chrome/Android beforeinstallprompt event
    const handleBeforeInstall = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
      setShowPrompt(true);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
    };
  }, []);

  const handleDismiss = () => {
    setShowPrompt(false);
    sessionStorage.setItem('pwa_prompt_dismissed', 'true');
  };

  const handleNativeInstall = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setShowPrompt(false);
    }
    setDeferredPrompt(null);
  };

  if (!showPrompt) return null;

  return (
    <div className="bg-circle-primary text-white px-4 py-2.5 text-xs flex items-center justify-between shadow-md relative z-50">
      <div className="flex items-center gap-2.5 flex-1 pr-2">
        <span className="w-6 h-6 rounded-lg bg-white/20 flex items-center justify-center shrink-0">
          📱
        </span>
        {isIos ? (
          <p className="leading-tight">
            Install on iPhone: tap <Share className="w-3.5 h-3.5 inline mx-0.5 text-blue-200" /> Share,
            then <span className="font-semibold underline">Add to Home Screen</span> <PlusSquare className="w-3.5 h-3.5 inline mx-0.5" />
          </p>
        ) : (
          <div className="flex items-center justify-between w-full">
            <p className="leading-tight">Install Our Circle app for the best experience.</p>
            {deferredPrompt && (
              <button
                onClick={handleNativeInstall}
                className="ml-2 px-2.5 py-1 bg-white text-circle-primary font-bold rounded-lg text-[11px] shadow-sm shrink-0"
              >
                Install
              </button>
            )}
          </div>
        )}
      </div>

      <button
        onClick={handleDismiss}
        className="text-white/80 hover:text-white p-1 rounded-full shrink-0"
        aria-label="Dismiss banner"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
