import React, { useEffect, useState } from 'react';
import {
  HardHat,
  Megaphone,
  RefreshCw,
  Settings,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { XZLogo } from './BrandMark';
import { WHATSAPP_CHANNEL_URL } from '../utils/chatLogic';
import type { AppLang, MaintenanceInfo } from '../types/xzchat';

interface MaintenanceScreenProps {
  info: MaintenanceInfo;
  lang: AppLang;
  onCheckStatus: () => Promise<{ stillMaintenance: boolean; message?: string }>;
  onOpenTeamLogin: () => void;
}

export const MaintenanceScreen: React.FC<MaintenanceScreenProps> = ({
  info,
  lang,
  onCheckStatus,
  onOpenTeamLogin,
}) => {
  const [checking, setChecking] = useState(false);
  const [lastChecked, setLastChecked] = useState<Date>(() => new Date());
  const [statusFeedback, setStatusFeedback] = useState('');

  const runCheck = async (silent = false) => {
    if (!silent) {
      setChecking(true);
      setStatusFeedback('');
    }
    try {
      const res = await onCheckStatus();
      setLastChecked(new Date());
      if (!silent && res.stillMaintenance) {
        setStatusFeedback(
          lang === 'en'
            ? 'Still under maintenance. We will keep checking automatically.'
            : 'Sistem masih dalam pemeliharaan. Status diperbarui otomatis.'
        );
      }
    } finally {
      if (!silent) setChecking(false);
    }
  };

  // Live auto-refresh every 15 seconds so users unlock automatically once maintenance ends
  useEffect(() => {
    const id = window.setInterval(() => {
      void runCheck(true);
    }, 15_000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const channelUrl = info.whatsappChannelUrl || WHATSAPP_CHANNEL_URL;
  const formattedTime = lastChecked.toLocaleTimeString(lang === 'en' ? 'en-US' : 'id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  return (
    <div
      className="fixed inset-0 z-[260] bg-[#070b11] text-white flex flex-col justify-between overflow-y-auto select-none"
      role="alertdialog"
      aria-modal="true"
      aria-label="Maintenance XZChat"
    >
      {/* Ambient Obsidian Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(65%_45%_at_50%_0%,rgba(245,158,11,0.18),transparent_70%),radial-gradient(50%_40%_at_50%_100%,rgba(16,185,129,0.14),transparent_70%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 opacity-[0.04] bg-[radial-gradient(#ffffff_1px,transparent_1px)] [background-size:22px_22px]"
      />

      {/* Minimal Top Brand Bar */}
      <header className="relative z-10 flex items-center justify-center px-5 pt-5 pb-2 shrink-0">
        <div className="inline-flex items-center gap-2">
          <XZLogo className="w-6 h-6" />
          <span className="text-[14.5px] font-extrabold tracking-tight text-white/95">
            XZChat
          </span>
        </div>
      </header>

      {/* Center Maintenance Card */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 sm:px-6 py-6">
        <div className="w-full max-w-[430px] rounded-[30px] bg-[#0f1622]/92 border border-amber-400/20 p-6 sm:p-8 backdrop-blur-2xl shadow-[0_28px_80px_rgba(0,0,0,0.65)] text-center flex flex-col items-center">
          {/* Sculpted Hardhat & Gears Emblem */}
          <div className="relative mb-5 flex items-center justify-center">
            <div
              aria-hidden="true"
              className="absolute w-32 h-32 rounded-full bg-amber-500/25 blur-2xl animate-pulse"
            />
            <div className="relative w-24 h-24 rounded-full p-[3px] bg-gradient-to-b from-amber-300 via-amber-500 to-orange-700 shadow-2xl">
              <div className="w-full h-full rounded-full bg-[#101826] border border-white/10 flex items-center justify-center relative">
                <HardHat className="w-11 h-11 text-amber-400 stroke-[2]" />
                <Settings
                  className="w-5 h-5 text-amber-300 absolute top-2.5 right-2.5 animate-spin"
                  style={{ animationDuration: '9s' }}
                />
                <Wrench className="w-4 h-4 text-orange-300 absolute bottom-3 right-3" />
              </div>
            </div>
          </div>

          <div className="text-[10.5px] font-extrabold tracking-[0.2em] uppercase text-amber-300 mb-2">
            {lang === 'en' ? 'System Upgrade' : 'Sistem Sedang Diperbaiki'}
          </div>

          <h1 className="text-[28px] sm:text-[32px] font-extrabold tracking-tight text-white leading-none">
            MAINTENANCE
          </h1>

          <p className="mt-4 text-[14px] leading-relaxed text-white/88 font-semibold max-w-[34ch]">
            {info.message ||
              (lang === 'en'
                ? 'System is under maintenance. Follow updates on our official WhatsApp channel.'
                : 'System sedang maintenance. Tunggu info di saluran WhatsApp resmi.')}
          </p>

          <p className="mt-2.5 text-[12.5px] leading-relaxed text-white/55 max-w-[36ch]">
            {lang === 'en'
              ? 'All XZChat features are temporarily locked. Chat, calls, stories, and AI services are unavailable until maintenance finishes.'
              : 'Semua fitur XZChat dikunci sementara. Chat, panggilan, story, dan layanan AI tidak dapat diakses hingga pemeliharaan selesai.'}
          </p>

          {/* Primary Bright Emerald WhatsApp Channel Button */}
          <a
            href={channelUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-7 w-full min-h-[52px] rounded-2xl bg-gradient-to-r from-[#22c55e] to-[#16a34a] hover:from-[#4ade80] hover:to-[#22c55e] text-[#032310] text-[14px] font-extrabold tracking-wide uppercase inline-flex items-center justify-center gap-2.5 shadow-[0_12px_32px_rgba(34,197,94,0.34)] transition cursor-pointer active:scale-[0.99]"
          >
            <Megaphone className="w-4.5 h-4.5 stroke-[2.4]" />
            <span>JOIN XZCHAT PROJECT</span>
          </a>

          {/* Live Status Check Button */}
          <button
            type="button"
            disabled={checking}
            onClick={() => void runCheck(false)}
            className="mt-5 w-full min-h-[44px] rounded-2xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/12 text-sky-300 hover:text-sky-200 text-[13.5px] font-bold inline-flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-60"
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

          <div className="mt-2.5 text-[11px] font-mono text-white/40">
            {lang === 'en' ? 'Last checked' : 'Terakhir dicek'}: {formattedTime}
          </div>

          {statusFeedback && (
            <div className="mt-3 w-full rounded-xl bg-amber-500/15 border border-amber-400/30 text-amber-200 px-3.5 py-2 text-[12px] font-semibold">
              {statusFeedback}
            </div>
          )}

          {/* Owner / Team Portal Login Link */}
          <div className="mt-6 pt-5 border-t border-white/[0.08] w-full flex flex-col items-center">
            <button
              type="button"
              onClick={onOpenTeamLogin}
              className="inline-flex items-center gap-2 text-[12.5px] font-bold text-white/65 hover:text-white transition cursor-pointer py-1.5 px-3 rounded-xl hover:bg-white/[0.06]"
            >
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>Login Owner / Tangan Kanan Kiri</span>
            </button>
          </div>
        </div>
      </main>

      <footer className="relative z-10 pb-5 pt-1 text-center text-[11px] font-semibold tracking-wide text-white/30 shrink-0">
        XZChat Security &amp; System Status
      </footer>
    </div>
  );
};
