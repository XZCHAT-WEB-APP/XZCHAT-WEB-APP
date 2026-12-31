import React from 'react';
import type { AvatarFrameId } from '../types/xzchat';

interface AvatarFrameProps {
  frameId?: AvatarFrameId | string | null;
  size?: number;
  className?: string;
  children: React.ReactNode;
}

interface FrameVisualConfig {
  src: string;
  scale: number;
  offsetY?: number;
  aura: string;
  ring: string;
  glowColor: string;
  glowOuter: string;
  sparkColor: string;
  exclusive?: boolean;
}

const IMAGE_FRAME_MAP: Record<string, FrameVisualConfig> = {
  // === 3 EXCLUSIVE ROLE FRAMES (Auto Light-On / Light-Off Breathing Neon Glow + Orbiting Sparks) ===
  royal_gold: {
    src: '/assets/frames/royal_gold.png',
    scale: 1.54,
    offsetY: -3,
    aura: 'radial-gradient(circle, rgba(253,224,71,0.88) 0%, rgba(245,158,11,0.48) 44%, rgba(30,64,175,0) 74%)',
    ring: 'conic-gradient(from 0deg, transparent 0%, #fef08a 14%, transparent 28%, #60a5fa 48%, transparent 64%, #f59e0b 84%, transparent 100%)',
    glowColor: 'rgba(251, 191, 36, 0.96)',
    glowOuter: 'rgba(245, 158, 11, 0.68)',
    sparkColor: '#fef08a',
    exclusive: true,
  },
  elite_blue: {
    src: '/assets/frames/elite_blue.png',
    scale: 1.52,
    offsetY: -1,
    aura: 'radial-gradient(circle, rgba(56,189,248,0.88) 0%, rgba(14,165,233,0.46) 44%, rgba(14,165,233,0) 74%)',
    ring: 'conic-gradient(from 0deg, transparent 0%, #bae6fd 16%, transparent 34%, #0ea5e9 58%, transparent 80%, #38bdf8 92%, transparent 100%)',
    glowColor: 'rgba(56, 189, 248, 0.96)',
    glowOuter: 'rgba(2, 132, 199, 0.72)',
    sparkColor: '#bae6fd',
    exclusive: true,
  },
  elite_red: {
    src: '/assets/frames/elite_red.png',
    scale: 1.52,
    offsetY: -1,
    aura: 'radial-gradient(circle, rgba(248,113,113,0.88) 0%, rgba(220,38,38,0.48) 44%, rgba(220,38,38,0) 74%)',
    ring: 'conic-gradient(from 0deg, transparent 0%, #fecaca 16%, transparent 34%, #ef4444 58%, transparent 80%, #dc2626 92%, transparent 100%)',
    glowColor: 'rgba(248, 113, 113, 0.96)',
    glowOuter: 'rgba(220, 38, 38, 0.72)',
    sparkColor: '#fecaca',
    exclusive: true,
  },

  // === 6 HD COWO MEMBER FRAMES (Crownless 3D Metallic RPG Art + Smooth Animated Aura) ===
  cyber_cyan: {
    src: '/assets/frames/cyber_cyan.png',
    scale: 1.56,
    aura: 'radial-gradient(circle, rgba(34,211,238,0.68) 0%, rgba(8,145,178,0.28) 50%, transparent 74%)',
    ring: 'conic-gradient(from 0deg, transparent 0%, #67e8f9 18%, transparent 38%, #0ea5e9 66%, transparent 88%)',
    glowColor: 'rgba(34, 211, 238, 0.7)',
    glowOuter: 'rgba(14, 165, 233, 0.42)',
    sparkColor: '#a5f3fc',
  },
  obsidian_neon: {
    src: '/assets/frames/obsidian_neon.png',
    scale: 1.52,
    aura: 'radial-gradient(circle, rgba(167,139,250,0.68) 0%, rgba(91,33,182,0.3) 50%, transparent 74%)',
    ring: 'conic-gradient(from 0deg, transparent 0%, #c4b5fd 22%, transparent 48%, #7c3aed 72%, transparent 92%)',
    glowColor: 'rgba(167, 139, 250, 0.72)',
    glowOuter: 'rgba(109, 40, 217, 0.42)',
    sparkColor: '#ddd6fe',
  },
  crimson_blade: {
    src: '/assets/frames/crimson_blade.png',
    scale: 1.54,
    aura: 'radial-gradient(circle, rgba(251,113,133,0.66) 0%, rgba(190,18,60,0.3) 50%, transparent 74%)',
    ring: 'conic-gradient(from 0deg, transparent 0%, #fda4af 16%, transparent 36%, #e11d48 64%, transparent 86%)',
    glowColor: 'rgba(244, 63, 94, 0.72)',
    glowOuter: 'rgba(190, 18, 60, 0.42)',
    sparkColor: '#fecdd3',
  },
  emerald_aura: {
    src: '/assets/frames/emerald_aura.png',
    scale: 1.52,
    aura: 'radial-gradient(circle, rgba(52,211,153,0.68) 0%, rgba(5,150,105,0.28) 50%, transparent 74%)',
    ring: 'conic-gradient(from 0deg, transparent 0%, #6ee7b7 20%, transparent 42%, #059669 68%, transparent 90%)',
    glowColor: 'rgba(52, 211, 153, 0.7)',
    glowOuter: 'rgba(5, 150, 105, 0.42)',
    sparkColor: '#a7f3d0',
  },
  solar_phoenix: {
    src: '/assets/frames/solar_phoenix.png',
    scale: 1.54,
    aura: 'radial-gradient(circle, rgba(251,146,60,0.72) 0%, rgba(234,88,12,0.3) 50%, transparent 74%)',
    ring: 'conic-gradient(from 0deg, transparent 0%, #fde047 18%, transparent 36%, #f97316 66%, transparent 88%)',
    glowColor: 'rgba(251, 146, 60, 0.72)',
    glowOuter: 'rgba(234, 88, 12, 0.42)',
    sparkColor: '#fef08a',
  },
  frost_crystal: {
    src: '/assets/frames/frost_crystal.png',
    scale: 1.54,
    aura: 'radial-gradient(circle, rgba(125,211,252,0.68) 0%, rgba(29,78,216,0.28) 50%, transparent 74%)',
    ring: 'conic-gradient(from 0deg, transparent 0%, #e0f2fe 20%, transparent 44%, #3b82f6 68%, transparent 90%)',
    glowColor: 'rgba(125, 211, 252, 0.72)',
    glowOuter: 'rgba(37, 99, 235, 0.4)',
    sparkColor: '#e0f2fe',
  },

  // === 6 HD CEWE MEMBER FRAMES (Crownless Elegant Fantasy Art + Smooth Animated Aura) ===
  sakura_bloom: {
    src: '/assets/frames/sakura_bloom.png',
    scale: 1.56,
    aura: 'radial-gradient(circle, rgba(244,114,182,0.68) 0%, rgba(219,39,119,0.28) 50%, transparent 74%)',
    ring: 'conic-gradient(from 0deg, transparent 0%, #fbcfe8 22%, transparent 46%, #ec4899 72%, transparent 92%)',
    glowColor: 'rgba(244, 114, 182, 0.7)',
    glowOuter: 'rgba(219, 39, 119, 0.4)',
    sparkColor: '#fce7f3',
  },
  rose_quartz: {
    src: '/assets/frames/rose_quartz.png',
    scale: 1.52,
    aura: 'radial-gradient(circle, rgba(253,164,175,0.68) 0%, rgba(244,63,94,0.26) 50%, transparent 74%)',
    ring: 'conic-gradient(from 0deg, transparent 0%, #ffe4e6 20%, transparent 42%, #fb7185 68%, transparent 90%)',
    glowColor: 'rgba(253, 164, 175, 0.7)',
    glowOuter: 'rgba(244, 63, 94, 0.38)',
    sparkColor: '#ffe4e6',
  },
  aurora_prism: {
    src: '/assets/frames/aurora_prism.png',
    scale: 1.54,
    aura: 'radial-gradient(circle, rgba(129,140,248,0.64) 0%, rgba(45,212,191,0.3) 45%, rgba(244,114,182,0.2) 65%, transparent 76%)',
    ring: 'conic-gradient(from 0deg, #2dd4bf, #38bdf8, #a78bfa, #f472b6, #fde68a, #2dd4bf)',
    glowColor: 'rgba(167, 139, 250, 0.72)',
    glowOuter: 'rgba(45, 212, 191, 0.42)',
    sparkColor: '#e0e7ff',
  },
  ocean_wave: {
    src: '/assets/frames/ocean_wave.png',
    scale: 1.54,
    aura: 'radial-gradient(circle, rgba(56,189,248,0.66) 0%, rgba(2,132,199,0.26) 50%, transparent 74%)',
    ring: 'conic-gradient(from 0deg, transparent 0%, #bae6fd 22%, transparent 46%, #0ea5e9 72%, transparent 92%)',
    glowColor: 'rgba(56, 189, 248, 0.7)',
    glowOuter: 'rgba(14, 165, 233, 0.4)',
    sparkColor: '#cffafe',
  },
  violet_velvet: {
    src: '/assets/frames/violet_velvet.png',
    scale: 1.54,
    aura: 'radial-gradient(circle, rgba(216,180,254,0.68) 0%, rgba(147,51,234,0.28) 50%, transparent 74%)',
    ring: 'conic-gradient(from 0deg, transparent 0%, #f3e8ff 20%, transparent 42%, #a855f7 68%, transparent 90%)',
    glowColor: 'rgba(192, 132, 252, 0.72)',
    glowOuter: 'rgba(147, 51, 234, 0.42)',
    sparkColor: '#f3e8ff',
  },
  silver_wing: {
    src: '/assets/frames/silver_wing.png',
    scale: 1.58,
    aura: 'radial-gradient(circle, rgba(226,232,240,0.7) 0%, rgba(100,116,139,0.3) 50%, transparent 74%)',
    ring: 'conic-gradient(from 0deg, transparent 0%, #ffffff 22%, transparent 44%, #94a3b8 70%, transparent 92%)',
    glowColor: 'rgba(226, 232, 240, 0.78)',
    glowOuter: 'rgba(148, 163, 184, 0.46)',
    sparkColor: '#ffffff',
  },

  // Legacy fallback mapped cleanly to solar_phoenix art
  amber_rune: {
    src: '/assets/frames/solar_phoenix.png',
    scale: 1.54,
    aura: 'radial-gradient(circle, rgba(251,191,36,0.66) 0%, rgba(180,83,9,0.28) 50%, transparent 74%)',
    ring: 'conic-gradient(from 0deg, transparent 0%, #fde68a 20%, transparent 42%, #d97706 68%, transparent 90%)',
    glowColor: 'rgba(251, 191, 36, 0.7)',
    glowOuter: 'rgba(180, 83, 9, 0.42)',
    sparkColor: '#fef3c7',
  },
};

