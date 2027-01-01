import type { AiModelId, AiModelOption, AvatarFrameId, StickerPlayState, TeamRole } from '../types/xzchat';

export const BOT_ID = 'XZURE_AI';
export const SYSTEM_BOT_ID = '0';
export const DEFAULT_BOT_NAME = 'XZURE AI';
export const WHATSAPP_CHANNEL_URL = 'https://whatsapp.com/channel/0029Vb9G6D71yT2AUCr8ey2c';
export const OFFICIAL_GROUP_ID = 'grp_xz_official';
export const OFFICIAL_GROUP_NAME = 'XZ OFFICIAL';
export const MAX_FILE_BYTES = 300 * 1024 * 1024;
export const MAX_MEDIA_RELAY_BYTES = 300 * 1024 * 1024;
export const MAX_SERVER_MEDIA_RELAY_BYTES = 300 * 1024 * 1024;
export const MEDIA_CHUNK_BYTES = 4 * 1024 * 1024;
export const MAX_STICKER_BYTES = 20 * 1024 * 1024;

export interface AvatarFrameDef {
  id: AvatarFrameId;
  label: string;
  exclusiveRole?: 'OWNER' | 'TEAM_HAND';
  category: 'exclusive' | 'member' | 'none';
  gender?: 'cowo' | 'cewe';
  hasCrown?: boolean;
  accent: string;
  subtitleId: string;
  subtitleEn: string;
}

export const AVATAR_FRAMES: AvatarFrameDef[] = [
  {
    id: 'none',
    label: 'Tanpa Bingkai',
    category: 'none',
    accent: '#94a3b8',
    subtitleId: 'Tampilan avatar bersih',
    subtitleEn: 'Clean avatar look',
  },
  {
    id: 'royal_gold',
    label: 'Royal Gold',
    exclusiveRole: 'OWNER',
    category: 'exclusive',
    hasCrown: true,
    accent: '#f59e0b',
    subtitleId: 'Eksklusif Owner · Aura Emas Beranimasi',
    subtitleEn: 'Owner Exclusive · Animated Gold Aura',
  },
  {
    id: 'elite_blue',
    label: 'Futuristic Elite Blue',
    exclusiveRole: 'TEAM_HAND',
    category: 'exclusive',
    accent: '#0ea5e9',
    subtitleId: 'Eksklusif Tangan Kanan & Kiri · Aura Siber',
    subtitleEn: 'Right & Left Hand Exclusive · Cyber Aura',
  },
  {
    id: 'elite_red',
    label: 'Futuristic Elite Red',
    exclusiveRole: 'TEAM_HAND',
    category: 'exclusive',
    accent: '#ef4444',
    subtitleId: 'Eksklusif Tangan Kanan & Kiri · Aura Merah',
    subtitleEn: 'Right & Left Hand Exclusive · Crimson Aura',
  },
  // 6 COWO (Ornate, animated, glowing, crownless)
  {
    id: 'cyber_cyan',
    label: 'Cyber Wing',
    category: 'member',
    gender: 'cowo',
    accent: '#06b6d4',
    subtitleId: 'Cowo · Sayap siber neon beranimasi',
    subtitleEn: 'Male · Animated neon cyber wings',
  },
  {
    id: 'obsidian_neon',
    label: 'Obsidian Hex',
    category: 'member',
    gender: 'cowo',
    accent: '#8b5cf6',
    subtitleId: 'Cowo · Perisai obsidian ungu berkilau',
    subtitleEn: 'Male · Glowing violet obsidian hex',
  },
  {
    id: 'crimson_blade',
    label: 'Crimson Blade',
    category: 'member',
    gender: 'cowo',
    accent: '#f43f5e',
    subtitleId: 'Cowo · Bilah baja merah berenergi',
    subtitleEn: 'Male · Forged crimson steel blades',
  },
  {
    id: 'emerald_aura',
    label: 'Emerald Guard',
    category: 'member',
    gender: 'cowo',
    accent: '#10b981',
    subtitleId: 'Cowo · Aura zamrud pelindung berputar',
    subtitleEn: 'Male · Spinning emerald guardian aura',
  },
  {
    id: 'solar_phoenix',
    label: 'Solar Phoenix',
    category: 'member',
    gender: 'cowo',
    accent: '#f97316',
    subtitleId: 'Cowo · Sayap api surya keemasan',
    subtitleEn: 'Male · Golden solar phoenix wings',
  },
  {
    id: 'frost_crystal',
    label: 'Frost Shard',
    category: 'member',
    gender: 'cowo',
    accent: '#38bdf8',
    subtitleId: 'Cowo · Kristal es glasial berkilau',
    subtitleEn: 'Male · Shimmering glacial ice shards',
  },
  // 6 CEWE (Ornate, animated, glowing, crownless)
  {
    id: 'sakura_bloom',
    label: 'Sakura Silk',
    category: 'member',
    gender: 'cewe',
    accent: '#f472b6',
    subtitleId: 'Cewe · Kelopak sakura & pita sutra',
    subtitleEn: 'Female · Sakura petals & silk ribbon',
  },
  {
    id: 'rose_quartz',
    label: 'Rose Quartz',
    category: 'member',
    gender: 'cewe',
    accent: '#fb7185',
    subtitleId: 'Cewe · Kilau mawar emas lembut',
    subtitleEn: 'Female · Soft rose gold crystal glow',
  },
  {
    id: 'aurora_prism',
    label: 'Aurora Star',
    category: 'member',
    gender: 'cewe',
    accent: '#a78bfa',
    subtitleId: 'Cewe · Bintang aurora prismatik',
    subtitleEn: 'Female · Prismatic aurora starlight',
  },
  {
    id: 'ocean_wave',
    label: 'Ocean Pearl',
    category: 'member',
    gender: 'cewe',
    accent: '#0ea5e9',
    subtitleId: 'Cewe · Mutiara ombak biru berkilau',
    subtitleEn: 'Female · Sparkling ocean pearl wave',
  },
  {
    id: 'violet_velvet',
    label: 'Violet Velvet',
    category: 'member',
    gender: 'cewe',
    accent: '#c084fc',
    subtitleId: 'Cewe · Pita beludru ungu & mawar',
    subtitleEn: 'Female · Velvet violet rose ribbon',
  },
  {
    id: 'silver_wing',
    label: 'Angel Silver',
    category: 'member',
    gender: 'cewe',
    accent: '#cbd5e1',
    subtitleId: 'Cewe · Sayap bulu perak bercahaya',
    subtitleEn: 'Female · Glowing silver angel wings',
  },
];

