import type { AiModelId, AiModelOption, StickerPlayState, TeamRole } from '../types/xzchat';

export const BOT_ID = 'XZURE_AI';
export const SYSTEM_BOT_ID = '0';
export const DEFAULT_BOT_NAME = 'XZURE AI';
export const WHATSAPP_CHANNEL_URL = 'https://whatsapp.com/channel/0029Vb9G6D71yT2AUCr8ey2c';
export const MAX_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_STICKER_BYTES = 20 * 1024 * 1024;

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
  '1': { name: 'XZURE', role: 'OWNER', roleLabel: 'OWNER', dailyLimit: -1 },
  '2': { name: 'BLUE', role: 'TANGAN_KANAN', roleLabel: 'TANGAN KANAN', dailyLimit: 300 },
  '3': { name: 'RED', role: 'TANGAN_KIRI', roleLabel: 'TANGAN KIRI', dailyLimit: 300 },
};

export const ROLE_LIMITS: Record<TeamRole, number> = {
  OWNER: -1, // Unlimited (∞)
  TANGAN_KANAN: 300,
  TANGAN_KIRI: 300,
  MEMBER: 150,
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
  return ROLE_LIMITS[role] ?? 150;
}

/**
 * Pure chat-permission evaluator for group chat lock (.OOA / .UOOA).
 * Group Owner, global OWNER, and Admins can always chat.
 */
export function canSendInGroup(params: {
  userId: string;
  userRole: TeamRole;
  group: {
    ownerId: string;
    admins: string[];
    onlyAdminChat?: boolean;
    mutedIds?: string[];
    allowedIds?: string[];
  };
}): { allowed: true } | { allowed: false; reason: 'only_admin' | 'muted' } {
  const { userId, userRole, group } = params;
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
      `   Example: .UOOA ALL · .UOOA ID 3 ID 2`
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
    `   Contoh: .UOOA ALL · .UOOA ID 3 ID 2`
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
  const cleaned = displayName.replace(/^\[/, '').trim();
  return (cleaned[0] || id[0] || '?').toUpperCase();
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
