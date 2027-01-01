import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  CalendarClock,
  Clock,
  Lock,
  LogOut,
  RefreshCw,
  ShieldAlert,
  UserRound,
} from 'lucide-react';
import { XZLogo } from './BrandMark';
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

function splitRemaining(ms: number) {
  const safe = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return {
    days: String(days).padStart(2, '0'),
    hours: String(hours).padStart(2, '0'),
    mins: String(mins).padStart(2, '0'),
    secs: String(secs).padStart(2, '0'),
  };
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
  const timeParts = splitRemaining(remainingMs);
  const progressPct = (() => {
    if (ban.permanent) return 100;
    const start = ban.bannedAt && ban.bannedAt < ban.banUntil ? ban.bannedAt : now - 1;
    const total = Math.max(1000, ban.banUntil - start);
    const done = Math.min(total, Math.max(0, now - start));
    return Math.round((done / total) * 100);
  })();

  const handleCheck = async () => {
    setChecking(true);
    setStatusNote('');
    try {
      const unlocked = await onCheckStatus();
      if (!unlocked) {
        setStatusNote(
          lang === 'en'
            ? 'Your account is still under review. Please check again later.'
            : 'Akun Anda masih dalam peninjauan. Silakan periksa kembali nanti.'
        );
      }
    } finally {
      setChecking(false);
    }
  };

  const isPerm = ban.permanent;

  return (
    <div
      className="fixed inset-0 z-[250] bg-[#06080b] text-white flex flex-col justify-between overflow-y-auto select-none"
      role="alertdialog"
      aria-modal="true"
      aria-label={isPerm ? 'Akun diban permanen' : 'Peninjauan Akun'}
    >
      {/* Subtle Ambient Radial Glow */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 transition-opacity ${
          isPerm
            ? 'bg-[radial-gradient(65%_45%_at_50%_0%,rgba(225,29,72,0.22),transparent_70%),radial-gradient(45%_35%_at_50%_100%,rgba(127,29,29,0.12),transparent_70%)]'
            : 'bg-[radial-gradient(65%_45%_at_50%_0%,rgba(245,158,11,0.20),transparent_70%),radial-gradient(45%_35%_at_50%_100%,rgba(16,185,129,0.12),transparent_70%)]'
        }`}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 opacity-[0.045] bg-[radial-gradient(#ffffff_1px,transparent_1px)] [background-size:22px_22px]"
      />

      {/* Clean Top Bar */}
      <header className="relative z-10 flex items-center justify-between px-4 sm:px-6 pt-4 pb-2 shrink-0 max-w-[520px] w-full mx-auto">
        <button
          type="button"
          onClick={onLogout}
          aria-label={lang === 'en' ? 'Back to sign in' : 'Kembali ke masuk'}
          className="w-10 h-10 rounded-full bg-white/[0.07] hover:bg-white/[0.14] border border-white/10 flex items-center justify-center text-white/90 transition cursor-pointer"
        >
          <ArrowLeft className="w-4.5 h-4.5" />
        </button>

        <div className="inline-flex items-center gap-2">
          <XZLogo className="w-6 h-6" />
          <span className="text-[14.5px] font-extrabold tracking-tight text-white/95">
            XZChat
          </span>
        </div>

        <div className="w-10 h-10 flex items-center justify-end text-white/35">
          <Lock className="w-4 h-4" />
        </div>
      </header>

      {/* Main Centered Obsidian Card */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 sm:px-6 py-4">
        <div
          className={`w-full max-w-[440px] rounded-[30px] border p-6 sm:p-7 backdrop-blur-2xl shadow-[0_28px_80px_rgba(0,0,0,0.65)] ${
            isPerm
              ? 'bg-[#100c0e]/92 border-rose-500/20'
              : 'bg-[#0c1012]/92 border-amber-400/20'
          }`}
        >
          {/* Sculpted Concentric Status Emblem */}
          <div className="flex flex-col items-center text-center">
            <div className="relative mb-5 flex items-center justify-center">
              <div
                aria-hidden="true"
                className={`absolute w-32 h-32 rounded-full blur-2xl opacity-45 ${
                  isPerm ? 'bg-rose-600' : 'bg-amber-500 animate-pulse'
                }`}
              />
              <div
                className={`relative w-24 h-24 rounded-full p-[3px] shadow-2xl ${
                  isPerm
                    ? 'bg-gradient-to-b from-rose-400 via-rose-600 to-rose-950'
                    : 'bg-gradient-to-b from-amber-300 via-amber-500 to-emerald-700'
                }`}
              >
                <div className="w-full h-full rounded-full bg-[#0d1014] flex items-center justify-center border border-white/10">
                  <div className="w-[74px] h-[74px] rounded-full bg-white/[0.04] border border-white/10 flex items-center justify-center">
                    <UserRound className="w-10 h-10 text-white/88 stroke-[1.7]" />
                  </div>
                </div>
              </div>

              <div
                className={`absolute -bottom-1 -right-1 w-10 h-10 rounded-full flex items-center justify-center ring-[4px] ${
                  isPerm
                    ? 'bg-rose-600 ring-[#100c0e] shadow-[0_0_24px_rgba(225,29,72,0.55)]'
                    : 'bg-amber-500 ring-[#0c1012] shadow-[0_0_24px_rgba(245,158,11,0.5)]'
                }`}
              >
                {isPerm ? (
                  <Ban className="w-5 h-5 text-white stroke-[2.6]" />
                ) : (
                  <Clock className="w-5 h-5 text-[#171206] stroke-[2.6]" />
                )}
              </div>
            </div>

            <div
              className={`text-[10.5px] font-extrabold tracking-[0.18em] uppercase mb-2 ${
                isPerm ? 'text-rose-400' : 'text-amber-300'
              }`}
            >
              {isPerm
                ? lang === 'en'
                  ? 'Permanent Restriction'
                  : 'Akses Diblokir Permanen'
                : lang === 'en'
                  ? 'Temporary Restriction'
                  : 'Pembatasan Sementara'}
            </div>

            <h1 className="text-[23px] sm:text-[26px] font-extrabold leading-[1.18] tracking-tight text-white">
              {isPerm
                ? lang === 'en'
                  ? 'This account cannot use XZChat'
                  : 'Akun ini tidak bisa menggunakan XZChat'
                : lang === 'en'
                  ? 'Account Under Review'
                  : 'Peninjauan Akun'}
            </h1>

            <div className="mt-2.5 inline-flex items-center gap-1.5 text-[12.5px] text-white/55 font-medium">
              <CalendarClock className="w-3.5 h-3.5 shrink-0" />
              <span>
                {isPerm
                  ? `${lang === 'en' ? 'Suspended on' : 'Tanggal penangguhan'}: ${formatDateId(ban.bannedAt, lang)}`
                  : `${lang === 'en' ? 'Until' : 'Berakhir pada'}: ${formatDateId(ban.banUntil, lang)}`}
              </span>
            </div>
          </div>

          {/* Live Countdown Timer & Progress Bar for Temporary Ban */}
          {!isPerm && (
            <div className="mt-5 rounded-2xl bg-black/45 border border-white/[0.08] p-3.5">
              {remainingMs > 0 ? (
                <>
                  <div className="grid grid-cols-4 gap-2 text-center">
                    {[
                      { label: lang === 'en' ? 'DAYS' : 'HARI', val: timeParts.days },
                      { label: lang === 'en' ? 'HRS' : 'JAM', val: timeParts.hours },
                      { label: lang === 'en' ? 'MIN' : 'MNT', val: timeParts.mins },
                      { label: lang === 'en' ? 'SEC' : 'DTK', val: timeParts.secs },
                    ].map((item) => (
                      <div
                        key={item.label}
                        className="rounded-xl bg-white/[0.045] border border-white/[0.07] py-2.5 px-1"
                      >
                        <div className="text-[20px] font-extrabold font-mono leading-none text-amber-200 tabular-nums">
                          {item.val}
                        </div>
                        <div className="text-[9.5px] font-bold tracking-widest text-white/45 mt-1.5">
                          {item.label}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-3 h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-amber-400 to-emerald-400 transition-all duration-700"
                      style={{ width: `${Math.max(4, progressPct)}%` }}
                    />
                  </div>
                </>
              ) : (
                <div className="text-center py-2 text-[13px] font-bold text-emerald-300">
                  {lang === 'en'
                    ? 'Restriction time ended — tap Check Account Status below.'
                    : 'Masa pembatasan selesai — ketuk Periksa Status Akun di bawah.'}
                </div>
              )}
            </div>
          )}

          {/* Reason Inset Card */}
          {ban.banReason && (
            <div className="mt-4 rounded-2xl bg-white/[0.045] border border-white/[0.09] px-4 py-3 text-left">
              <div className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-white/45 mb-1">
                {lang === 'en' ? 'Restriction Reason' : 'Alasan Pembatasan'}
              </div>
              <div className="text-[13.5px] text-white/92 font-semibold leading-snug break-words">
                {ban.banReason}
              </div>
            </div>
          )}

          {/* Structured Policy Rows (WhatsApp clarity with refined icons) */}
          <div className="mt-5 flex flex-col gap-3.5 text-left border-t border-white/[0.08] pt-5">
            <div className="flex items-start gap-3.5">
              <div
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border ${
                  isPerm
                    ? 'bg-rose-500/12 border-rose-500/25 text-rose-300'
                    : 'bg-emerald-500/12 border-emerald-500/25 text-emerald-300'
                }`}
              >
                <ShieldAlert className="w-4 h-4" />
              </div>
              <p className="text-[12.5px] sm:text-[13px] leading-relaxed text-white/78 pt-0.5">
                {isPerm ? (
                  lang === 'en' ? (
                    <>
                      Recent account activity violated our{' '}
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
                    Access is temporarily paused while your account complies with our{' '}
                    <span className="text-emerald-400 font-semibold">Terms of Service</span>.
                  </>
                ) : (
                  <>
                    Akses ke XZChat dibatasi sementara sesuai{' '}
                    <span className="text-emerald-400 font-semibold">Ketentuan Layanan</span> kami.
                  </>
                )}
              </p>
            </div>

            <div className="flex items-start gap-3.5">
              <div
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border ${
                  isPerm
                    ? 'bg-white/[0.06] border-white/12 text-white/55'
                    : 'bg-amber-500/12 border-amber-400/25 text-amber-300'
                }`}
              >
                {isPerm ? <Ban className="w-4 h-4" /> : <Clock className="w-4 h-4" />}
              </div>
              <p className="text-[12.5px] sm:text-[13px] leading-relaxed text-white/78 pt-0.5">
                {isPerm
                  ? lang === 'en'
                    ? 'A review request is not available for this permanent restriction.'
                    : 'Permintaan peninjauan tidak tersedia untuk pemblokiran permanen.'
                  : lang === 'en'
                    ? 'Review is underway. Access reopens automatically when the timer ends or when lifted by Owner.'
                    : 'Peninjauan sedang berlangsung. Akses akan otomatis terbuka saat waktu selesai atau setelah dibuka Owner.'}
              </p>
            </div>
          </div>

          {statusNote && (
            <div className="mt-4 rounded-xl bg-amber-500/15 border border-amber-400/30 text-amber-200 px-3.5 py-2.5 text-[12.5px] font-semibold text-center">
              {statusNote}
            </div>
          )}

          {/* Action Buttons Inside Card */}
          <div className="mt-6 flex flex-col gap-2.5">
            {!isPerm && (
              <button
                type="button"
                disabled={checking}
                onClick={() => void handleCheck()}
                className="w-full min-h-[48px] rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-[#031b15] text-[14.5px] font-extrabold inline-flex items-center justify-center gap-2 shadow-[0_10px_28px_rgba(16,185,129,0.28)] transition cursor-pointer disabled:opacity-60"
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
              className={`w-full min-h-[46px] rounded-2xl text-[14px] font-bold inline-flex items-center justify-center gap-2 transition cursor-pointer ${
                isPerm
                  ? 'bg-rose-600/90 hover:bg-rose-500 text-white shadow-[0_10px_24px_rgba(225,29,72,0.28)]'
                  : 'bg-white/[0.06] hover:bg-white/[0.12] text-white/90 border border-white/12'
              }`}
            >
              <LogOut className="w-4 h-4" />
              <span>{lang === 'en' ? 'Sign Out' : 'Keluar dari Akun'}</span>
            </button>
          </div>
        </div>
      </main>

      <footer className="relative z-10 pb-5 pt-1 text-center text-[11px] font-semibold tracking-wide text-white/30 shrink-0">
        XZChat Security &amp; Account Protection
      </footer>
    </div>
  );
};
