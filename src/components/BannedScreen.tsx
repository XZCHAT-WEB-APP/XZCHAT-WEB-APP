import React, { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Clock,
  ExternalLink,
  LogOut,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import type { AppLang, BanInfo } from '../types/xzchat';
import { WHATSAPP_CHANNEL_URL } from '../utils/chatLogic';
import { XZLogo } from './BrandMark';

interface BannedScreenProps {
  ban: BanInfo;
  lang: AppLang;
  onCheckStatus: () => Promise<boolean>;
  onLogout: () => void;
}

function splitRemaining(ms: number) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return {
    days: String(days).padStart(2, '0'),
    hours: String(hours).padStart(2, '0'),
    mins: String(mins).padStart(2, '0'),
    secs: String(secs).padStart(2, '0'),
  };
}

/** Crisp HD circular status emblem matching the Maintenance single-card family */
function BanEmblem({ permanent }: { permanent: boolean }) {
  return (
    <div className="relative mx-auto w-[92px] h-[92px] flex items-center justify-center">
      <div
        className={`absolute inset-[-10px] rounded-full blur-xl pointer-events-none ${
          permanent ? 'bg-red-500/22' : 'bg-amber-500/20'
        }`}
        aria-hidden="true"
      />
      <div
        className={`relative w-[88px] h-[88px] rounded-full p-[2.5px] ${
          permanent
            ? 'bg-gradient-to-b from-red-400 via-rose-500 to-red-700 shadow-[0_10px_28px_rgba(239,68,68,0.3)]'
            : 'bg-gradient-to-b from-amber-300 via-amber-400 to-orange-500 shadow-[0_10px_28px_rgba(245,158,11,0.28)]'
        }`}
      >
        <div className="w-full h-full rounded-full bg-[#0b1320] flex items-center justify-center">
          {permanent ? (
            <Ban className="w-10 h-10 text-red-400 stroke-[2.2]" />
          ) : (
            <Clock className="w-10 h-10 text-amber-400 stroke-[2.2]" />
          )}
        </div>
      </div>
    </div>
  );
}