export const VALID_AVATAR_FRAME_IDS = new Set<string>([
  ...AVATAR_FRAMES.map((f) => f.id),
  'amber_rune',
]);

export function isHiddenTeamId(id?: string | null): boolean {
  const s = String(id || '').trim();
  return s === '1' || s === '2' || s === '3';
}

export function canUseAvatarFrame(role: TeamRole, frameId: string | undefined | null): boolean {
  if (!frameId || frameId === 'none') return true;
  if (frameId === 'amber_rune') return true;
  const def = AVATAR_FRAMES.find((f) => f.id === frameId);
  if (!def) return false;
  if (def.exclusiveRole === 'OWNER') return role === 'OWNER';
  if (def.exclusiveRole === 'TEAM_HAND') return role === 'TANGAN_KANAN' || role === 'TANGAN_KIRI';
  return true;
}

export function getDefaultAvatarFrame(role: TeamRole): AvatarFrameId {
  if (role === 'OWNER') return 'royal_gold';
  if (role === 'TANGAN_KANAN') return 'elite_blue';
  if (role === 'TANGAN_KIRI') return 'elite_red';
  return 'none';
}

export function resolveEffectiveAvatarFrame(
  role: TeamRole,
  chosen?: string | null
): AvatarFrameId {
  if (chosen && canUseAvatarFrame(role, chosen)) {
    return chosen as AvatarFrameId;
  }
  return getDefaultAvatarFrame(role);
}

export function getAvatarFrameMeta(frameId?: string | null): AvatarFrameDef {
  return AVATAR_FRAMES.find((f) => f.id === frameId) || AVATAR_FRAMES[0];
}

export interface ChatColorThemeDef {
  id: string;
  label: string;
  swatch: string;
  bg: string;
  border: string;
  shadow: string;
  ink: string;
}

