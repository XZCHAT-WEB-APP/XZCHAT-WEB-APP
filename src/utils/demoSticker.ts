import type { StickerLibraryItem } from '../types/xzchat';
import { loadStickerLibrary, saveMediaBlob, saveStickerItem } from './vault';

/**
 * Generates a clean short stereo WAV tone blob (plays once ~1.1s) so users
 * can immediately try and replay an audio sticker out of the box.
 */
export function buildChimeWavBlob(preset: 'chime' | 'bell' | 'spark'): Blob {
  const sampleRate = 22050;
  const durationSec = preset === 'chime' ? 1.15 : preset === 'bell' ? 1.0 : 0.85;
  const totalSamples = Math.floor(sampleRate * durationSec);
  const buffer = new ArrayBuffer(44 + totalSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + totalSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, totalSamples * 2, true);

  const notes =
    preset === 'chime'
      ? [523.25, 659.25, 783.99, 1046.5]
      : preset === 'bell'
        ? [587.33, 880, 1174.66]
        : [659.25, 987.77, 1318.51];

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    let sample = 0;
    notes.forEach((freq, idx) => {
      const start = idx * 0.16;
      if (t >= start) {
        const dt = t - start;
        const env = Math.exp(-dt * 4.5) * Math.min(1, dt * 60);
        sample += Math.sin(2 * Math.PI * freq * dt) * env * 0.28;
      }
    });
    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(44 + i * 2, clamped * 0x7fff, true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

function buildStickerSvgBlob(preset: 'chime' | 'bell' | 'spark'): Blob {
  const palette =
    preset === 'chime'
      ? { bg1: '#0f9b72', bg2: '#04503a', ring: '#f0d999', label: 'Halo!', sub: 'Ketuk putar ulang' }
      : preset === 'bell'
        ? { bg1: '#22a9e0', bg2: '#0a48a8', ring: '#d0efff', label: 'Ding!', sub: 'Stiker Audio' }
        : { bg1: '#0a8a62', bg2: '#1d74e8', ring: '#fde68a', label: 'Mantap!', sub: 'XZChat' };

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320" viewBox="0 0 320 320">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${palette.bg1}"/>
        <stop offset="100%" stop-color="${palette.bg2}"/>
      </linearGradient>
    </defs>
    <rect x="20" y="20" width="280" height="280" rx="76" fill="url(#g)" stroke="#ffffff" stroke-width="10"/>
    <rect x="38" y="38" width="244" height="244" rx="60" fill="none" stroke="${palette.ring}" stroke-width="3" opacity="0.75"/>
    <circle cx="160" cy="126" r="46" fill="#ffffff" fill-opacity="0.18"/>
    <path d="M142 106v40l34-20z" fill="#ffffff"/>
    <text x="160" y="218" text-anchor="middle" font-family="Plus Jakarta Sans,sans-serif" font-size="38" font-weight="800" fill="#ffffff">${palette.label}</text>
    <text x="160" y="250" text-anchor="middle" font-family="Plus Jakarta Sans,sans-serif" font-size="16" font-weight="600" fill="${palette.ring}">${palette.sub}</text>
  </svg>`;
  return new Blob([svg], { type: 'image/svg+xml' });
}

export async function ensureStarterStickers(userId: string): Promise<StickerLibraryItem[]> {
  const existing = await loadStickerLibrary(userId);
  if (existing.length > 0) return existing;

  const presets: Array<{ id: string; name: string; preset: 'chime' | 'bell' | 'spark' }> = [
    { id: 'starter_chime', name: 'Stiker Halo (Audio)', preset: 'chime' },
    { id: 'starter_bell', name: 'Stiker Ding (Audio)', preset: 'bell' },
    { id: 'starter_spark', name: 'Stiker Mantap (Audio)', preset: 'spark' },
  ];

  const created: StickerLibraryItem[] = [];
  for (const p of presets) {
    const imgBlob = buildStickerSvgBlob(p.preset);
    const audioBlob = buildChimeWavBlob(p.preset);
    const item: StickerLibraryItem = {
      id: p.id,
      name: p.name,
      vid: false,
      snd: true,
      fav: p.preset === 'chime',
      mime: 'image/svg+xml',
      amime: 'audio/wav',
      createdAt: Date.now(),
      demoPreset: p.preset,
    };
    await saveMediaBlob(userId, `stk:${p.id}`, imgBlob);
    await saveMediaBlob(userId, `stk:${p.id}:a`, audioBlob);
    await saveStickerItem(userId, item);
    created.push(item);
  }
  return created;
}

/**
 * Renders a crisp pure-white Brat-style square text sticker PNG (512x512)
 * used by the `.BRAT <text>` Group Bot command on both sender and receivers.
 */
export async function generateBratStickerBlob(rawText: string): Promise<Blob> {
  const clean = (rawText || 'HELLO').trim().slice(0, 120) || 'HELLO';
  const size = 512;
  const pad = 44;
  const maxW = size - pad * 2;
  const maxH = size - pad * 2;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    const esc = clean.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[c] || c);
    return new Blob(
      [
        `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><rect width="512" height="512" rx="40" fill="#ffffff"/><text x="256" y="276" text-anchor="middle" font-family="Arial Narrow,Helvetica Neue,Arial,sans-serif" font-weight="700" font-size="72" fill="#000000">${esc}</text></svg>`,
      ],
      { type: 'image/svg+xml' }
    );
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, size, size);

  const wrapLines = (text: string, fontSize: number): string[] => {
    ctx.font = `800 ${fontSize}px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`;
    const words = text.split(/\s+/).filter(Boolean);
    const lines: string[] = [];
    let current = '';
    for (const w of words) {
      const test = current ? `${current} ${w}` : w;
      if (ctx.measureText(test).width <= maxW) {
        current = test;
      } else {
        if (current) lines.push(current);
        if (ctx.measureText(w).width > maxW) {
          let chunk = '';
          for (const ch of w) {
            const next = chunk + ch;
            if (ctx.measureText(next).width > maxW && chunk) {
              lines.push(chunk);
              chunk = ch;
            } else {
              chunk = next;
            }
          }
          current = chunk;
        } else {
          current = w;
        }
      }
    }
    if (current) lines.push(current);
    return lines;
  };

  let fontSize = 112;
  let lines: string[] = [clean];
  while (fontSize >= 28) {
    lines = wrapLines(clean, fontSize);
    const lineH = fontSize * 1.12;
    const totalH = lines.length * lineH;
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width), 0);
    if (totalH <= maxH && widest <= maxW) break;
    fontSize -= 6;
  }

  ctx.fillStyle = '#000000';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${fontSize}px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`;

  const lineH = fontSize * 1.12;
  const startY = size / 2 - ((lines.length - 1) * lineH) / 2;
  lines.forEach((line, i) => {
    ctx.fillText(line, size / 2, startY + i * lineH, maxW);
  });

  ctx.strokeStyle = 'rgba(0, 0, 0, 0.08)';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, size - 4, size - 4);

  return new Promise<Blob>((resolve) => {
    canvas.toBlob(
      (b) => resolve(b || new Blob([], { type: 'image/png' })),
      'image/png'
    );
  });
}

export async function compressImageBlob(file: Blob, maxSide = 1440, type = 'image/jpeg'): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    if (type === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Gagal mengompres gambar'))), type, 0.86);
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
