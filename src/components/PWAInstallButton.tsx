import React, { useState } from 'react';
import { Check, Copy, Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [modalOpen, setModalOpen] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  if (isInstalled) {
    return null;
  }

  const appUrl =
    typeof window !== 'undefined'
      ? window.location.origin
      : 'https://ais-pre-rruoips74dhjcg6tm75xjn-455130602407.asia-northeast1.run.app';

  const handlePrimaryClick = async () => {
    if (isInstallable) {
      const ok = await install();
      if (ok) return;
    }
    setModalOpen(true);
  };

  const copyUrl = async () => {
    try {
      await navigator.clipboard.writeText(appUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handlePrimaryClick()}
        className={
          compact
            ? 'h-10 px-3 rounded-full bg-white border border-slate-200 text-xs font-semibold text-[#D9381E] hover:bg-orange-50 inline-flex items-center gap-1.5 shadow-2xs cursor-pointer whitespace-nowrap shrink-0'
            : 'w-full h-10 rounded-xl border border-orange-200 bg-orange-50/70 hover:bg-orange-100 text-[#D9381E] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap'
        }
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>{isInstallable ? 'Install App' : 'Get Android App'}</span>
      </button>

      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="android-install-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
          >
            <div className="khata-gradient text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Smartphone className="w-5 h-5" />
                <h3 id="android-install-title" className="text-base font-bold font-display">
                  Install App / Android APK
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close"
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs text-slate-700 leading-relaxed">
              {isIOS ? (
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                  <p className="font-bold text-slate-900 text-sm">Install on iPhone / iPad</p>
                  <p>1. Tap the <strong>Share</strong> icon in Safari's toolbar.</p>
                  <p>2. Scroll down and tap <strong>Add to Home Screen</strong>.</p>
                </div>
              ) : (
                <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-1.5">
                  <p className="font-bold text-slate-900 text-sm">
                    1. Instant Install on Android (Recommended)
                  </p>
                  <p>
                    Open this app in <strong>Google Chrome</strong> on Android, tap the{' '}
                    <strong>⋮ Menu</strong> in the top right, and choose{' '}
                    <strong>Install app</strong> or <strong>Add to Home screen</strong>. It launches
                    full-screen like a native app and works offline.
                  </p>
                </div>
              )}

              <div className="p-3.5 rounded-xl bg-orange-50/70 border border-orange-200 space-y-2.5">
                <p className="font-bold text-slate-900 text-sm">
                  2. Generate a Signed .APK File
                </p>
                <p>
                  This app includes a verified PWA manifest and service worker. To package it into
                  a downloadable Android <strong>.apk</strong> (Trusted Web Activity):
                </p>
                <ol className="list-decimal pl-4 space-y-1">
                  <li>Copy your live app URL below.</li>
                  <li>
                    Visit <strong>pwabuilder.com</strong>, paste the URL, and click{' '}
                    <strong>Start</strong>.
                  </li>
                  <li>
                    Select <strong>Package for Stores → Android</strong> and download the generated{' '}
                    <strong>.apk</strong> package.
                  </li>
                </ol>

                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="text"
                    readOnly
                    value={appUrl}
                    className="flex-1 h-9 px-2.5 text-[11px] font-mono bg-white border border-slate-300 rounded-lg text-slate-700"
                  />
                  <button
                    type="button"
                    onClick={() => void copyUrl()}
                    className="h-9 px-3 rounded-lg bg-slate-900 text-white font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    {copiedUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedUrl ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="w-full h-10 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
