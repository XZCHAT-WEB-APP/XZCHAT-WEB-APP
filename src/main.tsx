import { Component, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

class RootErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  state = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Terjadi gangguan tampilan.' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('XZChat render error:', error, info);
  }

  handleReset = () => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .catch(() => {});
    }
    if ('caches' in window) {
      caches
        .keys()
        .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
        .catch(() => {});
    }
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            minHeight: '100dvh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px',
            background: 'linear-gradient(180deg, #065f46 0%, #0ea5e9 100%)',
            fontFamily: 'Plus Jakarta Sans, system-ui, sans-serif',
          }}
        >
          <div
            style={{
              maxWidth: '420px',
              width: '100%',
              background: 'rgba(255,255,255,0.92)',
              borderRadius: '24px',
              padding: '28px',
              textAlign: 'center',
              boxShadow: '0 20px 50px rgba(0,0,0,0.2)',
            }}
          >
            <h1 style={{ fontSize: '20px', fontWeight: 800, color: '#064e3b', margin: '0 0 8px' }}>
              XZChat perlu dimuat ulang
            </h1>
            <p style={{ fontSize: '13.5px', color: '#334155', margin: '0 0 20px', lineHeight: 1.5 }}>
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={this.handleReset}
              style={{
                border: 'none',
                borderRadius: '999px',
                padding: '11px 24px',
                fontWeight: 700,
                fontSize: '14px',
                color: '#fff',
                background: '#059669',
                cursor: 'pointer',
              }}
            >
              Bersihkan Cache &amp; Muat Ulang
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <RootErrorBoundary>
    <App />
  </RootErrorBoundary>
);