export const CHAT_COLOR_THEMES: ChatColorThemeDef[] = [
  {
    id: 'emerald',
    label: 'Zamrud',
    swatch: 'linear-gradient(135deg, #10a177, #00684a)',
    bg: 'linear-gradient(165deg, #10a177, #00684a)',
    border: 'rgba(167, 243, 208, 0.45)',
    shadow: 'rgba(0, 78, 55, 0.6)',
    ink: '#ffffff',
  },
  {
    id: 'ocean',
    label: 'Samudra',
    swatch: 'linear-gradient(135deg, #1686f0, #0560c4)',
    bg: 'linear-gradient(165deg, #1686f0, #0560c4)',
    border: 'rgba(186, 230, 253, 0.45)',
    shadow: 'rgba(2, 58, 122, 0.65)',
    ink: '#ffffff',
  },
  {
    id: 'violet',
    label: 'Aurora Ungu',
    swatch: 'linear-gradient(135deg, #8b5cf6, #5b21b6)',
    bg: 'linear-gradient(165deg, #8b5cf6, #5b21b6)',
    border: 'rgba(221, 214, 254, 0.45)',
    shadow: 'rgba(76, 29, 149, 0.62)',
    ink: '#ffffff',
  },
  {
    id: 'rose',
    label: 'Mawar',
    swatch: 'linear-gradient(135deg, #ec4899, #be185d)',
    bg: 'linear-gradient(165deg, #ec4899, #be185d)',
    border: 'rgba(251, 207, 232, 0.45)',
    shadow: 'rgba(131, 24, 67, 0.6)',
    ink: '#ffffff',
  },
  {
    id: 'amber',
    label: 'Emas Senja',
    swatch: 'linear-gradient(135deg, #f59e0b, #b45309)',
    bg: 'linear-gradient(165deg, #f59e0b, #b45309)',
    border: 'rgba(254, 240, 138, 0.5)',
    shadow: 'rgba(120, 53, 15, 0.58)',
    ink: '#ffffff',
  },
  {
    id: 'crimson',
    label: 'Ruby',
    swatch: 'linear-gradient(135deg, #ef4444, #991b1b)',
    bg: 'linear-gradient(165deg, #ef4444, #991b1b)',
    border: 'rgba(254, 202, 202, 0.45)',
    shadow: 'rgba(127, 29, 29, 0.62)',
    ink: '#ffffff',
  },
  {
    id: 'cyan',
    label: 'Siber Sian',
    swatch: 'linear-gradient(135deg, #06b6d4, #0e7490)',
    bg: 'linear-gradient(165deg, #06b6d4, #0e7490)',
    border: 'rgba(165, 243, 252, 0.48)',
    shadow: 'rgba(14, 116, 144, 0.62)',
    ink: '#ffffff',
  },
  {
    id: 'slate',
    label: 'Obsidian',
    swatch: 'linear-gradient(135deg, #334155, #0f172a)',
    bg: 'linear-gradient(165deg, #334155, #0f172a)',
    border: 'rgba(148, 163, 184, 0.42)',
    shadow: 'rgba(15, 23, 42, 0.68)',
    ink: '#f8fafc',
  },
];

export function getChatColorTheme(id?: string | null): ChatColorThemeDef {
  return CHAT_COLOR_THEMES.find((t) => t.id === id) || CHAT_COLOR_THEMES[0];
}

export interface StoryFilterDef {
  id: string;
  label: string;
  css: string;
}

export const STORY_FILTERS: StoryFilterDef[] = [
  { id: 'normal', label: 'Normal', css: 'none' },
  { id: 'vivid', label: 'Vivid', css: 'saturate(1.42) contrast(1.08)' },
  { id: 'cinematic', label: 'Sinema', css: 'contrast(1.16) saturate(0.88) brightness(0.96) sepia(0.12)' },
  { id: 'noir', label: 'Noir B&W', css: 'grayscale(1) contrast(1.22)' },
  { id: 'golden', label: 'Golden', css: 'sepia(0.32) saturate(1.38) brightness(1.05)' },
  { id: 'cyberpunk', label: 'Cyber', css: 'hue-rotate(28deg) saturate(1.55) contrast(1.12)' },
  { id: 'rose', label: 'Rose', css: 'sepia(0.18) hue-rotate(308deg) saturate(1.32) brightness(1.03)' },
  { id: 'emerald_mist', label: 'Zamrud', css: 'hue-rotate(115deg) saturate(1.18) brightness(1.02)' },
  { id: 'retro', label: 'Retro', css: 'sepia(0.42) contrast(0.92) brightness(1.04) saturate(0.85)' },
  { id: 'frost', label: 'Frost', css: 'hue-rotate(178deg) saturate(0.92) brightness(1.08) contrast(1.06)' },
  { id: 'sunset', label: 'Senja', css: 'sepia(0.28) hue-rotate(-14deg) saturate(1.52) contrast(1.08)' },
  { id: 'contrast', label: 'Tajam', css: 'contrast(1.32) saturate(1.18) brightness(1.02)' },
];

