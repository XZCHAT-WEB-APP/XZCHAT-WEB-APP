import React, { useCallback, useEffect, useState } from 'react';
import { Megaphone, RefreshCw, ShieldCheck } from 'lucide-react';
import type { AppLang, MaintenanceInfo } from '../types/xzchat';
import { WHATSAPP_CHANNEL_URL } from '../utils/chatLogic';
import { XZLogo } from './BrandMark';

interface MaintenanceScreenProps {
  info: MaintenanceInfo;
  lang: AppLang;
  onCheckStatus: () => Promise<{ stillMaintenance: boolean; message?: string }>;
  onOpenTeamLogin: () => void;
}

/** Crisp HD Hard-Hat + Gear + Wrench circular maintenance emblem */
function MaintenanceEmblem() {
  return (
    <div className="relative mx-auto w-[92px] h-[92px] flex items-center justify-center">
      {/* Subtle warm radial aura directly tied to the amber ring */}
      <div
        className="absolute inset-[-10px] rounded-full bg-amber-500/20 blur-xl pointer-events-none"
        aria-hidden="true"
      />
      <div className="relative w-[88px] h-[88px] rounded-full p-[2.5px] bg-gradient-to-b from-amber-300 via-amber-400 to-orange-500 shadow-[0_10px_28px_rgba(245,158,11,0.28)]">
        <div className="w-full h-full rounded-full bg-[#0b1320] flex items-center justify-center">
          <svg
            viewBox="0 0 64 64"
            className="w-12 h-12"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            {/* Top gear */}
            <g stroke="#fbbf24" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="44" cy="18" r="3.2" />
              <path d="M44 12.2v1.6M44 22.2v1.6M38.2 18h1.6M48.2 18h1.6M39.9 13.9l1.1 1.1M47 21l1.1 1.1M48.1 13.9L47 15M41 21l-1.1 1.1" />
            </g>
            {/* Hard hat */}
            <path
              d="M17 37.5c0-8.3 6.3-14.5 14-14.5s14 6.2 14 14.5"
              stroke="#fbbf24"
              strokeWidth="2.8"
              strokeLinecap="round"
            />
            <path
              d="M27.5 23.2v-2.4c0-1.2 1-2.2 2.2-2.2h2.6c1.2 0 2.2 1 2.2 2.2v2.4"
              stroke="#fde047"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
            <path d="M24 26.5v10M38 26.5v10" stroke="#fbbf24" strokeWidth="2" strokeLinecap="round" opacity="0.7" />
            <rect x="13.5" y="37" width="35" height="4.8" rx="2.4" stroke="#fbbf24" strokeWidth="2.6" fill="#18202c" />
            {/* Small wrench bottom-right */}
            <path
              d="M44.5 46.8l4.4-4.4a3.4 3.4 0 0 1-3.9 5.5l-5 5a1.5 1.5 0 1 1-2.1-2.1l5-5a3.4 3.4 0 0 1 1.6 1z"
              stroke="#fb923c"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      </div>
    </div>
  );
}

