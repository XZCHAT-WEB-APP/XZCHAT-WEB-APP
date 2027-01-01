import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowUpRight, Ban, Clock, LogOut, RefreshCw } from 'lucide-react';
import { XZLogo } from './BrandMark';
import { WHATSAPP_CHANNEL_URL } from '../utils/chatLogic';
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
            ? 'Your account is still under review. Please try again later.'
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
      className="fixed inset-0 z-[250] bg-[#0e0f10] text-[#f2f3f5] flex flex-col justify-between overflow-y-auto"
      role="alertdialog"
      aria-modal="true"
      aria-label={isPerm ? 'Akun diban permanen' : 'Peninjauan Akun'}
    >
      {/* Minimal clean header */}
      <header className="w-full max-w-[1040px] mx-auto px-6 sm:px-10 pt-6 pb-4 flex items-center justify-between shrink-0">
        <div className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <XZLogo className="w-6 h-6" />
          <span className="text-[15px] font-bold tracking-tight text-[#f2f3f5]">XZChat</span>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="inline-flex items-center gap-2 text-[13px] font-medium text-[#9aa0a6] hover:text-[#f2f3f5] transition-colors whitespace-nowrap shrink-0 cursor-pointer py-2 px-1"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{lang === 'en' ? 'Back to sign in' : 'Kembali ke masuk'}</span>
        </button>
      </header>

      {/* Editorial 2-column centered layout */}
      <main className="flex-1 w-full max-w-[1040px] mx-auto px-6 sm:px-10 py-10 sm:py-16 flex items-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-[1.15fr_0.85fr] gap-12 lg:gap-16 items-start">
          {/* Left column: clear status statement */}
          <div className="max-w-[540px]">
            <div
              className={`w-11 h-11 rounded-xl bg-[#1a1c1f] border border-white/[0.08] flex items-center justify-center mb-7 ${
                isPerm ? 'text-[#f87171]' : 'text-[#eab308]'
              }`}
            >
              {isPerm ? <Ban className="w-5 h-5 stroke-[1.9]" /> : <Clock className="w-5 h-5 stroke-[1.9]" />}
            </div>

            <h1 className="text-[clamp(1.95rem,3.4vw,2.75rem)] font-bold tracking-[-0.025em] leading-[1.14] text-[#f5f6f7] [text-wrap:balance]">
              {isPerm
                ? lang === 'en'
                  ? 'This account cannot use XZChat'
                  : 'Akun ini tidak bisa menggunakan XZChat'
                : lang === 'en'
                  ? 'Account under review'
                  : 'Peninjauan Akun'}
            </h1>

            <p className="mt-5 text-[15.5px] leading-[1.65] text-[#c8ccd1]">
              {isPerm
                ? lang === 'en'
                  ? 'Recent account activity violated our Terms of Service. A review request is not available for this permanent restriction.'
                  : 'Aktivitas akun terbaru tidak mematuhi Ketentuan Layanan kami. Permintaan peninjauan tidak tersedia untuk pemblokiran permanen.'
                : lang === 'en'
                  ? 'Access is temporarily paused while your account is reviewed. Access reopens automatically when the timer ends or when lifted by the Owner.'
                  : 'Akses akun dibatasi sementara selama masa peninjauan. Akses akan otomatis terbuka saat waktu berakhir atau setelah dibuka Owner.'}
            </p>

            {/* Unboxed hairline-separated countdown for temporary restriction */}
            {!isPerm && (
              <div className="mt-8 pt-6 border-t border-white/[0.08]">
                {remainingMs > 0 ? (
                  <>
                    <div className="grid grid-cols-4 divide-x divide-white/[0.09] text-left">
                      {[
                        { label: lang === 'en' ? 'days' : 'hari', val: timeParts.days },
                        { label: lang === 'en' ? 'hours' : 'jam', val: timeParts.hours },
                        { label: lang === 'en' ? 'min' : 'mnt', val: timeParts.mins },
                        { label: lang === 'en' ? 'sec' : 'dtk', val: timeParts.secs },
                      ].map((item, idx) => (
                        <div key={item.label} className={idx === 0 ? 'pr-3 sm:pr-5' : 'px-3 sm:px-5'}>
                          <div className="text-[28px] sm:text-[34px] font-bold leading-none text-[#f5f6f7] tabular-nums tracking-tight">
                            {item.val}
                          </div>
                          <div className="text-[12px] text-[#7c8288] mt-1.5">{item.label}</div>
                        </div>
                      ))}
                    </div>
                    <div className="mt-5 h-[2px] w-full bg-white/[0.1] overflow-hidden">
                      <div
                        className="h-full bg-[#eab308] transition-all duration-700"
                        style={{ width: `${Math.max(3, progressPct)}%` }}
                      />
                    </div>
                  </>
                ) : (
                  <p className="text-[14.5px] font-medium text-[#25D366]">
                    {lang === 'en'
                      ? 'The review period has ended. Check your account status to sign back in.'
                      : 'Masa peninjauan telah selesai. Periksa status akun untuk masuk kembali.'}
                  </p>
                )}
              </div>
            )}

            <div className="mt-7 pt-5 border-t border-white/[0.08] flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-[#7c8288] tabular-nums">
              <span>
                {isPerm
                  ? lang === 'en'
                    ? 'Permanent ban'
                    : 'Pemblokiran permanen'
                  : lang === 'en'
                    ? 'Temporary review'
                    : 'Peninjauan sementara'}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {isPerm
                  ? `${lang === 'en' ? 'Suspended' : 'Ditangguhkan'} ${formatDateId(ban.bannedAt, lang)}`
                  : `${lang === 'en' ? 'Ends' : 'Berakhir'} ${formatDateId(ban.banUntil, lang)}`}
              </span>
            </div>
          </div>

          {/* Right column: restrained matte details & action panel */}
          <div className="w-full rounded-2xl bg-[#151719] border border-white/[0.08] p-6 sm:p-7">
            <h2 className="text-[14px] font-semibold text-[#e6e8eb] mb-4">
              {lang === 'en' ? 'Account details' : 'Ringkasan pembatasan'}
            </h2>

            <div className="divide-y divide-white/[0.07] border-y border-white/[0.07]">
              {ban.banReason && (
                <div className="py-3.5 text-[13.5px]">
                  <div className="text-[#7c8288] text-[12px] mb-1">
                    {lang === 'en' ? 'Reason' : 'Alasan'}
                  </div>
                  <div className="text-[#f2f3f5] font-medium leading-snug break-words">
                    {ban.banReason}
                  </div>
                </div>
              )}

              <div className="py-3.5 text-[13.5px]">
                <div className="text-[#7c8288] text-[12px] mb-1">
                  {lang === 'en' ? 'Policy reference' : 'Ketentuan'}
                </div>
                <div className="text-[#c8ccd1] leading-relaxed">
                  {isPerm
                    ? lang === 'en'
                      ? 'Activity violated XZChat Terms of Service.'
                      : 'Aktivitas tidak mematuhi Ketentuan Layanan XZChat.'
                    : lang === 'en'
                      ? 'Temporary pause under XZChat Terms of Service.'
                      : 'Pembatasan sementara sesuai Ketentuan Layanan XZChat.'}
                </div>
              </div>

              <div className="py-3.5 text-[13.5px]">
                <div className="text-[#7c8288] text-[12px] mb-1">
                  {lang === 'en' ? 'Review availability' : 'Status peninjauan'}
                </div>
                <div className="text-[#c8ccd1] leading-relaxed">
                  {isPerm
                    ? lang === 'en'
                      ? 'Review requests are not available.'
                      : 'Permintaan peninjauan tidak tersedia.'
                    : lang === 'en'
                      ? 'Review is in progress and lifts automatically when cleared.'
                      : 'Sedang ditinjau dan akan terbuka otomatis saat selesai.'}
                </div>
              </div>
            </div>

            {statusNote && (
              <p className="mt-4 text-[12.5px] leading-relaxed text-[#d4a72c]">{statusNote}</p>
            )}

            <div className="mt-6 flex flex-col gap-3">
              {!isPerm && (
                <button
                  type="button"
                  disabled={checking}
                  onClick={() => void handleCheck()}
                  className="w-full min-h-[48px] px-5 rounded-xl bg-[#25D366] hover:bg-[#2be06f] text-[#052010] text-[14px] font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} />
                  <span>
                    {checking
                      ? lang === 'en'
                        ? 'Checking…'
                        : 'Memeriksa…'
                      : lang === 'en'
                        ? 'Check account status'
                        : 'Periksa status akun'}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={onLogout}
                className={`w-full min-h-[46px] px-5 rounded-xl text-[14px] font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                  isPerm
                    ? 'bg-[#e5e7eb] hover:bg-white text-[#111315]'
                    : 'bg-transparent hover:bg-white/[0.05] border border-white/[0.12] text-[#e6e8eb]'
                }`}
              >
                <LogOut className="w-4 h-4" />
                <span>{lang === 'en' ? 'Sign out' : 'Keluar dari akun'}</span>
              </button>
            </div>
          </div>
        </div>
      </main>

      <footer className="w-full max-w-[1040px] mx-auto px-6 sm:px-10 py-5 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-3 text-[12px] text-[#6d737a] shrink-0">
        <span>XZChat</span>
        <a
          href={WHATSAPP_CHANNEL_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 hover:text-[#c8ccd1] transition-colors"
        >
          <span>{lang === 'en' ? 'Official channel' : 'Saluran resmi'}</span>
          <ArrowUpRight className="w-3.5 h-3.5" />
        </a>
      </footer>
    </div>
  );
};
