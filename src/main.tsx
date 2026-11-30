import React from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

if (
  typeof window !== 'undefined' &&
  'serviceWorker' in navigator &&
  (window.isSecureContext ||
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1')
) {
  try {
    registerSW({ immediate: true });
  } catch {
    // Ignore SW registration errors in non-supported local environments
  }
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="min-h-screen bg-[#F5F6F8] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-3xl border border-[#FCD6C6] shadow-lg overflow-hidden">
            <div className="khata-gradient text-white px-5 py-4">
              <h1 className="text-lg font-bold">Something went wrong</h1>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-sm text-slate-700">{this.state.error.message}</p>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="w-full h-11 rounded-full khata-gradient text-white font-bold text-sm cursor-pointer"
              >
                Reload App
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>,
);