export const MaintenanceScreen: React.FC<MaintenanceScreenProps> = ({
  info,
  lang,
  onCheckStatus,
  onOpenTeamLogin,
}) => {
  const [checking, setChecking] = useState(false);
  const [lastChecked, setLastChecked] = useState<number>(Date.now());
  const [feedback, setFeedback] = useState('');

  const channelUrl = info.whatsappChannelUrl || WHATSAPP_CHANNEL_URL;

  const runCheck = useCallback(
    async (manual: boolean) => {
      if (checking) return;
      setChecking(true);
      if (manual) setFeedback('');
      try {
        const res = await onCheckStatus();
        setLastChecked(Date.now());
        if (res.stillMaintenance && manual) {
          setFeedback(
            res.message ||
              (lang === 'en'
                ? 'Still under maintenance. We will unlock automatically when ready.'
                : 'Masih dalam pemeliharaan. Halaman otomatis terbuka saat selesai.')
          );
        }
      } finally {
        setChecking(false);
      }
    },
    [checking, lang, onCheckStatus]
  );

  // Live auto-poll every 15s so users unlock immediately once Maintenance ends
  useEffect(() => {
    const id = window.setInterval(() => {
      void runCheck(false);
    }, 15_000);
    return () => window.clearInterval(id);
  }, [runCheck]);

  const formattedTime = new Date(lastChecked).toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  const updatedLabel = info.updatedAt
    ? new Date(info.updatedAt).toLocaleString('id-ID', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  return (
    <div
      className="fixed inset-0 z-[260] bg-[#060a0f] text-slate-100 flex flex-col items-center overflow-y-auto px-4 py-6 sm:py-8"
      style={{
        backgroundImage:
          'radial-gradient(ellipse 60% 42% at 50% 0%, rgba(245, 158, 11, 0.16), transparent 68%), radial-gradient(ellipse 48% 36% at 50% 100%, rgba(16, 185, 129, 0.11), transparent 70%), radial-gradient(rgba(148, 163, 184, 0.12) 1px, transparent 1px)',
        backgroundSize: '100% 100%, 100% 100%, 26px 26px',
      }}
      role="alertdialog"
      aria-modal="true"
      aria-label="Maintenance XZChat"
    >
      {/* Clean top brand mark */}
      <div className="mb-5 sm:mb-6 inline-flex items-center gap-2.5 select-none shrink-0">
        <XZLogo className="w-7 h-7" />
        <span className="text-[17px] font-extrabold tracking-tight text-white">XZChat</span>
      </div>

      {/* Beloved centered single dark rounded card — upgraded to HD polish */}
      <main className="relative w-full max-w-[450px] my-auto rounded-[28px] bg-[#0c1420]/95 border border-amber-400/20 shadow-[0_28px_80px_rgba(0,0,0,0.65),0_0_0_1px_rgba(255,255,255,0.03)_inset] px-6 py-7 sm:px-9 sm:py-9 text-center overflow-hidden">
        {/* Crisp thin amber top edge highlight */}
        <div
          className="absolute inset-x-10 top-0 h-[1.5px] bg-gradient-to-r from-transparent via-amber-400/75 to-transparent pointer-events-none"
          aria-hidden="true"
        />

        <MaintenanceEmblem />

        <div className="mt-5 text-[11px] font-extrabold tracking-[0.2em] uppercase text-amber-400">
          {lang === 'en' ? 'SYSTEM UNDER MAINTENANCE' : 'SISTEM SEDANG DIPERBAIKI'}
        </div>

        <h1 className="mt-1.5 text-[32px] sm:text-[36px] font-black tracking-[-0.025em] leading-[1.08] text-white">
          MAINTENANCE
        </h1>

        <p className="mt-3 text-[14.5px] sm:text-[15px] font-bold leading-[1.45] text-slate-100 [text-wrap:balance]">
          {info.message ||
            (lang === 'en'
              ? 'System is under maintenance. Follow updates on our official WhatsApp channel.'
              : 'System sedang maintenance. Tunggu info di saluran WhatsApp resmi.')}
        </p>

        <p className="mt-2 text-[13px] leading-[1.6] text-slate-400 max-w-[340px] mx-auto">
          {lang === 'en'
            ? 'All XZChat features are temporarily locked. Chats, calls, stories, and AI services are paused until maintenance completes.'
            : 'Semua fitur XZChat dikunci sementara. Chat, panggilan, story, dan layanan AI tidak dapat diakses hingga pemeliharaan selesai.'}
        </p>

        {/* Compact inline status pill strip */}
        <div className="mt-5 inline-flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 px-3.5 py-2 rounded-full bg-white/[0.03] border border-white/[0.07] text-[11.5px] font-medium text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
            Chat & Grup
          </span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
            Call / VC
          </span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
            Story & AI
          </span>
        </div>

        {/* Actions */}
        <div className="mt-6 flex flex-col gap-3">
          <a
            href={channelUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full min-h-[50px] px-5 rounded-[14px] bg-[#22c55e] hover:bg-[#27d367] active:scale-[0.99] text-[#052310] text-[14.5px] font-extrabold tracking-[0.01em] inline-flex items-center justify-center gap-2.5 shadow-[0_8px_24px_rgba(34,197,94,0.28)] transition-all whitespace-nowrap"
          >
            <Megaphone className="w-4.5 h-4.5 stroke-[2.3]" />
            <span>JOIN XZCHAT PROJECT</span>
          </a>

          <button
            type="button"
            onClick={() => void runCheck(true)}
            disabled={checking}
            className="w-full min-h-[46px] px-5 rounded-[14px] bg-[#141f2e] hover:bg-[#19273a] border border-slate-700/80 text-sky-400 hover:text-sky-300 text-[13.5px] font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} />
            <span>
              {checking
                ? lang === 'en'
                  ? 'Checking status…'
                  : 'Memeriksa status…'
                : lang === 'en'
                  ? 'Check status again'
                  : 'Cek status lagi'}
            </span>
          </button>
        </div>

        {feedback && (
          <p className="mt-3 text-[12px] text-amber-300/90 leading-snug" role="status">
            {feedback}
          </p>
        )}

        <div className="mt-4 text-[12px] text-slate-500 tabular-nums">
          {lang === 'en' ? 'Last checked:' : 'Terakhir dicek:'} {formattedTime}
          {updatedLabel ? ` · ${lang === 'en' ? 'Updated' : 'Diperbarui'} ${updatedLabel}` : ''}
        </div>

        <div className="mt-5 pt-4 border-t border-white/[0.08]">
          <button
            type="button"
            onClick={onOpenTeamLogin}
            className="inline-flex items-center justify-center gap-2 text-[13px] font-semibold text-slate-300 hover:text-white transition-colors cursor-pointer py-1 px-2"
          >
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>Login Owner / Tangan Kanan Kiri</span>
          </button>
        </div>
      </main>
    </div>
  );
};