export function getStoryFilterCss(id?: string | null): string {
  return STORY_FILTERS.find((f) => f.id === id)?.css || 'none';
}

export interface StoryMusicTrackDef {
  id: string;
  title: string;
  mood: string;
  bpm: number;
  notes: number[];
  wave: 'sine' | 'triangle' | 'sawtooth' | 'square';
}

export const STORY_MUSIC_TRACKS: StoryMusicTrackDef[] = [
  { id: 'none', title: 'Tanpa Musik', mood: 'Hening / Audio asli', bpm: 0, notes: [], wave: 'sine' },
  { id: 'emerald_pulse', title: 'Emerald Pulse', mood: 'Chill Synth', bpm: 108, notes: [261.6, 329.6, 392.0, 493.9], wave: 'triangle' },
  { id: 'synthwave', title: 'Neon Synthwave', mood: 'Retro Night', bpm: 118, notes: [220.0, 261.6, 329.6, 392.0], wave: 'sawtooth' },
  { id: 'lofi_chill', title: 'Lo-Fi Study', mood: 'Calm Beats', bpm: 84, notes: [293.7, 349.2, 440.0, 523.3], wave: 'sine' },
  { id: 'night_city', title: 'Midnight Drive', mood: 'Deep Ambient', bpm: 96, notes: [196.0, 246.9, 293.7, 392.0], wave: 'triangle' },
  { id: 'sunset_groove', title: 'Sunset Groove', mood: 'Warm Tropical', bpm: 112, notes: [329.6, 392.0, 493.9, 587.3], wave: 'sine' },
  { id: 'soft_piano', title: 'Soft Clouds', mood: 'Dreamy Keys', bpm: 76, notes: [261.6, 293.7, 329.6, 392.0], wave: 'sine' },
  { id: 'cyber_drift', title: 'Cyber Drift', mood: 'Energetic Bass', bpm: 128, notes: [164.8, 196.0, 246.9, 329.6], wave: 'sawtooth' },
  { id: 'acoustic_breeze', title: 'Morning Breeze', mood: 'Light Acoustic', bpm: 92, notes: [349.2, 440.0, 523.3, 659.3], wave: 'triangle' },
];

