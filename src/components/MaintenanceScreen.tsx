import React, { useEffect, useState } from 'react';
import { ArrowUpRight, RefreshCw, Shield, Wrench } from 'lucide-react';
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
            ? 'Still in maintenance. Status refreshes automatically every 15 seconds.'
            : 'Sistem masih dalam pemeliharaan. Status diperbarui otomatis setiap 15 detik.'
        );
      }
    } finally {
      if (!silent) setChecking(false);
    }
  };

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
  const updatedLabel = info.updatedAt
    ? new Date(info.updatedAt).toLocaleString(lang === 'en' ? 'en-US' : 'id-ID', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  const affectedItems =
    lang === 'en'
      ? [
          { label: 'Chats and groups', state: 'Paused' },
          { label: 'Voice and video calls', state: 'Paused' },
          { label: 'Stories and AI replies', state: 'Paused' },
        ]
      : [
          { label: 'Pesan dan grup', state: 'Dijeda' },
          { label: 'Panggilan suara & video', state: 'Dijeda' },
          { label: 'Story dan layanan AI', state: 'Dijeda' },
        ];

  return (
    <div
      className="fixed inset-0 z-[260] bg-[#0e0f10] text-[#f2f3f5] flex flex-col justify-between overflow-y-auto"
      role="alertdialog"
      aria-modal="true"
      aria-label="Maintenance XZChat"
    >
      {/* Clean single-line brand header */}
      <header className="w-full max-w-[1040px] mx-auto px-6 sm:px-10 pt-6 pb-4 flex items-center justify-between shrink-0">
        <div className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <XZLogo className="w-6 h-6" />
          <span className="text-[15px] font-bold tracking-tight text-[#f2f3f5]">XZChat</span>
        </div>
        <button
          type="button"
          onClick={onOpenTeamLogin}
          className="inline-flex items-center gap-2 text-[13px] font-medium text-[#9aa0a6] hover:text-[#f2f3f5] transition-colors whitespace-nowrap shrink-0 cursor-pointer py-2 px-1"
        >
          <Shield className="w-3.5 h-3.5" />
          <span>Login Owner / Tangan Kanan Kiri</span>
        </button>
      </header>

      {/* Editorial 2-column centered layout (no floating card in an empty void) */}
      <main className="flex-1 w-full max-w-[1040px] mx-auto px-6 sm:px-10 py-6 sm:py-16 flex items-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-[1.15fr_0.85fr] gap-7 sm:gap-12 lg:gap-16 items-start">
          {/* Left column: clear statement & context */}
          <div className="max-w-[540px]">
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-[#1a1c1f] border border-white/[0.08] flex items-center justify-center text-[#eab308] mb-4 sm:mb-7">
              <Wrench className="w-5 h-5 stroke-[1.9]" />
            </div>

            <h1 className="text-[clamp(1.85rem,3.6vw,2.9rem)] font-bold tracking-[-0.025em] leading-[1.12] text-[#f5f6f7] [text-wrap:balance]">
              MAINTENANCE
            </h1>

            <p className="mt-3 sm:mt-5 text-[15px] sm:text-[17px] leading-[1.58] text-[#c8ccd1]">
              {info.message ||
                (lang === 'en'
                  ? 'System is under maintenance. Follow updates on our official WhatsApp channel.'
                  : 'System sedang maintenance. Tunggu info di saluran WhatsApp resmi.')}
            </p>

            <p className="mt-2.5 sm:mt-3 text-[13.5px] sm:text-[14.5px] leading-[1.6] text-[#8a9096]">
              {lang === 'en'
                ? 'All XZChat features are temporarily locked so upgrades finish safely. Your messages and local vault remain untouched.'
                : 'Seluruh akses XZChat dikunci sementara agar pembaruan berjalan aman. Riwayat pesan dan brankas lokal Anda tetap utuh.'}
            </p>

            <div className="mt-5 sm:mt-8 pt-4 sm:pt-6 border-t border-white/[0.08] flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px] sm:text-[13px] text-[#7c8288] tabular-nums">
              <span>{lang === 'en' ? 'Maintenance active' : 'Pemeliharaan aktif'}</span>
              {updatedLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {lang === 'en' ? 'Updated' : 'Diperbarui'} {updatedLabel}
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>
                {lang === 'en' ? 'Last checked' : 'Dicek'} {formattedTime}
              </span>
            </div>
          </div>

          {/* Right column: restrained single-level matte panel */}
          <div className="w-full rounded-2xl bg-[#151719] border border-white/[0.08] p-5 sm:p-7">
            <h2 className="text-[14px] font-semibold text-[#e6e8eb] mb-3 sm:mb-4">
              {lang === 'en' ? 'Affected features' : 'Layanan yang dijeda'}
            </h2>

            <div className="divide-y divide-white/[0.07] border-y border-white/[0.07]">
              {affectedItems.map((item) => (
                <div
                  key={item.label}
                  className="py-3 flex items-center justify-between gap-4 text-[13.5px]"
                >
                  <span className="text-[#c8ccd1]">{item.label}</span>
                  <span className="text-[#8a9096] tabular-nums whitespace-nowrap shrink-0">
                    {item.state}
                  </span>
                </div>
              ))}
            </div>

            <div className="mt-6 flex flex-col gap-3">
              <a
                href={channelUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[48px] px-5 rounded-xl bg-[#25D366] hover:bg-[#2be06f] text-[#052010] text-[14px] font-bold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
              >
                <span>JOIN XZCHAT PROJECT</span>
                <ArrowUpRight className="w-4 h-4 stroke-[2.4]" />
              </a>

              <button
                type="button"
                disabled={checking}
                onClick={() => void runCheck(false)}
                className="w-full min-h-[44px] px-5 rounded-xl bg-transparent hover:bg-white/[0.05] border border-white/[0.12] text-[#e6e8eb] text-[13.5px] font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} />
                <span>
                  {checking
                    ? lang === 'en'
                      ? 'Checking…'
                      : 'Memeriksa…'
                    : lang === 'en'
                      ? 'Check status again'
                      : 'Cek status lagi'}
                </span>
              </button>
            </div>

            {statusFeedback && (
              <p className="mt-3.5 text-[12.5px] leading-relaxed text-[#d4a72c]">
                {statusFeedback}
              </p>
            )}

            <div className="mt-5 pt-4 border-t border-white/[0.07] text-center">
              <button
                type="button"
                onClick={onOpenTeamLogin}
                className="text-[13px] font-medium text-[#9aa0a6] hover:text-[#f2f3f5] underline underline-offset-4 decoration-white/20 hover:decoration-white/50 transition-colors cursor-pointer"
              >
                Login Owner / Tangan Kanan Kiri
              </button>
            </div>
          </div>
        </div>
      </main>

      <footer className="w-full max-w-[1040px] mx-auto px-6 sm:px-10 py-5 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-3 text-[12px] text-[#6d737a] shrink-0">
        <span>XZChat</span>
        <a
          href={channelUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="hover:text-[#c8ccd1] transition-colors"
        >
          {lang === 'en' ? 'Official WhatsApp channel' : 'Saluran WhatsApp resmi'}
        </a>
      </footer>
    </div>
  );
};
