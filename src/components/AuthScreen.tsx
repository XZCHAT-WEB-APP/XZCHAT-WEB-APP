import { useCallback, useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Lock, Shield, Smartphone, Sparkles } from 'lucide-react';
import type { AppLang, ClientConfig, UserProfile } from '../types/xzchat';
import { I18N } from '../utils/i18n';
import { apiFetch, ApiError, setAuthToken } from '../utils/api';
import { XZLogo } from './BrandMark';
import { CaptchaWidget, type CaptchaVerificationValue } from './CaptchaWidget';
import { WhatsAppChannelCard } from './WhatsAppChannelCard';

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (opts: { client_id: string; callback: (res: { credential: string }) => void }) => void;
          renderButton: (
            el: HTMLElement,
            opts: { theme?: string; size?: string; shape?: string; text?: string; width?: number }
          ) => void;
        };
      };
    };
  }
}

interface AuthScreenProps {
  config: ClientConfig;
  lang: AppLang;
  onChangeLang: (next: AppLang) => void;
  onAuthenticated: (user: UserProfile) => void;
  initialMode?: 'user' | 'team';
  onBackToMaintenance?: () => void;
}

export function AuthScreen({
  config,
  lang,
  onAuthenticated,
  initialMode,
  onBackToMaintenance,
}: AuthScreenProps) {
  const t = I18N[lang];
  const [mode, setMode] = useState<'user' | 'team'>(() =>
    initialMode === 'team' || window.location.hash === '#tim' ? 'team' : 'user'
  );
  const [userTab, setUserTab] = useState<'in' | 'up'>('in');

  // User form state
  const [uName, setUName] = useState('');
  const [uPw, setUPw] = useState('');
  const [uPw2, setUPw2] = useState('');
  const [showUPw, setShowUPw] = useState(false);
  const [showUPw2, setShowUPw2] = useState(false);

  // Team Portal 2-step state (Step 1: Portal Access Password, Step 2: Official Team Account Login)
  const [portalPass, setPortalPass] = useState('');
  const [showPortalPass, setShowPortalPass] = useState(false);
  const [portalToken, setPortalToken] = useState('');
  const [tName, setTName] = useState('');
  const [tPw, setTPw] = useState('');
  const [showTPw, setShowTPw] = useState(false);

  const [captchaVal, setCaptchaVal] = useState<CaptchaVerificationValue>({});
  const [captchaReset, setCaptchaReset] = useState(0);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const googleBtnRef = useRef<HTMLDivElement | null>(null);

  const handleCaptchaChange = useCallback((val: CaptchaVerificationValue) => {
    setCaptchaVal(val);
  }, []);

  // Load Google Identity Services button when configured
  useEffect(() => {
    if (mode !== 'user' || !config.googleClientId) return;
    let cancelled = false;

    const mountGoogle = () => {
      if (cancelled || !googleBtnRef.current || !window.google?.accounts?.id) return;
      googleBtnRef.current.innerHTML = '';
      window.google.accounts.id.initialize({
        client_id: config.googleClientId,
        callback: async (response) => {
          setError('');
          setSubmitting(true);
          try {
            const data = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/google', {
              method: 'POST',
              body: JSON.stringify({ credential: response.credential }),
            });
            setAuthToken(data.token);
            onAuthenticated(data.user);
          } catch (err) {
            if (err instanceof ApiError && err.data?.banned) return;
            setError(err instanceof ApiError ? err.message : 'Login Google gagal.');
          } finally {
            setSubmitting(false);
          }
        },
      });
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: 'filled_blue',
        size: 'large',
        shape: 'pill',
        text: 'continue_with',
        width: 300,
      });
    };

    if (window.google?.accounts?.id) {
      mountGoogle();
    } else {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onload = mountGoogle;
      document.head.appendChild(script);
    }
    return () => {
      cancelled = true;
    };
  }, [mode, config.googleClientId, onAuthenticated]);

  const handleUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const name = uName.trim();
    if (!name || !uPw) {
      setError('Isi nama pengguna dan kata sandi terlebih dahulu.');
      return;
    }
    if (userTab === 'up') {
      if (name.length < 2) {
        setError('Nama pengguna minimal 2 karakter.');
        return;
      }
      if (uPw.length < 6) {
        setError('Kata sandi minimal 6 karakter.');
        return;
      }
      if (uPw !== uPw2) {
        setError('Konfirmasi kata sandi tidak cocok.');
        return;
      }
    }
    if (!config.turnstileSiteKey && !captchaVal.captchaAnswer?.trim()) {
      setError('Ketik kode verifikasi CAPTCHA terlebih dahulu.');
      return;
    }
    if (config.turnstileSiteKey && !captchaVal.cfToken) {
      setError('Selesaikan verifikasi Cloudflare Turnstile terlebih dahulu.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = userTab === 'up' ? '/api/auth/register' : '/api/auth/login';
      const data = await apiFetch<{ token: string; user: UserProfile }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          username: name,
          password: uPw,
          confirmPassword: userTab === 'up' ? uPw2 : undefined,
          ...captchaVal,
        }),
      });
      setAuthToken(data.token);
      setUPw('');
      setUPw2('');
      onAuthenticated(data.user);
    } catch (err) {
      if (err instanceof ApiError && err.data?.banned) return;
      setError(err instanceof ApiError ? err.message : 'Gagal masuk ke akun.');
      setCaptchaReset((n) => n + 1);
    } finally {
      setSubmitting(false);
    }
  };

  const [portalLocked, setPortalLocked] = useState<boolean>(config.portalConfigured === true);

  useEffect(() => {
    if (config.portalConfigured === true) setPortalLocked(true);
  }, [config.portalConfigured]);

  const handlePortalVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!portalPass.trim()) {
      setError(
        lang === 'en'
          ? 'Enter the Team Portal access password.'
          : 'Masukkan kata sandi akses Portal Tim.'
      );
      return;
    }
    setSubmitting(true);
    try {
      const endpoint = portalLocked ? '/api/auth/portal-verify' : '/api/auth/portal-setup';
      const data = await apiFetch<{ portalToken: string }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ passcode: portalPass }),
      });
      setPortalLocked(true);
      setPortalToken(data.portalToken);
      setPortalPass('');
      setCaptchaReset((n) => n + 1);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setPortalLocked(true);
      }
      setError(
        err instanceof ApiError
          ? err.message
          : lang === 'en'
            ? 'Invalid Portal access password.'
            : 'Kata sandi akses Portal Tim salah.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleTeamSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const name = tName.trim();
    if (!name || !tPw) {
      setError(
        lang === 'en'
          ? 'Enter your official Team username and password.'
          : 'Isi username dan kata sandi Tim resmi.'
      );
      return;
    }
    if (!config.turnstileSiteKey && !captchaVal.captchaAnswer?.trim()) {
      setError('Ketik kode verifikasi CAPTCHA terlebih dahulu.');
      return;
    }

    setSubmitting(true);
    try {
      const data = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/team-login', {
        method: 'POST',
        body: JSON.stringify({
          username: name,
          password: tPw,
          portalToken,
          ...captchaVal,
        }),
      });
      setAuthToken(data.token);
      setTPw('');
      setPortalToken('');
      onAuthenticated(data.user);
    } catch (err) {
      if (err instanceof ApiError && err.data?.banned) return;
      if (err instanceof ApiError && err.status === 403 && err.data?.needsPortal) {
        setPortalToken('');
      }
      setError(err instanceof ApiError ? err.message : 'Gagal masuk sebagai Tim.');
      setCaptchaReset((n) => n + 1);
    } finally {
      setSubmitting(false);
    }
  };

  if (mode === 'team') {
    const portalUnlocked = Boolean(portalToken);
    if (!portalUnlocked) {
      return (
        <section className="relative z-10 h-full overflow-y-auto flex items-center justify-center p-4 sm:p-5">
          <form
            onSubmit={handlePortalVerify}
            className="xz-team-card box-border w-full max-w-[440px] rounded-[34px] p-6 sm:p-8 flex flex-col gap-4 text-center overflow-hidden"
            noValidate
          >
            <div className="mx-auto">
              <XZLogo className="w-[68px] h-[68px]" />
            </div>
            <div>
              <div className="text-[11px] font-extrabold tracking-[0.14em] text-[#7fd4ff] uppercase mb-1">
                {t.teamPortalTag}
              </div>
              <h1 className="text-[26px] font-extrabold text-white tracking-tight">
                {portalLocked
                  ? lang === 'en'
                    ? 'Portal Access Lock'
                    : 'Kunci Akses Portal'
                  : lang === 'en'
                    ? 'Set Portal Password'
                    : 'Atur Sandi Portal (Sekali Saja)'}
              </h1>
              <p className="text-[13.5px] text-[#b9e4ff] mt-1">
                {portalLocked
                  ? lang === 'en'
                    ? 'Enter the private Portal password to unlock Team Login.'
                    : 'Masukkan kata sandi Portal untuk membuka Login Tim resmi.'
                  : lang === 'en'
                    ? 'First-run setup: save a private Portal password once. It locks permanently afterward.'
                    : 'Setup awal: simpan kata sandi Portal sekali saja. Setelah itu langsung terkunci permanen.'}
              </p>
            </div>

            <div className="relative">
              <input
                className="xz-field-dark w-full min-h-[50px] rounded-2xl px-4 pr-12 text-[15px] font-semibold"
                type={showPortalPass ? 'text' : 'password'}
                value={portalPass}
                onChange={(e) => setPortalPass(e.target.value)}
                placeholder={
                  portalLocked
                    ? lang === 'en'
                      ? 'Portal access password'
                      : 'Kata sandi akses Portal'
                    : lang === 'en'
                      ? 'Create Portal password (min. 6)'
                      : 'Buat sandi Portal (min. 6)'
                }
                aria-label={lang === 'en' ? 'Portal access password' : 'Kata sandi akses Portal'}
                autoComplete={portalLocked ? 'current-password' : 'new-password'}
              />
              <button
                type="button"
                onClick={() => setShowPortalPass((v) => !v)}
                aria-label={showPortalPass ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-xl flex items-center justify-center text-[#8fd8ff] hover:bg-white/10 cursor-pointer"
              >
                {showPortalPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="xz-btn-team min-h-[50px] rounded-2xl text-[15px] font-extrabold cursor-pointer disabled:opacity-60"
            >
              {submitting
                ? t.btnWorking
                : portalLocked
                  ? lang === 'en'
                    ? 'Unlock Team Portal'
                    : 'Buka Portal Tim'
                  : lang === 'en'
                    ? 'Lock & Open Portal'
                    : 'Kunci & Buka Portal'}
            </button>

            {error && (
              <p
                role="alert"
                className="rounded-xl bg-[#4d0d1d]/90 border border-[#ff5c7c]/50 px-3.5 py-2.5 text-[13px] font-semibold text-[#ffd0d9] text-left"
              >
                {error}
              </p>
            )}

            <div className="pt-2 border-t border-white/15">
              <button
                type="button"
                onClick={() => {
                  setPortalPass('');
                  setPortalToken('');
                  setError('');
                  setCaptchaReset((n) => n + 1);
                  if (onBackToMaintenance) {
                    onBackToMaintenance();
                  } else {
                    setMode('user');
                  }
                }}
                className="text-[13px] font-bold text-[#9ad8ff] underline underline-offset-4 hover:text-white cursor-pointer py-1.5"
              >
                {onBackToMaintenance
                  ? lang === 'en'
                    ? 'Back to Maintenance'
                    : 'Kembali ke Maintenance'
                  : t.backToUserLogin}
              </button>
            </div>
          </form>
        </section>
      );
    }

    return (
      <section className="relative z-10 h-full overflow-y-auto flex items-center justify-center p-4 sm:p-5">
        <form
          onSubmit={handleTeamSubmit}
          className="xz-team-card box-border w-full max-w-[440px] rounded-[34px] p-6 sm:p-8 flex flex-col gap-4 text-center overflow-hidden"
          noValidate
        >
          <div className="mx-auto">
            <XZLogo className="w-[68px] h-[68px]" />
          </div>
          <div>
            <div className="text-[11px] font-extrabold tracking-[0.14em] text-[#7fd4ff] uppercase mb-1">
              {t.teamPortalTag}
            </div>
            <h1 className="text-[24px] sm:text-[26px] font-extrabold text-white tracking-tight leading-tight">
              Login Owner / Tangan Kanan Kiri
            </h1>
            <p className="text-[13.5px] text-[#b9e4ff] mt-1">{t.teamPortalDesc}</p>
          </div>

          <input
            className="xz-field-dark w-full min-h-[50px] rounded-2xl px-4 text-[15px] font-semibold"
            value={tName}
            onChange={(e) => setTName(e.target.value)}
            maxLength={24}
            placeholder={t.teamUserPlaceholder}
            aria-label={t.teamUserPlaceholder}
            autoComplete="username"
          />

          <div className="relative">
            <input
              className="xz-field-dark w-full min-h-[50px] rounded-2xl px-4 pr-12 text-[15px] font-semibold"
              type={showTPw ? 'text' : 'password'}
              value={tPw}
              onChange={(e) => setTPw(e.target.value)}
              placeholder={t.teamPwPlaceholder}
              aria-label={t.teamPwPlaceholder}
              autoComplete="current-password"
            />
            <button
              type="button"
              onClick={() => setShowTPw((v) => !v)}
              aria-label={showTPw ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-xl flex items-center justify-center text-[#8fd8ff] hover:bg-white/10 cursor-pointer"
            >
              {showTPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>

          <CaptchaWidget
            turnstileSiteKey={config.turnstileSiteKey}
            dark
            lang={lang}
            resetSignal={captchaReset}
            onChange={handleCaptchaChange}
          />

          <button
            type="submit"
            disabled={submitting}
            className="xz-btn-team min-h-[50px] rounded-2xl text-[15px] font-extrabold cursor-pointer disabled:opacity-60"
          >
            {submitting ? t.btnWorking : t.btnTeamLogin}
          </button>

          {error && (
            <p
              role="alert"
              className="rounded-xl bg-[#4d0d1d]/90 border border-[#ff5c7c]/50 px-3.5 py-2.5 text-[13px] font-semibold text-[#ffd0d9] text-left"
            >
              {error}
            </p>
          )}

          <div className="pt-2 border-t border-white/15 flex items-center justify-center gap-4">
            <button
              type="button"
              onClick={() => {
                setPortalToken('');
                setTPw('');
                setError('');
              }}
              className="text-[12.5px] font-bold text-[#7fd4ff] hover:text-white cursor-pointer py-1"
            >
              {lang === 'en' ? 'Lock Portal' : 'Kunci Portal'}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('user');
                setPortalToken('');
                setPortalPass('');
                setTPw('');
                setError('');
                setCaptchaReset((n) => n + 1);
              }}
              className="text-[13px] font-bold text-[#9ad8ff] underline underline-offset-4 hover:text-white cursor-pointer py-1.5"
            >
              {t.backToUserLogin}
            </button>
          </div>
        </form>
      </section>
    );
  }

  return (
    <section className="relative z-10 h-full overflow-y-auto xz-scroll flex items-center justify-center p-4 sm:p-8">
      <div className="w-full max-w-[1080px] flex flex-col lg:flex-row items-center justify-center gap-8 lg:gap-20 my-auto py-4">
        {/* Hero Column (Desktop & Tablet) */}
        <div className="hidden lg:flex flex-col max-w-[460px] text-white">
          <div className="inline-flex items-center gap-2 text-[12px] font-bold tracking-[0.08em] text-[#dffaf0] mb-4">
            <Shield className="w-4 h-4 text-[#f0d999]" />
            <span>{t.heroPill}</span>
          </div>
          <h2
            className="text-[clamp(2.4rem,4.2vw,3.6rem)] font-extrabold leading-[1.06] tracking-[-0.035em] mb-5"
            style={{ textWrap: 'balance', textShadow: '0 2px 18px rgba(0, 28, 20, 0.42)' }}
          >
            {t.heroTitle}
          </h2>
          <p
            className="text-[17px] leading-relaxed text-white/95 max-w-[38ch] mb-8"
            style={{ textShadow: '0 1px 10px rgba(0, 28, 20, 0.32)' }}
          >
            {t.heroDesc}
          </p>

          <div className="grid grid-cols-2 gap-x-6 gap-y-4 border-t border-white/25 pt-6 text-white/95">
            <div className="flex items-start gap-2.5">
              <Lock className="w-4 h-4 mt-0.5 text-[#f0d999] shrink-0" />
              <div>
                <div className="text-[13px] font-bold">{t.featIdTitle}</div>
                <div className="text-[12px] text-white/80">{t.featIdDesc}</div>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <Sparkles className="w-4 h-4 mt-0.5 text-[#f0d999] shrink-0" />
              <div>
                <div className="text-[13px] font-bold">{t.featAiTitle}</div>
                <div className="text-[12px] text-white/80">{t.featAiDesc}</div>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <Shield className="w-4 h-4 mt-0.5 text-[#f0d999] shrink-0" />
              <div>
                <div className="text-[13px] font-bold">{t.featBotTitle}</div>
                <div className="text-[12px] text-white/80">{t.featBotDesc}</div>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <Smartphone className="w-4 h-4 mt-0.5 text-[#f0d999] shrink-0" />
              <div>
                <div className="text-[13px] font-bold">{t.featApkTitle}</div>
                <div className="text-[12px] text-white/80">{t.featApkDesc}</div>
              </div>
            </div>
          </div>
        </div>

        {/* Auth Card + Official WhatsApp Channel Card */}
        <div className="w-full max-w-[440px] flex flex-col items-center gap-3.5">
          <form
            onSubmit={handleUserSubmit}
            className="xz-glass box-border w-full rounded-[34px] p-6 sm:p-8 flex flex-col gap-3.5 text-center overflow-hidden"
            noValidate
          >
            <div className="mx-auto">
              <XZLogo className="w-[66px] h-[66px]" />
            </div>
            <div>
              <h1 className="text-[28px] font-extrabold text-[var(--ink)] tracking-tight leading-tight">
                XZChat
              </h1>
              <p className="text-[13.5px] font-medium text-[var(--mute)] mt-0.5">
                {userTab === 'up' ? t.registerSub : t.loginSub}
              </p>
            </div>

            {/* Segmented Login / Register Tabs */}
            <div
              className="flex gap-1 p-1 rounded-2xl bg-[#00513a]/10 shadow-[inset_0_1px_3px_rgba(0,36,26,0.12)]"
              role="tablist"
              aria-label="Mode autentikasi"
            >
              <button
                type="button"
                role="tab"
                aria-selected={userTab === 'in'}
                onClick={() => {
                  setUserTab('in');
                  setError('');
                }}
                className={`flex-1 min-h-[42px] rounded-xl text-[14px] font-bold transition cursor-pointer ${
                  userTab === 'in'
                    ? 'xz-btn-primary'
                    : 'text-[var(--ink-soft)] hover:bg-white/40'
                }`}
              >
                {t.tabSignIn}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={userTab === 'up'}
                onClick={() => {
                  setUserTab('up');
                  setError('');
                }}
                className={`flex-1 min-h-[42px] rounded-xl text-[14px] font-bold transition cursor-pointer ${
                  userTab === 'up'
                    ? 'xz-btn-primary'
                    : 'text-[var(--ink-soft)] hover:bg-white/40'
                }`}
              >
                {t.tabSignUp}
              </button>
            </div>

            {/* Google Sign-In container when GOOGLE_CLIENT_ID is configured */}
            {config.googleClientId && (
              <div className="flex flex-col items-center gap-2 pt-0.5">
                <div ref={googleBtnRef} className="min-h-[40px] flex items-center justify-center" />
                <div className="w-full flex items-center gap-3 text-[11px] font-semibold text-[var(--mute)]">
                  <span className="h-px flex-1 bg-[#04201c]/12" />
                  <span>{t.orWithAccount}</span>
                  <span className="h-px flex-1 bg-[#04201c]/12" />
                </div>
              </div>
            )}

            <input
              className="xz-field w-full min-h-[48px] rounded-2xl px-4 text-[15px] font-semibold"
              value={uName}
              onChange={(e) => setUName(e.target.value)}
              maxLength={24}
              placeholder={t.usernamePlaceholder}
              aria-label={t.usernamePlaceholder}
              autoComplete="username"
            />

            <div className="relative">
              <input
                className="xz-field w-full min-h-[48px] rounded-2xl px-4 pr-12 text-[15px] font-semibold"
                type={showUPw ? 'text' : 'password'}
                value={uPw}
                onChange={(e) => setUPw(e.target.value)}
                placeholder={t.passwordPlaceholder}
                aria-label={t.passwordPlaceholder}
                autoComplete={userTab === 'up' ? 'new-password' : 'current-password'}
              />
              <button
                type="button"
                onClick={() => setShowUPw((v) => !v)}
                aria-label={showUPw ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-xl flex items-center justify-center text-[var(--brand)] hover:bg-[#00684a]/10 cursor-pointer"
              >
                {showUPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            {userTab === 'up' && (
              <div className="relative">
                <input
                  className="xz-field w-full min-h-[48px] rounded-2xl px-4 pr-12 text-[15px] font-semibold"
                  type={showUPw2 ? 'text' : 'password'}
                  value={uPw2}
                  onChange={(e) => setUPw2(e.target.value)}
                  placeholder={t.confirmPasswordPlaceholder}
                  aria-label={t.confirmPasswordPlaceholder}
                  autoComplete="new-password"
                />
                <button
                  type="button"
                  onClick={() => setShowUPw2((v) => !v)}
                  aria-label={showUPw2 ? 'Sembunyikan konfirmasi' : 'Tampilkan konfirmasi'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-xl flex items-center justify-center text-[var(--brand)] hover:bg-[#00684a]/10 cursor-pointer"
                >
                  {showUPw2 ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            )}

            <CaptchaWidget
              turnstileSiteKey={config.turnstileSiteKey}
              lang={lang}
              resetSignal={captchaReset}
              onChange={handleCaptchaChange}
            />

            <button
              type="submit"
              disabled={submitting}
              className="xz-btn-primary min-h-[50px] rounded-2xl text-[15px] font-extrabold cursor-pointer"
            >
              {submitting ? t.btnWorking : userTab === 'up' ? t.btnSignUp : t.btnSignIn}
            </button>

            {error && (
              <p
                role="alert"
                className="rounded-xl bg-[#ffe3e8] border border-[#c01d3a]/25 px-3.5 py-2.5 text-[13px] font-bold text-[#96102b] text-left"
              >
                {error}
              </p>
            )}

            <div className="pt-2 border-t border-[#04201c]/12 flex items-center justify-between gap-2 text-[12.5px]">
              <span className="text-[var(--mute)] font-medium">{t.footerSaved}</span>
              <button
                type="button"
                aria-label="Portal Tim"
                tabIndex={0}
                onClick={() => {
                  setMode('team');
                  setError('');
                  setCaptchaReset((n) => n + 1);
                }}
                className="w-[120px] h-7 rounded-lg opacity-0 focus-visible:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--brand)] cursor-default select-none"
              >
                <span className="sr-only">{t.teamAccess}</span>
              </button>
            </div>
          </form>

          {/* Official WhatsApp Channel Card under login form */}
          <WhatsAppChannelCard
            variant="login"
            href={config.whatsappChannelUrl}
            title={t.waLoginTitle}
            subtitle={t.waLoginSub}
            actionLabel={t.waLoginBtn}
          />
        </div>
      </div>
    </section>
  );
}