export const AI_MODELS: AiModelOption[] = [
  { id: 'gemini-3.5-flash-lite', label: 'Gemini Flash Lite', desc: 'Cepat & hemat (API Key standar)' },
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', desc: 'Standar serbaguna & stabil' },
  { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash Lite', desc: 'Sangat ringan & responsif' },
  { id: 'gemini-4-hydrogen', label: 'Gemini Hydrogen', desc: 'Penalaran lebih dalam' },
];

export const DEFAULT_AI_MODEL: AiModelId = 'gemini-3.5-flash-lite';

export const AI_GREETING =
  'Saya adalah asisten AI resmi yang dikembangkan oleh [XZURE]. Tanyakan apa saja, minta bantuan menulis, menjelaskan kode, menerjemahkan, atau kirim foto untuk dianalisis.';

export const TEAM_META: Record<string, { name: string; role: TeamRole; roleLabel: string; dailyLimit: number }> = {
  '1': { name: 'OWNER', role: 'OWNER', roleLabel: 'OWNER', dailyLimit: -1 },
  '2': { name: 'TANGAN KANAN', role: 'TANGAN_KANAN', roleLabel: 'TANGAN KANAN', dailyLimit: 300 },
  '3': { name: 'TANGAN KIRI', role: 'TANGAN_KIRI', roleLabel: 'TANGAN KIRI', dailyLimit: 300 },
};

export const ROLE_LIMITS: Record<TeamRole, number> = {
  OWNER: -1, // Unlimited (∞)
  TANGAN_KANAN: 300,
  TANGAN_KIRI: 300,
  MEMBER: 30,
};

export function isUnlimitedQuota(role?: TeamRole | null, dailyLimit?: number): boolean {
  return role === 'OWNER' || dailyLimit === -1;
}

export function formatQuotaDisplay(remaining: number, dailyLimit: number, role?: TeamRole | null): string {
  if (isUnlimitedQuota(role, dailyLimit)) return '∞';
  return `${Math.max(0, remaining)}/${dailyLimit}`;
}

export const ROLE_LABELS: Record<TeamRole, string> = {
  OWNER: 'OWNER',
  TANGAN_KANAN: 'TANGAN KANAN',
  TANGAN_KIRI: 'TANGAN KIRI',
  MEMBER: 'Member',
};

export const ID_PATTERN = /^([123]|\d{6}|\d{8})$/;

export function isValidUserId(raw: string): boolean {
  return ID_PATTERN.test(raw.trim());
}

export function isGroupId(id: string | null | undefined): boolean {
  return typeof id === 'string' && id.startsWith('grp_');
}

export function isOfficialGroupId(id: string | null | undefined): boolean {
  return id === OFFICIAL_GROUP_ID;
}

/**
 * Pure Anti-Kudeta evaluator shared by server & unit tests.
 * If a non-Owner Admin tries to demote/kick another Admin or Owner while
 * botEnabled && antiKudeta are active, the target is protected and the actor
 * is immediately stripped of admin privileges.
 */
export function evaluateAntiCoup(params: {
  action: 'demote' | 'kick';
  actorId: string;
  actorGlobalRole: TeamRole;
  targetId: string;
  ownerId: string;
  admins: string[];
  members: string[];
  botEnabled: boolean;
  antiKudeta: boolean;
}): {
  outcome: 'coup_blocked' | 'allowed' | 'forbidden';
  nextAdmins: string[];
  nextMembers: string[];
} {
  const { action, actorId, actorGlobalRole, targetId, ownerId, admins, members, botEnabled, antiKudeta } = params;
  const isOwner = actorId === ownerId || actorGlobalRole === 'OWNER';
  const isAdmin = isOwner || admins.includes(actorId);
  if (!isAdmin) {
    return { outcome: 'forbidden', nextAdmins: [...admins], nextMembers: [...members] };
  }

  const targetIsProtected = targetId === ownerId || admins.includes(targetId);

  if (!isOwner && targetIsProtected && botEnabled && antiKudeta) {
    return {
      outcome: 'coup_blocked',
      nextAdmins: admins.filter((id) => id !== actorId),
      nextMembers: [...members],
    };
  }

  if (targetId === ownerId) {
    return { outcome: 'forbidden', nextAdmins: [...admins], nextMembers: [...members] };
  }

  if (action === 'demote') {
    if (!isOwner) {
      return { outcome: 'forbidden', nextAdmins: [...admins], nextMembers: [...members] };
    }
    return {
      outcome: 'allowed',
      nextAdmins: admins.filter((id) => id !== targetId),
      nextMembers: [...members],
    };
  }

  // kick
  return {
    outcome: 'allowed',
    nextAdmins: admins.filter((id) => id !== targetId),
    nextMembers: members.filter((id) => id !== targetId),
  };
}

/**
 * Validates that a contact search targets ONLY another valid numeric ID.
 * Blocks self-lookup, blank queries, letters, and wildcard searches.
 */
export function validateContactSearchId(
  rawQuery: string,
  currentUserId: string
): { ok: true; targetId: string } | { ok: false; error: string } {
  const cleaned = rawQuery.replace(/\s+/g, '');
  if (!cleaned) {
    return { ok: false, error: 'Masukkan ID angka pengguna lain (6 atau 8 digit).' };
  }
  if (!/^\d+$/.test(cleaned)) {
    return { ok: false, error: 'Pencarian kontak hanya mendukung ID angka.' };
  }
  if (!isValidUserId(cleaned)) {
    return { ok: false, error: 'Format ID tidak valid. Gunakan angka ID pengguna yang valid.' };
  }
  if (cleaned === currentUserId) {
    return { ok: false, error: 'Itu ID kamu sendiri. Masukkan ID pengguna lain.' };
  }
  return { ok: true, targetId: cleaned };
}

export function sanitizeModelId(value: string | undefined | null): AiModelId {
  return AI_MODELS.some((m) => m.id === value) ? (value as AiModelId) : DEFAULT_AI_MODEL;
}

export function getRoleDailyLimit(role: TeamRole): number {
  return ROLE_LIMITS[role] ?? 30;
}

/**
 * Pure chat-permission evaluator for group chat lock (.OOA / .UOOA).
 * Group Owner, global OWNER, and Admins can always chat.
 */
export function canSendInGroup(params: {
  userId: string;
  userRole: TeamRole;
  group: {
    groupId?: string;
    ownerId: string;
    admins: string[];
    onlyAdminChat?: boolean;
    mutedIds?: string[];
    allowedIds?: string[];
    isOfficial?: boolean;
  };
}): { allowed: true } | { allowed: false; reason: 'only_admin' | 'muted' | 'official_only' } {
  const { userId, userRole, group } = params;
  const isOfficial = Boolean(group.isOfficial || group.groupId === OFFICIAL_GROUP_ID);
  if (isOfficial) {
    if (userRole === 'OWNER' || userRole === 'TANGAN_KANAN' || userRole === 'TANGAN_KIRI') {
      return { allowed: true };
    }
    return { allowed: false, reason: 'official_only' };
  }

  const isPrivileged =
    userId === group.ownerId || userRole === 'OWNER' || group.admins.includes(userId);
  if (isPrivileged) return { allowed: true };

  if (Array.isArray(group.mutedIds) && group.mutedIds.includes(userId)) {
    return { allowed: false, reason: 'muted' };
  }
  if (group.onlyAdminChat) {
    if (Array.isArray(group.allowedIds) && group.allowedIds.includes(userId)) {
      return { allowed: true };
    }
    return { allowed: false, reason: 'only_admin' };
  }
  return { allowed: true };
}

const MAX_STACK_IDS = 25;

/**
 * Parses either `ALL` or one or more stacked numeric IDs from a bot command argument.
 * Examples:
 * - "ALL" -> 'all'
 * - "ID 3" -> ['3']
 * - "ID 3 ID 2" -> ['3', '2']
 * - "3, 2 482913" -> ['3', '2', '482913']
 */
export function parseBotTargetList(rawArg: string): 'all' | string[] | null {
  const cleaned = rawArg.trim();
  if (!cleaned) return null;
  if (/^all$/i.test(cleaned)) return 'all';

  // Split by whitespace or commas after stripping optional "ID" prefixes
  const normalized = cleaned.replace(/\bid\s*/gi, ' ').trim();
  if (!normalized) return null;
  const parts = normalized.split(/[\s,;]+/).filter(Boolean);
  if (parts.length === 0) return null;

  const ids: string[] = [];
  for (const part of parts) {
    if (!/^\d{1,8}$/.test(part)) return null;
    if (!ids.includes(part)) ids.push(part);
    if (ids.length >= MAX_STACK_IDS) break;
  }
  return ids.length > 0 ? ids : null;
}

/**
 * Pure parser for in-chat Group Bot commands (case-insensitive).
 * Supports: .MENU, .BRAT, .DARKTP, .HO, .AD, .ADM, .RADM, .RGB, .OOA, .UOOA.
 * Moderation commands accept `ALL` or stacked IDs (e.g. `ID 3 ID 2`).
 */
export function parseGroupBotCommand(
  rawText: string
):
  | { cmd: 'menu' }
  | { cmd: 'brat'; text: string }
  | { cmd: 'darktp'; text: string }
  | { cmd: 'ho'; target: 'all' | string[] }
  | { cmd: 'ad'; target: 'all' | string[] }
  | { cmd: 'adm'; target: 'all' | string[] }
  | { cmd: 'radm'; target: 'all' | string[] }
  | { cmd: 'rgb' }
  | { cmd: 'rac' }
  | { cmd: 'ooa'; target: 'all' | string[] }
  | { cmd: 'uooa'; target: 'all' | string[] }
  | null {
  const trimmed = rawText.trim();
  if (!trimmed.startsWith('.')) return null;

  const upper = trimmed.toUpperCase();
  if (upper === '.MENU' || upper === '.HELP') {
    return { cmd: 'menu' };
  }

  const bratMatch = trimmed.match(/^\.brat\s+(.+)$/is);
  if (bratMatch) {
    const text = bratMatch[1].trim().slice(0, 120);
    return text ? { cmd: 'brat', text } : null;
  }

  const darktpMatch = trimmed.match(/^\.darktp\s+(.+)$/is);
  if (darktpMatch) {
    const text = darktpMatch[1].trim().slice(0, 240);
    return text ? { cmd: 'darktp', text } : null;
  }

  if (/^\.rgb(?:\s+gb|\s+grub|\s+grup)?$/i.test(trimmed)) {
    return { cmd: 'rgb' };
  }

  if (/^\.rac(?:\s+all|\s+gb|\s+chat)?$/i.test(trimmed)) {
    return { cmd: 'rac' };
  }

  const multiCmdMatch = trimmed.match(/^\.(ho|ad|adm|radm|ooa|uooa)\s+(.+)$/i);
  if (multiCmdMatch) {
    const cmd = multiCmdMatch[1].toLowerCase() as 'ho' | 'ad' | 'adm' | 'radm' | 'ooa' | 'uooa';
    const target = parseBotTargetList(multiCmdMatch[2]);
    if (!target) return null;
    return { cmd, target };
  }

  return null;
}

export function buildBotMenuText(lang: 'id' | 'en', botAllowAll: boolean): string {
  if (lang === 'en') {
    return (
      `🤖 [BOT MENU — BOT ID 0]\n` +
      `Bot Access: ${botAllowAll ? 'All Members (.MENU/.BRAT/.DARKTP)' : 'Owner & Admin Only'}\n` +
      `Tip: You can stack IDs (e.g. ID 3 ID 2) or use ALL.\n\n` +
      `1. .BRAT <text>\n` +
      `   Create a plain white PNG sticker.\n` +
      `   Example: .BRAT HELLO\n\n` +
      `2. .DARKTP <text>\n` +
      `   Post an announcement & pin it automatically.\n` +
      `   Example: .DARKTP HELLO EVERYONE\n\n` +
      `3. .HO ID <id...> / .HO ALL (Owner/Admin)\n` +
      `   Kick one, stacked IDs, or ALL members (Anti-Coup active).\n` +
      `   Example: .HO ID 3 ID 2 · .HO ALL\n\n` +
      `4. .AD ID <id...> / .AD ALL (Owner/Admin)\n` +
      `   Add ID(s) or ALL saved contacts to this group.\n` +
      `   Example: .AD ID 3 ID 2 · .AD ALL\n\n` +
      `5. .ADM ID <id...> / .ADM ALL (Owner/Admin)\n` +
      `   Promote ID(s) or ALL members to Admin.\n` +
      `   Example: .ADM ID 3 ID 2 · .ADM ALL\n\n` +
      `6. .RADM ID <id...> / .RADM ALL (Owner / Anti-Coup)\n` +
      `   Remove Admin back to Member.\n` +
      `   Example: .RADM ID 3 ID 2 · .RADM ALL\n\n` +
      `7. .RGB GB (Owner Only)\n` +
      `   Delete this group permanently.\n` +
      `   Example: .RGB GB\n\n` +
      `8. .OOA ALL / .OOA ID <id...> (Owner/Admin)\n` +
      `   Lock chat to Owner & Admin, or mute ID(s).\n` +
      `   Example: .OOA ALL · .OOA ID 3 ID 2\n\n` +
      `9. .UOOA ALL / .UOOA ID <id...> (Owner/Admin)\n` +
      `   Unlock chat for everyone or allow/unmute ID(s).\n` +
      `   Example: .UOOA ALL · .UOOA ID 3 ID 2\n\n` +
      `10. .RAC (Owner/Admin)\n` +
      `   Permanently clear ALL messages in this group for everyone.\n` +
      `   Example: .RAC`
    );
  }
  return (
    `🤖 [MENU BOT PENJAGA GRUP — ID 0]\n` +
    `Akses Bot: ${botAllowAll ? 'Semua Anggota (.MENU/.BRAT/.DARKTP)' : 'Khusus Owner & Admin'}\n` +
    `Tips: Bisa tumpuk ID (contoh: ID 3 ID 2) atau pakai ALL.\n\n` +
    `1. .BRAT <teks>\n` +
    `   Buat stiker PNG putih polos otomatis.\n` +
    `   Contoh: .BRAT HELLO\n\n` +
    `2. .DARKTP <teks>\n` +
    `   Buat pengumuman & langsung di-pin!\n` +
    `   Contoh: .DARKTP HALO SEMUA\n\n` +
    `3. .HO ID <id...> / .HO ALL (Owner/Admin)\n` +
    `   Hapus & keluarkan 1, banyak ID, atau ALL (Anti-Kudeta aktif).\n` +
    `   Contoh: .HO ID 3 ID 2 · .HO ALL\n\n` +
    `4. .AD ID <id...> / .AD ALL (Owner/Admin)\n` +
    `   Tambahkan ID atau ALL kontak tersimpan ke grup.\n` +
    `   Contoh: .AD ID 3 ID 2 · .AD ALL\n\n` +
    `5. .ADM ID <id...> / .ADM ALL (Owner/Admin)\n` +
    `   Angkat ID atau ALL anggota menjadi Admin grup.\n` +
    `   Contoh: .ADM ID 3 ID 2 · .ADM ALL\n\n` +
    `6. .RADM ID <id...> / .RADM ALL (Owner / Anti-Kudeta)\n` +
    `   Cabut jabatan Admin menjadi Member biasa.\n` +
    `   Contoh: .RADM ID 3 ID 2 · .RADM ALL\n\n` +
    `7. .RGB GB (Khusus Owner)\n` +
    `   Hapus grup ini secara permanen.\n` +
    `   Contoh: .RGB GB\n\n` +
    `8. .OOA ALL / .OOA ID <id...> (Owner/Admin)\n` +
    `   Kunci chat (hanya Owner & Admin) atau bisukan ID.\n` +
    `   Contoh: .OOA ALL · .OOA ID 3 ID 2\n\n` +
    `9. .UOOA ALL / .UOOA ID <id...> (Owner/Admin)\n` +
    `   Buka kunci chat semua orang atau izinkan ID.\n` +
    `   Contoh: .UOOA ALL · .UOOA ID 3 ID 2\n\n` +
    `10. .RAC (Owner/Admin)\n` +
    `   Hapus semua chat di grup ini secara permanen untuk semua orang.\n` +
    `   Contoh: .RAC`
  );
}

export function getMaxCharsForRole(role: TeamRole): number {
  return role === 'MEMBER' ? 600 : 1500;
}

export function cleanText(value: unknown, maxLen: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLen) : '';
}

