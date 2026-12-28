import { Crown } from 'lucide-react';
import type { TeamRole } from '../types/xzchat';
import { BOT_ID, ROLE_LABELS } from '../utils/chatLogic';

export function XZLogo({ className = 'w-12 h-12' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={`${className} shrink-0 drop-shadow-[0_10px_16px_rgba(4,80,60,0.34)]`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="xzLogoGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#35d69a" />
          <stop offset="100%" stopColor="#0a7852" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="19" fill="url(#xzLogoGrad)" />
      <rect x="5" y="5" width="54" height="54" rx="16" fill="none" stroke="#f0d999" strokeWidth="1.35" />
      <path d="M20 19L44 45" stroke="#fff" strokeWidth="6.5" strokeLinecap="round" />
      <path d="M44 19L35.5 28.2M28.5 35.8L20 45" fill="none" stroke="#f0d999" strokeWidth="3.2" strokeLinecap="round" />
    </svg>
  );
}

export function VerifiedCheck({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`${className} shrink-0 inline-block align-middle drop-shadow-[0_1px_2px_rgba(0,68,128,0.28)]`}
      aria-label="Akun resmi terverifikasi"
    >
      <path
        d="M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81c-.66-1.31-1.91-2.19-3.34-2.19s-2.67.88-3.33 2.19c-1.4-.46-2.91-.2-3.92.81s-1.26 2.52-.8 3.91c-1.31.67-2.2 1.91-2.2 3.34s.89 2.67 2.2 3.34c-.46 1.39-.21 2.9.8 3.91s2.52 1.26 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.68-.88 3.34-2.19c1.39.45 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34z"
        fill="#1d9bf0"
      />
      <path
        d="M9.75 16.5l-3.75-3.75 1.4-1.4 2.35 2.35 6.85-6.85 1.4 1.4z"
        fill="#ffffff"
      />
    </svg>
  );
}

export function AiSparkIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} fill-white`} aria-hidden="true">
      <path d="M12 2.5l2.2 6.3 6.3 2.2-6.3 2.2L12 19.5l-2.2-6.3-6.3-2.2 6.3-2.2L12 2.5z" />
    </svg>
  );
}

export function RoleInlineLabel({ id, role }: { id: string; role?: TeamRole }) {
  if (id === BOT_ID) {
    return (
      <span className="inline-flex items-center gap-1 shrink-0">
        <span className="text-[10px] font-extrabold tracking-wide text-[#0a6fe0]">AI</span>
        <VerifiedCheck className="w-4 h-4" />
      </span>
    );
  }
  const effectiveRole: TeamRole | undefined =
    role || (id === '1' ? 'OWNER' : id === '2' ? 'TANGAN_KANAN' : id === '3' ? 'TANGAN_KIRI' : undefined);
  if (!effectiveRole || effectiveRole === 'MEMBER') return null;

  if (effectiveRole === 'OWNER') {
    return (
      <span className="inline-flex items-center gap-1 shrink-0">
        <span className="role-tag-owner text-[9.5px] tracking-wider whitespace-nowrap">
          <Crown className="w-3 h-3 shrink-0 fill-[#92400e] text-[#451a03]" strokeWidth={2.3} />
          <span>OWNER</span>
        </span>
        <VerifiedCheck className="w-4 h-4" />
      </span>
    );
  }

  const colorClass = effectiveRole === 'TANGAN_KANAN' ? 'text-[#0a48a8]' : 'text-[#9f122b]';

  return (
    <span className="inline-flex items-center gap-1 shrink-0">
      <span className={`text-[10px] font-extrabold tracking-wide whitespace-nowrap ${colorClass}`}>
        {ROLE_LABELS[effectiveRole]}
      </span>
      <VerifiedCheck className="w-4 h-4" />
    </span>
  );
}
