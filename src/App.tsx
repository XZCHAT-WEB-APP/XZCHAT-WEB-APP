import { useCallback, useEffect, useState } from 'react';
import type {
  AppLang,
  BanInfo,
  ClientConfig,
  MaintenanceInfo,
  UserProfile,
} from './types/xzchat';
import { AI_MODELS, WHATSAPP_CHANNEL_URL } from './utils/chatLogic';
import { resolveDefaultLanguage, saveManualLanguage } from './utils/i18n';
import {
  apiFetch,
  clearAuthToken,
  setBannedHandler,
  setMaintenanceHandler,
  setUnauthorizedHandler,
} from './utils/api';
import { AuthScreen } from './components/AuthScreen';
import { BannedScreen } from './components/BannedScreen';
import { MaintenanceScreen } from './components/MaintenanceScreen';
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
  maintenance?: boolean;
  maintenanceInfo?: MaintenanceInfo;
  user: UserProfile | null;
}

export default function App() {
  const [config, setConfig] = useState<ClientConfig>(FALLBACK_CONFIG);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [banInfo, setBanInfo] = useState<BanInfo | null>(null);
  const [maintenanceInfo, setMaintenanceInfo] = useState<MaintenanceInfo | null>(null);
  const [forceTeamPortal, setForceTeamPortal] = useState(false);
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
      let cfgMaintenance: MaintenanceInfo | null = null;
      try {
        const cfg = await apiFetch<ClientConfig>('/api/config');
        if (!cancelled) {
          setConfig(cfg);
          if (cfg.maintenance?.enabled) {
            cfgMaintenance = cfg.maintenance;
          }
        }
      } catch {
        // fallback config stays active
      }

      try {
        const sess = await apiFetch<SessionResponse>('/api/auth/session');
        if (cancelled) return;
        if (sess.banned && sess.ban) {
          setUser(null);
          setMaintenanceInfo(null);
          setBanInfo(sess.ban);
        } else if (sess.authenticated && sess.user) {
          setBanInfo(null);
          setMaintenanceInfo(null);
          setForceTeamPortal(false);
          setUser(sess.user);
          setLang(resolveDefaultLanguage(sess.user.role));
        } else if (sess.maintenance && sess.maintenanceInfo) {
          setUser(null);
          setMaintenanceInfo(sess.maintenanceInfo);
        } else if (cfgMaintenance?.enabled) {
          setUser(null);
          setMaintenanceInfo(cfgMaintenance);
        }
      } catch {
        if (!cancelled && cfgMaintenance?.enabled) {
          setMaintenanceInfo(cfgMaintenance);
        }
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
        setMaintenanceInfo(null);
        setForceTeamPortal(false);
        setBanInfo(ban);
      }
    });

    setMaintenanceHandler((info) => {
      if (!cancelled) {
        setUser(null);
        setMaintenanceInfo(info);
      }
    });

    return () => {
      cancelled = true;
      setUnauthorizedHandler(null);
      setBannedHandler(null);
      setMaintenanceHandler(null);
    };
  }, []);

  const handleAuthenticated = (authedUser: UserProfile) => {
    setBanInfo(null);
    setMaintenanceInfo(null);
    setForceTeamPortal(false);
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
    setForceTeamPortal(false);
    // Re-check maintenance status on logout so members stay locked if maintenance is active
    try {
      const m = await apiFetch<MaintenanceInfo>('/api/maintenance/status');
      setMaintenanceInfo(m.enabled ? m : null);
    } catch {
      // ignore
    }
  };

  const handleCheckBanStatus = useCallback(async (): Promise<boolean> => {
    try {
      const sess = await apiFetch<SessionResponse>('/api/auth/session');
      if (sess.banned && sess.ban) {
        setBanInfo(sess.ban);
        return false;
      }
      if (sess.maintenance && sess.maintenanceInfo) {
        setBanInfo(null);
        setUser(null);
        setMaintenanceInfo(sess.maintenanceInfo);
        return true;
      }
      if (sess.authenticated && sess.user) {
        setBanInfo(null);
        setMaintenanceInfo(null);
        setUser(sess.user);
        setLang(resolveDefaultLanguage(sess.user.role));
        return true;
      }
      setBanInfo(null);
      setUser(null);
      return true;
    } catch {
      return false;
    }
  }, []);

  const handleCheckMaintenanceStatus = useCallback(async (): Promise<{
    stillMaintenance: boolean;
    message?: string;
  }> => {
    try {
      const status = await apiFetch<MaintenanceInfo>('/api/maintenance/status', {
        cache: 'no-store',
      });
      if (status.enabled) {
        setMaintenanceInfo(status);
        return { stillMaintenance: true, message: status.message };
      }
      // Maintenance turned OFF! Clear lock and seamlessly check active session.
      setMaintenanceInfo(null);
      setForceTeamPortal(false);
      try {
        const sess = await apiFetch<SessionResponse>('/api/auth/session', {
          cache: 'no-store',
        });
        if (sess.banned && sess.ban) {
          setBanInfo(sess.ban);
        } else if (sess.authenticated && sess.user) {
          setUser(sess.user);
          setLang(resolveDefaultLanguage(sess.user.role));
        }
      } catch {
        // leave user on auth screen
      }
      return { stillMaintenance: false };
    } catch {
      return { stillMaintenance: true };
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
      ) : maintenanceInfo && !user && !forceTeamPortal ? (
        <MaintenanceScreen
          info={maintenanceInfo}
          lang={lang}
          onCheckStatus={handleCheckMaintenanceStatus}
          onOpenTeamLogin={() => setForceTeamPortal(true)}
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
          initialMode={forceTeamPortal ? 'team' : 'user'}
          onBackToMaintenance={forceTeamPortal ? () => setForceTeamPortal(false) : undefined}
        />
      )}
    </div>
  );
}