export function inferMime(raw: string | undefined, name: string | undefined, kind: 'image' | 'video' | 'audio' | 'file'): string {
  const m = (raw || '').trim().toLowerCase();
  if (m && m !== 'application/octet-stream') return m;
  const ext = (name || '').split('.').pop()?.toLowerCase() || '';
  const map: Record<string, string> = {
    mp4: 'video/mp4',
    m4v: 'video/mp4',
    mov: 'video/mp4',
    webm: kind === 'audio' ? 'audio/webm' : 'video/webm',
    ogv: 'video/ogg',
    mkv: 'video/webm',
    '3gp': 'video/3gpp',
    avi: 'video/mp4',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    gif: 'image/gif',
    webp: 'image/webp',
    avif: 'image/avif',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    m4a: 'audio/mp4',
  };
  if (map[ext]) return map[ext];
  if (kind === 'video') return 'video/mp4';
  if (kind === 'image') return 'image/png';
  if (kind === 'audio') return 'audio/mpeg';
  return 'application/octet-stream';
}

export function isVideoFile(file: { type?: string; name?: string }): boolean {
  return (
    (file.type || '').toLowerCase().startsWith('video/') ||
    /\.(mp4|m4v|mov|mkv|webm|3gp|avi|flv|ogv)$/i.test(file.name || '')
  );
}