export const AvatarFrame: React.FC<AvatarFrameProps> = ({
  frameId,
  size = 44,
  className = '',
  children,
}) => {
  const id = frameId && frameId !== 'none' ? String(frameId) : '';
  const cfg = id ? IMAGE_FRAME_MAP[id] : undefined;

  if (!cfg) {
    return (
      <div
        className={`relative inline-flex items-center justify-center shrink-0 ${className}`}
        style={{ width: size, height: size }}
      >
        {children}
      </div>
    );
  }

  const isExclusive = Boolean(cfg.exclusive);
  const auraSize = Math.round(size * (isExclusive ? 1.82 : 1.58));
  const ringSize = Math.round(size * (isExclusive ? 1.24 : 1.18));
  const framePx = Math.round(size * cfg.scale);
  const offsetY = Math.round(((cfg.offsetY || 0) * size) / 48);

  return (
    <div
      className={`relative inline-flex items-center justify-center shrink-0 ${className}`}
      style={
        {
          width: size,
          height: size,
          '--xz-glow-color': cfg.glowColor,
          '--xz-glow-outer': cfg.glowOuter,
        } as React.CSSProperties
      }
    >
      {/* Animated Radial Aura Halo (Exclusive auto-pulses on & off; member frames gently shimmer) */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute rounded-full blur-[7px] ${
          isExclusive ? 'xz-exclusive-aura' : 'xz-frame-aura'
        }`}
        style={{
          width: auraSize,
          height: auraSize,
          background: cfg.aura,
        }}
      />

      {/* Spinning Conic Energy Ring */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute rounded-full ${
          isExclusive ? 'xz-frame-spin opacity-95' : 'xz-frame-spin opacity-75'
        }`}
        style={{
          width: ringSize,
          height: ringSize,
          background: cfg.ring,
          padding: Math.max(2, Math.round(size * 0.05)),
          WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
          WebkitMaskComposite: 'xor',
          maskComposite: 'exclude',
        }}
      />

      {/* Exclusive Owner / Tangan Kanan / Tangan Kiri Orbiting Light Sparks */}
      {isExclusive && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute xz-exclusive-spark"
          style={{ width: ringSize + 8, height: ringSize + 8 }}
        >
          <span
            className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full"
            style={{
              width: Math.max(3.5, Math.round(size * 0.1)),
              height: Math.max(3.5, Math.round(size * 0.1)),
              background: cfg.sparkColor,
              boxShadow: `0 0 8px 2px ${cfg.glowColor}`,
            }}
          />
          <span
            className="absolute bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2 rounded-full"
            style={{
              width: Math.max(3, Math.round(size * 0.08)),
              height: Math.max(3, Math.round(size * 0.08)),
              background: cfg.sparkColor,
              boxShadow: `0 0 7px 2px ${cfg.glowColor}`,
            }}
          />
        </span>
      )}

      {/* Inner Avatar Circle */}
      <div className="relative z-10 w-full h-full flex items-center justify-center rounded-full overflow-hidden">
        {children}
      </div>

      {/* Crisp HD Transparent PNG Frame Overlay */}
      <img
        src={cfg.src}
        alt=""
        aria-hidden="true"
        draggable={false}
        className={`pointer-events-none select-none absolute z-20 max-w-none object-contain ${
          isExclusive ? 'xz-exclusive-breathe' : 'xz-frame-shimmer'
        }`}
        style={{
          width: framePx,
          height: framePx,
          transform: offsetY ? `translateY(${offsetY}px)` : undefined,
        }}
      />
    </div>
  );
};
