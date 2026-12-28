import { ArrowUpRight, MessageCircle } from 'lucide-react';
import { WHATSAPP_CHANNEL_URL } from '../utils/chatLogic';

interface WhatsAppChannelCardProps {
  variant?: 'login' | 'sidebar';
  href?: string;
  title?: string;
  subtitle?: string;
  actionLabel?: string;
}

export function WhatsAppChannelCard({
  variant = 'sidebar',
  href = WHATSAPP_CHANNEL_URL,
  title,
  subtitle,
  actionLabel,
}: WhatsAppChannelCardProps) {
  const isLogin = variant === 'login';
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`xz-wa-card flex items-center justify-between gap-3 rounded-2xl no-underline ${
        isLogin ? 'w-full max-w-[440px] px-4 py-3.5' : 'mx-3 mb-2.5 px-3.5 py-2.5'
      }`}
    >
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-9 h-9 rounded-xl bg-[#0a8a62] text-white flex items-center justify-center shrink-0 shadow-[0_6px_14px_-6px_rgba(0,78,55,0.6)]">
          <MessageCircle className="w-4.5 h-4.5" strokeWidth={2.2} />
        </div>
        <div className="min-w-0 text-left">
          <div className="text-[13px] font-bold text-[#04402f] leading-tight truncate">
            {title || (isLogin ? 'Saluran WhatsApp Resmi' : 'Info & Pembaruan APK')}
          </div>
          <div className="text-[11.5px] font-medium text-[#1b5e4c] leading-snug truncate">
            {subtitle ||
              (isLogin
                ? 'Ikuti untuk info update APK & pengumuman'
                : 'Saluran resmi info & update APK')}
          </div>
        </div>
      </div>
      <span className="inline-flex items-center gap-1 shrink-0 rounded-xl bg-[#00684a] text-white text-[12px] font-bold px-3 py-1.5 whitespace-nowrap shadow-[0_6px_12px_-6px_rgba(0,78,55,0.6)]">
        {actionLabel || (isLogin ? 'Ikuti' : 'Buka')}
        <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={2.4} />
      </span>
    </a>
  );
}