export function isImageFile(file: { type?: string; name?: string }): boolean {
  return (
    (file.type || '').toLowerCase().startsWith('image/') ||
    /\.(jpe?g|png|gif|webp|avif|svg)$/i.test(file.name || '')
  );
}

export function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function getAvatarHue(id: string): number {
  let acc = 7;
  for (const ch of id) {
    acc = (acc * 31 + ch.charCodeAt(0)) % 360;
  }
  return acc;
}

export function getAvatarInitial(displayName: string, id: string): string {
  if (id === BOT_ID) return '✦';
  const cleaned = String(displayName || '').replace(/^\[/, '').trim();
  return (cleaned[0] || String(id || '')[0] || '?').toUpperCase();
}

export function formatTimeShort(ts: number): string {
  return new Date(ts).toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDateDivider(ts: number): string {
  return new Date(ts).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.ceil(bytes / 1024))} KB`;
}

/**
 * Pure state machine for single-shot, manually replayable video/audio stickers.
 * Enforces NO automatic looping while allowing unlimited manual replays.
 */
export function transitionStickerPlayback(
  current: StickerPlayState,
  event: 'PLAY' | 'ENDED' | 'STOP' | 'REPLAY'
): { state: StickerPlayState; rewind: boolean; shouldLoop: false } {
  switch (event) {
    case 'PLAY':
      // If previously ended, always rewind to 0 so the sticker is never single-use.
      return { state: 'playing', rewind: current === 'ended' || current === 'idle', shouldLoop: false };
    case 'REPLAY':
      return { state: 'playing', rewind: true, shouldLoop: false };
    case 'ENDED':
      return { state: 'ended', rewind: false, shouldLoop: false };
    case 'STOP':
      return { state: 'idle', rewind: true, shouldLoop: false };
  }
}

export function generateUid(prefix = 'm'): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}
