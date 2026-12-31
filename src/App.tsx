import { useCallback, useEffect, useState } from 'react';
import type { AppLang, BanInfo, ClientConfig, UserProfile } from './types/xzchat';
import { AI_MODELS, WHATSAPP_CHANNEL_URL } from './utils/chatLogic';
import { resolveDefaultLanguage, saveManualLanguage } from './utils/i18n';
import {
  apiFetch,
  clearAuthToken,
  setBannedHandler,
  setUnauthorizedHandler,
} from './utils/api';
import { AuthScreen } from './components/AuthScreen';
import { BannedScreen } from './components/BannedScreen';
import { ChatWorkspace } from './components/ChatWorkspace';
import { SkyBackdrop } from './components/SkyBackdrop';
import { XZLogo } from './components/BrandMark';

const FALLBACK_CONFIG: ClientConfig = {
  googleClientId: '',
  turnstileSiteKey: '',
  whatsappChannelUrl: WHATSAPP_CHANNEL_URL,
  aiModels: AI_MODELS,
  teamClaimAvailable: { owner: true, kanan: true, kiri: true },
};

interface SessionResponse {
  authenticated: boolean;
  banned?: boolean;
  ban?: BanInfo;
  user: UserProfile | null;
}

export default function App() {
  const [config, setConfig] = useState<ClientConfig>(FALLBACK_CONFIG);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [banInfo, setBanInfo] = useState<BanInfo | null>(null);
  const [lang, setLang] = useState<AppLang>(() => resolveDefaultLanguage(null));
  const [booting, setBooting] = useState(true);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    // Only register Service Worker in production builds; in dev preview, purge any stale SW
    // so Vite modules can never be replaced by cached HTML/stale dep bundles.
    if ('serviceWorker' in navigator) {
      if (import.meta.env.PROD && window.location.protocol === 'https:') {
        navigator.serviceWorker.register('/sw.js').catch(() => {});
      } else {
        navigator.serviceWorker
          .getRegistrations()
          .then((regs) => Promise.all(regs.map((r) => r.unregister())))
          .catch(() => {});
        if ('caches' in window) {
          caches
            .keys()
            .then((keys) =>
              Promise.all(keys.filter((k) => k.startsWith('xzchat-')).map((k) => caches.delete(k)))
            )
            .catch(() => {});
        }
      }
    }

    let cancelled = false;
    (async () => {
      try {
        const cfg = await apiFetch<ClientConfig>('/api/config');
        if (!cancelled) setConfig(cfg);
      } catch {
        // fallback config stays active
      }

      try {
        const sess = await apiFetch<SessionResponse>('/api/auth/session');
        if (cancelled) return;
        if (sess.banned && sess.ban) {
          setUser(null);
          setBanInfo(sess.ban);
        } else if (sess.authenticated && sess.user) {
          setBanInfo(null);
          setUser(sess.user);
          setLang(resolveDefaultLanguage(sess.user.role));
        }
      } catch {
        // not logged in yet
      } finally {
        if (!cancelled) setBooting(false);
      }
    })();

    setUnauthorizedHandler(() => {
      if (!cancelled) {
        setUser(null);
      }
    });

    setBannedHandler((ban) => {
      if (!cancelled) {
        setUser(null);
        setBanInfo(ban);
      }
    });

    return () => {
      cancelled = true;
      setUnauthorizedHandler(null);
      setBannedHandler(null);
    };
  }, []);

  const handleAuthenticated = (authedUser: UserProfile) => {
    setBanInfo(null);
    setUser(authedUser);
    setLang(resolveDefaultLanguage(authedUser.role));
  };

  const handleChangeLang = (next: AppLang) => {
    saveManualLanguage(next);
    setLang(next);
  };

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    clearAuthToken();
    setUser(null);
    setBanInfo(null);
  };

  const handleCheckBanStatus = useCallback(async (): Promise<boolean> => {
    try {
      const sess = await apiFetch<SessionResponse>('/api/auth/session');
      if (sess.banned && sess.ban) {
        setBanInfo(sess.ban);
        return false;
      }
      if (sess.authenticated && sess.user) {
        setBanInfo(null);
        setUser(sess.user);
        setLang(resolveDefaultLanguage(sess.user.role));
        return true;
      }
      // Session expired or cleared while banned — return cleanly to login screen
      setBanInfo(null);
      setUser(null);
      return true;
    } catch {
      return false;
    }
  }, []);

  return (
    <div className="relative h-dvh w-full overflow-hidden">
      <SkyBackdrop />

      {booting ? (
        <div className="relative z-10 h-full flex items-center justify-center p-6">
          <div className="xz-glass rounded-[32px] px-8 py-7 flex flex-col items-center gap-3">
            <XZLogo className="w-14 h-14" />
            <div className="text-[15px] font-bold text-[var(--ink)]">Menyiapkan XZChat…</div>
          </div>
        </div>
      ) : banInfo ? (
        <BannedScreen
          ban={banInfo}
          lang={lang}
          onCheckStatus={handleCheckBanStatus}
          onLogout={() => void handleLogout()}
        />
      ) : user ? (
        <ChatWorkspace
          user={user}
          config={config}
          lang={lang}
          onChangeLang={handleChangeLang}
          onUserUpdate={setUser}
          onLogout={() => void handleLogout()}
        />
      ) : (
        <AuthScreen
          config={config}
          lang={lang}
          onChangeLang={handleChangeLang}
          onAuthenticated={handleAuthenticated}
        />
      )}
    </div>
  );
}