export const BannedScreen: React.FC<BannedScreenProps> = ({
  ban,
  lang,
  onCheckStatus,
  onLogout,
}) => {
  const [now, setNow] = useState(() => Date.now());
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (ban.permanent) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [ban.permanent]);

  const remainingMs = ban.permanent ? 0 : Math.max(0, ban.banUntil - now);
  const timeParts = useMemo(() => splitRemaining(remainingMs), [remainingMs]);

  const totalDuration = useMemo(() => {
    if (ban.permanent || !ban.bannedAt || ban.banUntil <= ban.bannedAt) {
      return Math.max(remainingMs, 1);
    }
    return ban.banUntil - ban.bannedAt;
  }, [ban.permanent, ban.bannedAt, ban.banUntil, remainingMs]);

  const progressPct = ban.permanent
    ? 100
    : Math.max(0, Math.min(100, ((totalDuration - remainingMs) / totalDuration) * 100));

  const requestDate = useMemo(() => {
    const ts = ban.bannedAt || Date.now();
    return new Date(ts).toLocaleString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }, [ban.bannedAt]);

  const expiresDate = useMemo(() => {
    if (ban.permanent || !ban.banUntil) return '';
    return new Date(ban.banUntil).toLocaleString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }, [ban.permanent, ban.banUntil]);

  const handleCheck = async () => {
    if (checking) return;
    setChecking(true);
    setNotice('');
    try {
      const stillBanned = await onCheckStatus();
      if (stillBanned) {
        setNotice(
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
      className="fixed inset-0 z-[250] bg-[#060a0f] text-slate-100 flex flex-col items-center overflow-y-auto px-4 py-6 sm:py-8"
      style={{
        backgroundImage: isPerm
          ? 'radial-gradient(ellipse 60% 42% at 50% 0%, rgba(239, 68, 68, 0.17), transparent 68%), radial-gradient(ellipse 46% 36% at 50% 100%, rgba(15, 23, 42, 0.55), transparent 72%), radial-gradient(rgba(148, 163, 184, 0.11) 1px, transparent 1px)'
          : 'radial-gradient(ellipse 60% 42% at 50% 0%, rgba(245, 158, 11, 0.16), transparent 68%), radial-gradient(ellipse 48% 36% at 50% 100%, rgba(16, 185, 129, 0.1), transparent 70%), radial-gradient(rgba(148, 163, 184, 0.11) 1px, transparent 1px)',
        backgroundSize: '100% 100%, 100% 100%, 26px 26px',
      }}
      role="alertdialog"
      aria-modal="true"
      aria-label={isPerm ? 'Akun diban permanen' : 'Peninjauan Akun'}
    >
      {/* Clean top brand mark */}
      <div className="mb-5 sm:mb-6 inline-flex items-center gap-2.5 select-none shrink-0">
        <XZLogo className="w-7 h-7" />
        <span className="text-[17px] font-extrabold tracking-tight text-white">XZChat</span>
      </div>

      {/* Centered single dark rounded card matching Maintenance reference */}
      <main
        className={`relative w-full max-w-[450px] my-auto rounded-[28px] bg-[#0c1420]/95 shadow-[0_28px_80px_rgba(0,0,0,0.68),0_0_0_1px_rgba(255,255,255,0.03)_inset] px-6 py-7 sm:px-9 sm:py-8 text-center overflow-hidden border ${
          isPerm ? 'border-red-500/25' : 'border-amber-400/22'
        }`}
      >
        {/* Crisp top edge highlight */}
        <div
          className={`absolute inset-x-10 top-0 h-[1.5px] bg-gradient-to-r from-transparent to-transparent pointer-events-none ${
            isPerm ? 'via-red-400/80' : 'via-amber-400/75'
          }`}
          aria-hidden="true"
        />

        <BanEmblem permanent={isPerm} />

        <div
          className={`mt-5 text-[11px] font-extrabold tracking-[0.2em] uppercase ${
            isPerm ? 'text-red-400' : 'text-amber-400'
          }`}
        >
          {isPerm
            ? lang === 'en'
              ? 'PERMANENTLY SUSPENDED'
              : 'AKUN DIBLOKIR PERMANEN'
            : lang === 'en'
              ? 'ACCOUNT UNDER REVIEW'
              : 'AKUN SEDANG DITINJAU'}
        </div>

        <h1 className="mt-1.5 text-[26px] sm:text-[29px] font-black tracking-[-0.02em] leading-[1.16] text-white [text-wrap:balance]">
          {isPerm
            ? lang === 'en'
              ? 'This account cannot use XZChat'
              : 'Akun ini tidak bisa menggunakan XZChat'
            : lang === 'en'
              ? 'Account under review'
              : 'Peninjauan Akun'}
        </h1>

        <p className="mt-2.5 text-[13.5px] leading-[1.58] text-slate-400 max-w-[360px] mx-auto">
          {isPerm
            ? lang === 'en'
              ? 'Recent account activity violated our Terms of Service. A review request is not available.'
              : 'Aktivitas akun terbaru tidak mematuhi Ketentuan Layanan kami. Permintaan peninjauan tidak tersedia.'
            : lang === 'en'
              ? 'Access is temporarily paused while your account is reviewed. It reopens automatically when time expires or when lifted by the Owner.'
              : 'Akses akun dibatasi sementara selama masa peninjauan. Akun otomatis terbuka saat waktu berakhir atau dibuka Owner.'}
        </p>

        {/* Compact crisp countdown for temporary review */}
        {!isPerm && (
          <div className="mt-5">
            {remainingMs > 0 ? (
              <>
                <div className="grid grid-cols-4 gap-2">
                  {[
                    { label: lang === 'en' ? 'days' : 'hari', val: timeParts.days },
                    { label: lang === 'en' ? 'hrs' : 'jam', val: timeParts.hours },
                    { label: lang === 'en' ? 'min' : 'mnt', val: timeParts.mins },
                    { label: lang === 'en' ? 'sec' : 'dtk', val: timeParts.secs },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="rounded-xl bg-[#111c2b] border border-amber-400/18 py-2.5 px-1"
                    >
                      <div className="text-[22px] sm:text-[24px] font-black leading-none text-white tabular-nums tracking-tight">
                        {item.val}
                      </div>
                      <div className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-amber-300/75 mt-1">
                        {item.label}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="mt-3 h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-amber-500 to-yellow-300 transition-all duration-700"
                    style={{ width: `${Math.max(4, progressPct)}%` }}
                  />
                </div>
                {expiresDate && (
                  <div className="mt-2 text-[11.5px] text-slate-400 tabular-nums">
                    {lang === 'en' ? 'Ends:' : 'Berakhir:'} {expiresDate}
                  </div>
                )}
              </>
            ) : (
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/25 px-4 py-3 text-[13px] font-semibold text-emerald-300">
                {lang === 'en'
                  ? 'Review period ended. Tap Check Account Status to unlock.'
                  : 'Masa peninjauan selesai. Tekan Periksa Status Akun untuk masuk.'}
              </div>
            )}
          </div>
        )}

        {/* Reason & policy box (WhatsApp clarity inside single card) */}
        <div className="mt-5 rounded-2xl bg-[#101927] border border-white/[0.07] p-4 text-left space-y-2.5">
          <div className="flex items-start gap-2.5">
            <ShieldAlert
              className={`w-4 h-4 shrink-0 mt-0.5 ${isPerm ? 'text-red-400' : 'text-amber-400'}`}
            />
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-[0.08em] text-slate-400">
                {lang === 'en' ? 'Reason' : 'Alasan'}
              </div>
              <div className="text-[13px] text-slate-100 leading-snug break-words mt-0.5">
                {ban.banReason ||
                  (lang === 'en'
                    ? 'Violation of XZChat Terms of Service.'
                    : 'Melanggar Ketentuan Layanan XZChat.')}
              </div>
            </div>
          </div>

          <div className="pt-2.5 border-t border-white/[0.06] flex items-center justify-between gap-2 text-[11.5px] text-slate-400 tabular-nums">
            <span>{isPerm ? (lang === 'en' ? 'Suspended' : 'Ditangguhkan') : (lang === 'en' ? 'Started' : 'Dimulai')}</span>
            <span className="text-slate-300 font-medium">{requestDate}</span>
          </div>
        </div>

        {/* Actions */}
        <div className="mt-5 flex flex-col gap-2.5">
          {!isPerm && (
            <button
              type="button"
              onClick={() => void handleCheck()}
              disabled={checking}
              className="w-full min-h-[48px] px-5 rounded-[14px] bg-[#22c55e] hover:bg-[#27d367] active:scale-[0.99] text-[#052310] text-[14px] font-extrabold inline-flex items-center justify-center gap-2 shadow-[0_8px_24px_rgba(34,197,94,0.25)] transition-all disabled:opacity-60 cursor-pointer whitespace-nowrap"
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
            className={`w-full min-h-[46px] px-5 rounded-[14px] text-[13.5px] font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
              isPerm
                ? 'bg-red-500/90 hover:bg-red-500 text-white shadow-[0_8px_24px_rgba(239,68,68,0.25)]'
                : 'bg-[#141f2e] hover:bg-[#19273a] border border-slate-700/80 text-slate-200'
            }`}
          >
            <LogOut className="w-4 h-4" />
            <span>{lang === 'en' ? 'Sign out' : 'Keluar dari akun'}</span>
          </button>
        </div>

        {notice && (
          <p className="mt-3 text-[12px] text-amber-300/90 leading-snug" role="status">
            {notice}
          </p>
        )}

        <div className="mt-5 pt-4 border-t border-white/[0.08]">
          <a
            href={WHATSAPP_CHANNEL_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-1.5 text-[12px] font-medium text-slate-400 hover:text-emerald-400 transition-colors"
          >
            <span>{lang === 'en' ? 'Official XZChat channel' : 'Saluran resmi XZChat'}</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </main>
    </div>
  );
};
