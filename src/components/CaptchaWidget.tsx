import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import type { CaptchaChallenge } from '../types/xzchat';
import { apiFetch } from '../utils/api';

declare global {
  interface Window {
    turnstile?: {
      render: (
        el: string | HTMLElement,
        opts: {
          sitekey: string;
          theme?: 'light' | 'dark' | 'auto';
          callback: (token: string) => void;
          'expired-callback'?: () => void;
        }
      ) => string;
      reset: (id?: string) => void;
    };
  }
}

export interface CaptchaVerificationValue {
  cfToken?: string;
  captchaToken?: string;
  captchaAnswer?: string;
}

interface CaptchaWidgetProps {
  turnstileSiteKey?: string;
  dark?: boolean;
  lang?: 'id' | 'en';
  resetSignal?: number;
  onChange: (value: CaptchaVerificationValue) => void;
}

export function CaptchaWidget({
  turnstileSiteKey = '',
  dark = false,
  lang = 'id',
  resetSignal = 0,
  onChange,
}: CaptchaWidgetProps) {
  const [challenge, setChallenge] = useState<CaptchaChallenge | null>(null);
  const [answer, setAnswer] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const turnstileRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const useTurnstile = Boolean(turnstileSiteKey);

  const loadChallenge = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    setAnswer('');
    try {
      const data = await apiFetch<CaptchaChallenge>('/api/captcha/challenge');
      setChallenge(data);
      onChange({ captchaToken: data.token, captchaAnswer: '' });
    } catch (err) {
      setChallenge(null);
      setLoadError(
        err instanceof Error && err.message
          ? err.message
          : lang === 'en'
            ? 'Failed to load CAPTCHA.'
            : 'Gagal memuat kode CAPTCHA.'
      );
      onChange({});
    } finally {
      setLoading(false);
    }
  }, [onChange, lang]);

  useEffect(() => {
    if (useTurnstile) return;
    void loadChallenge();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [useTurnstile, resetSignal]);

  // Dynamically load Cloudflare Turnstile only when a real site key is configured
  useEffect(() => {
    if (!useTurnstile) return;
    let cancelled = false;

    const mount = () => {
      if (cancelled || !turnstileRef.current || !window.turnstile) return;
      if (widgetIdRef.current !== null) {
        window.turnstile.reset(widgetIdRef.current);
        onChange({});
        return;
      }
      widgetIdRef.current = window.turnstile.render(turnstileRef.current, {
        sitekey: turnstileSiteKey,
        theme: dark ? 'dark' : 'light',
        callback: (token) => onChange({ cfToken: token }),
        'expired-callback': () => onChange({}),
      });
    };

    if (window.turnstile) {
      mount();
    } else {
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      script.onload = mount;
      document.head.appendChild(script);
    }

    return () => {
      cancelled = true;
    };
  }, [useTurnstile, turnstileSiteKey, dark, resetSignal, onChange]);

  if (useTurnstile) {
    return (
      <div className="flex flex-col items-center gap-1.5">
        <div ref={turnstileRef} className="min-h-[65px] flex items-center justify-center" />
      </div>
    );
  }

  return (
    <div
      className={`rounded-2xl p-3 text-left ${
        dark
          ? 'bg-[#082430]/80 border border-[#7ad0ff]/30 text-[#d8f1ff]'
          : 'bg-white/70 border border-white/90 text-[var(--ink)]'
      }`}
    >
      <div className="flex items-center justify-between gap-2 mb-2">
        <span
          className={`inline-flex items-center gap-1.5 text-[11.5px] font-bold ${
            dark ? 'text-[#8fd8ff]' : 'text-[var(--mute)]'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          {lang === 'en' ? 'Anti-Bot Check (CAPTCHA)' : 'Verifikasi Anti-Bot (CAPTCHA)'}
        </span>
        <button
          type="button"
          onClick={() => void loadChallenge()}
          disabled={loading}
          aria-label={lang === 'en' ? 'Refresh CAPTCHA code' : 'Muat ulang kode CAPTCHA'}
          className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded-lg transition cursor-pointer ${
            dark
              ? 'text-[#8fd8ff] hover:bg-white/10'
              : 'text-[var(--brand)] hover:bg-[#00684a]/10'
          }`}
        >
          <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
          {lang === 'en' ? 'Refresh' : 'Ganti'}
        </button>
      </div>

      <div className="flex items-center gap-2 min-w-0 w-full">
        <div className="shrink-0 rounded-xl overflow-hidden border border-[#00684a]/20 bg-[#edf8f6] w-[140px] sm:w-[152px] h-[46px] flex items-center justify-center">
          {challenge?.svg ? (
            <img
              src={`data:image/svg+xml;utf8,${encodeURIComponent(challenge.svg)}`}
              alt={lang === 'en' ? 'Security verification code' : 'Kode verifikasi keamanan'}
              className="w-full h-full object-contain select-none pointer-events-none"
            />
          ) : (
            <span className={`text-[11px] font-semibold px-1 text-center leading-tight ${loadError ? 'text-rose-700' : 'text-[var(--mute)]'}`}>
              {loading
                ? lang === 'en'
                  ? 'Loading…'
                  : 'Memuat…'
                : loadError
                  ? lang === 'en'
                    ? 'Tap Refresh'
                    : 'Ketuk Ganti'
                  : lang === 'en'
                    ? 'Loading…'
                    : 'Memuat…'}
            </span>
          )}
        </div>
        <input
          type="text"
          value={answer}
          onChange={(e) => {
            const v = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
            setAnswer(v);
            onChange({ captchaToken: challenge?.token || '', captchaAnswer: v });
          }}
          placeholder={lang === 'en' ? 'Enter code' : 'Ketik kode'}
          aria-label={lang === 'en' ? 'Enter CAPTCHA code' : 'Masukkan kode CAPTCHA'}
          autoComplete="off"
          maxLength={6}
          className={`w-0 flex-1 min-w-0 h-[46px] px-3 rounded-xl font-mono-id text-[14px] sm:text-[15px] font-bold tracking-[0.12em] uppercase ${
            dark ? 'xz-field-dark' : 'xz-field'
          }`}
        />
      </div>
      {loadError && (
        <p className={`mt-2 text-[11px] leading-snug ${dark ? 'text-rose-200' : 'text-rose-700'}`}>
          {loadError}
        </p>
      )}
    </div>
  );
}
