import React, { useEffect, useState } from 'react';
import {
  Ban,
  ChevronLeft,
  Clock,
  LogOut,
  RefreshCw,
  ShieldAlert,
  UserRound,
} from 'lucide-react';
import type { AppLang, BanInfo } from '../types/xzchat';

interface BannedScreenProps {
  ban: BanInfo;
  lang: AppLang;
  onCheckStatus: () => Promise<boolean>;
  onLogout: () => void;
}

function formatDateId(ts: number | null | undefined, lang: AppLang): string {
  if (!ts || !Number.isFinite(ts) || ts <= 0) {
    return new Date().toLocaleDateString(lang === 'en' ? 'en-US' : 'id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  }
  return new Date(ts).toLocaleString(lang === 'en' ? 'en-US' : 'id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatRemaining(ms: number, lang: AppLang): string {
  if (ms <= 0) return lang === 'en' ? 'Ended — tap Check Status' : 'Selesai — ketuk Periksa Status';
  const totalSec = Math.floor(ms / 1000);
  const days = Math.floor(totalSec / 86400);
  const hrs = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (days > 0) return `${days} ${lang === 'en' ? 'd' : 'hari'} ${hrs} ${lang === 'en' ? 'h' : 'jam'} ${mins} ${lang === 'en' ? 'm' : 'mnt'}`;
  if (hrs > 0) return `${hrs} ${lang === 'en' ? 'h' : 'jam'} ${mins} ${lang === 'en' ? 'm' : 'mnt'} ${secs} ${lang === 'en' ? 's' : 'dtk'}`;
  return `${mins} ${lang === 'en' ? 'm' : 'mnt'} ${secs} ${lang === 'en' ? 's' : 'dtk'}`;
}

export const BannedScreen: React.FC<BannedScreenProps> = ({
  ban,
  lang,
  onCheckStatus,
  onLogout,
}) => {
  const [checking, setChecking] = useState(false);
  const [statusNote, setStatusNote] = useState('');
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (ban.permanent) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [ban.permanent]);

  const remainingMs = ban.permanent ? -1 : Math.max(0, ban.banUntil - now);

  const handleCheck = async () => {
    setChecking(true);
    setStatusNote('');
    try {
      const unlocked = await onCheckStatus();
      if (!unlocked) {
        setStatusNote(
          lang === 'en'
            ? 'Your account is still under review. Please try again later.'
            : 'Akun Anda masih dalam peninjauan. Silakan coba beberapa saat lagi.'
        );
      }
    } finally {
      setChecking(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[250] bg-[#000000] text-white flex flex-col justify-between select-none overflow-y-auto"
      role="alertdialog"
      aria-modal="true"
      aria-label={ban.permanent ? 'Akun diban permanen' : 'Peninjauan Akun'}
    >
      {/* Top Bar matching clean dark WhatsApp-style lockout screen */}
      <header className="relative flex items-center justify-center px-5 pt-5 pb-3 shrink-0">
        <button
          type="button"
          onClick={onLogout}
          aria-label={lang === 'en' ? 'Back to login' : 'Kembali ke masuk'}
          className="absolute right-5 top-4 w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition cursor-pointer"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
        <div className="text-[15px] font-bold tracking-wide text-white/95">XZChat</div>
      </header>

      {/* Center Lockout Content */}
      <main className="flex-1 flex flex-col items-center justify-center px-6 py-8 max-w-[440px] w-full mx-auto text-center">
        {/* Avatar outline with overlapping prohibited / review badge */}
        <div className="relative mb-6">
          <div className="w-24 h-24 rounded-full border-[3.5px] border-white/90 bg-white/5 flex items-center justify-center">
            <div className="w-[78px] h-[78px] rounded-full border-2 border-white/35 flex items-center justify-center">
              <UserRound className="w-11 h-11 text-white/85 stroke-[1.75]" />
            </div>
          </div>
          {ban.permanent ? (
            <div className="absolute -bottom-1 -right-1 w-10 h-10 rounded-full bg-black flex items-center justify-center ring-2 ring-black">
              <div className="w-8 h-8 rounded-full bg-rose-600/20 border-[3px] border-rose-500 flex items-center justify-center">
                <Ban className="w-5 h-5 text-rose-500 stroke-[2.5]" />
              </div>
            </div>
          ) : (
            <div className="absolute -bottom-1 -right-1 w-10 h-10 rounded-full bg-black flex items-center justify-center ring-2 ring-black">
              <div className="w-8 h-8 rounded-full bg-amber-500/20 border-[2.5px] border-amber-400 flex items-center justify-center">
                <Clock className="w-4 h-4 text-amber-400 stroke-[2.5]" />
              </div>
            </div>
          )}
        </div>

        <h1 className="text-[24px] sm:text-[26px] font-extrabold leading-tight tracking-tight text-white">
          {ban.permanent
            ? lang === 'en'
              ? 'This account cannot use XZChat'
              : 'Akun ini tidak bisa menggunakan XZChat'
            : lang === 'en'
              ? 'Account under review'
              : 'Peninjauan Akun'}
        </h1>

        <p className="mt-2.5 text-[13px] text-white/60 font-medium">
          {ban.permanent
            ? `${lang === 'en' ? 'Ban date' : 'Tanggal penangguhan'}: ${formatDateId(ban.bannedAt, lang)}`
            : `${lang === 'en' ? 'Restricted until' : 'Ditangguhkan hingga'}: ${formatDateId(ban.banUntil, lang)}`}
        </p>

        {!ban.permanent && (
          <div className="mt-3 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-amber-500/15 border border-amber-400/35 text-amber-200 text-[12.5px] font-bold">
            <Clock className="w-3.5 h-3.5" />
            <span>
              {lang === 'en' ? 'Time left:' : 'Sisa waktu:'} {formatRemaining(remainingMs, lang)}
            </span>
          </div>
        )}

        {ban.banReason && (
          <div className="mt-4 w-full rounded-2xl bg-white/[0.06] border border-white/10 px-4 py-3 text-left">
            <div className="text-[11px] font-bold uppercase tracking-wider text-white/45 mb-1">
              {lang === 'en' ? 'Reason' : 'Alasan'}
            </div>
            <div className="text-[13.5px] text-white/90 font-medium break-words">
              {ban.banReason}
            </div>
          </div>
        )}

        {/* Policy & Review Rows (matching WhatsApp's clean 2-row layout) */}
        <div className="mt-8 w-full flex flex-col gap-5 text-left">
          <div className="flex items-start gap-4">
            <ShieldAlert className="w-5 h-5 text-white/55 shrink-0 mt-0.5" />
            <p className="text-[13.5px] leading-relaxed text-white/80">
              {ban.permanent ? (
                lang === 'en' ? (
                  <>
                    Recent account activity did not follow our{' '}
                    <span className="text-emerald-400 font-semibold">Terms of Service</span>.
                  </>
                ) : (
                  <>
                    Aktivitas akun terbaru tidak mematuhi{' '}
                    <span className="text-emerald-400 font-semibold">Ketentuan Layanan</span> kami.
                  </>
                )
              ) : lang === 'en' ? (
                <>
                  Access is temporarily restricted while your account complies with our{' '}
                  <span className="text-emerald-400 font-semibold">Terms of Service</span>.
                </>
              ) : (
                <>
                  Akses ke XZChat dibatasi sementara terkait{' '}
                  <span className="text-emerald-400 font-semibold">Ketentuan Layanan</span> kami.
                </>
              )}
            </p>
          </div>

          <div className="flex items-start gap-4">
            {ban.permanent ? (
              <Ban className="w-5 h-5 text-white/55 shrink-0 mt-0.5" />
            ) : (
              <Clock className="w-5 h-5 text-amber-400/90 shrink-0 mt-0.5" />
            )}
            <p className="text-[13.5px] leading-relaxed text-white/80">
              {ban.permanent
                ? lang === 'en'
                  ? 'A review request is not available.'
                  : 'Permintaan peninjauan tidak tersedia.'
                : lang === 'en'
                  ? 'Account review is in progress. Access will reopen automatically when the restriction expires or if the Owner lifts it.'
                  : 'Peninjauan akun sedang berlangsung. Akses akan otomatis terbuka saat masa pembatasan berakhir atau setelah dibuka oleh Owner.'}
            </p>
          </div>
        </div>

        {statusNote && (
          <div className="mt-5 w-full rounded-xl bg-amber-500/15 border border-amber-400/30 text-amber-200 px-3.5 py-2.5 text-[12.5px] font-semibold">
            {statusNote}
          </div>
        )}
      </main>

      {/* Bottom Actions */}
      <footer className="px-6 pb-8 pt-2 max-w-[440px] w-full mx-auto flex flex-col gap-2.5 shrink-0">
        {!ban.permanent && (
          <button
            type="button"
            disabled={checking}
            onClick={() => void handleCheck()}
            className="w-full min-h-[48px] rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-[14.5px] font-bold inline-flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} />
            <span>
              {checking
                ? lang === 'en'
                  ? 'Checking status…'
                  : 'Memeriksa status…'
                : lang === 'en'
                  ? 'Check Account Status'
                  : 'Periksa Status Akun'}
            </span>
          </button>
        )}
        <button
          type="button"
          onClick={onLogout}
          className={`w-full min-h-[48px] rounded-full text-[14.5px] font-bold inline-flex items-center justify-center gap-2 transition cursor-pointer ${
            ban.permanent
              ? 'bg-white/12 hover:bg-white/20 text-white border border-white/15'
              : 'bg-white/8 hover:bg-white/15 text-white/90 border border-white/10'
          }`}
        >
          <LogOut className="w-4 h-4" />
          <span>{lang === 'en' ? 'Sign Out' : 'Keluar dari Akun'}</span>
        </button>
      </footer>
    </div>
  );
};
