import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import {
  AI_MODELS,
  DEFAULT_AI_MODEL,
  MAX_SERVER_MEDIA_RELAY_BYTES,
  OFFICIAL_GROUP_ID,
  OFFICIAL_GROUP_NAME,
  ROLE_LABELS,
  ROLE_LIMITS,
  SYSTEM_BOT_ID,
  TEAM_META,
  VALID_AVATAR_FRAME_IDS,
  WHATSAPP_CHANNEL_URL,
  buildBotMenuText,
  canSendInGroup,
  canUseAvatarFrame,
  cleanText,
  evaluateAntiCoup,
  getDefaultAvatarFrame,
  getMaxCharsForRole,
  isGroupId,
  isOfficialGroupId,
  isUnlimitedQuota,
  isValidUserId,
  parseGroupBotCommand,
  resolveEffectiveAvatarFrame,
  sanitizeModelId,
  validateContactSearchId,
} from './src/utils/chatLogic.ts';
import type { AvatarFrameId, CallSignalData, GroupInfo, SavedContact, StickerMeta, TeamRole } from './src/types/xzchat.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

const SESSION_COOKIE = 'xz_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const SESSION_RENEW_THRESHOLD_MS = 15 * 24 * 60 * 60 * 1000; // renew when < 15 days left

// Persistent JSON data store (no external database required when Firebase is declined).
const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');
const MEDIA_DIR = path.join(DATA_DIR, 'media');
const MEDIA_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
const SAFE_INLINE_MIME_PREFIXES = ['image/', 'video/', 'audio/'];
const BLOCKED_MEDIA_MIMES = new Set([
  'image/svg+xml',
  'text/html',
  'application/xhtml+xml',
  'application/javascript',
  'text/javascript',
]);

interface StoredMediaMeta {
  mediaId: string;
  ownerId: string;
  recipientId?: string;
  groupId?: string;
  mime: string;
  name: string;
  size: number;
  createdAt: number;
}

interface StoredUser {
  id: string;
  username: string;
  usernameLower: string;
  displayName: string;
  email?: string;
  picture?: string;
  avatarFrame?: AvatarFrameId;
  role: TeamRole;
  provider: 'local' | 'google' | 'team';
  passwordHash?: string;
  passwordSalt?: string;
  createdAt: number;
  lastLoginAt: number;
  blockedIds?: string[];
  banUntil?: number | null;
  banReason?: string;
  bannedBy?: string;
  bannedAt?: number | null;
}

interface StoredStory {
  id: string;
  authorId: string;
  authorName: string;
  authorRole: TeamRole;
  authorFrame?: AvatarFrameId;
  mediaType: 'image' | 'video';
  mediaId: string;
  mime: string;
  caption?: string;
  filterId: string;
  musicId: string;
  musicTitle?: string;
  musicMediaId?: string;
  musicMime?: string;
  replaceVideoAudio?: boolean;
  createdAt: number;
  expiresAt: number;
  viewedBy: string[];
}

interface StoredRelayMessage {
  fromId: string;
  msgId: string;
  p2pType: 'new' | 'edit' | 'delete' | 'vote' | 'group_deleted' | 'group_cleared' | 'call_signal';
  kind?: string;
  text?: string;
  lat?: number;
  lon?: number;
  cid?: string;
  enc?: { v: number; iv: string; ct: string };
  poll?: { opts: string[]; multi: boolean; sel?: number[] };
  callSignal?: CallSignalData;
  at: number;
  isGroup?: boolean;
  groupId?: string;
  groupName?: string;
  groupMeta?: GroupInfo;
  bratText?: string;
  mediaId?: string;
  mediaName?: string;
  mediaMime?: string;
  mediaSize?: number;
  stickerMeta?: StickerMeta;
}

interface StoredMaintenanceState {
  enabled: boolean;
  message: string;
  updatedAt: number | null;
  updatedBy?: string;
}

interface StoreShape {
  sessionSecret?: string;
  portalPassHash?: string;
  portalPassSalt?: string;
  maintenance?: StoredMaintenanceState;
  usersById: Record<string, StoredUser>;
  usernameToId: Record<string, string>;
  emailToId: Record<string, string>;
  contactsByUser: Record<string, Record<string, SavedContact>>;
  groups: Record<string, GroupInfo>;
  inboxes: Record<string, StoredRelayMessage[]>;
  quotas: Record<string, number>; // key: `${userId}_${YYYY-MM-DD}`
  globalDailyStats: Record<string, number>; // key: `YYYY-MM-DD`
  revokedTokens: Record<string, number>;
  mediaMeta: Record<string, StoredMediaMeta>;
  stories?: StoredStory[];
}

const DEFAULT_STORE: StoreShape = {
  usersById: {},
  usernameToId: {},
  emailToId: {},
  contactsByUser: {},
  groups: {},
  inboxes: {},
  quotas: {},
  globalDailyStats: {},
  revokedTokens: {},
  mediaMeta: {},
  stories: [],
};

const STORE_BACKUP_PATH = `${STORE_PATH}.bak`;

function parseStoreJson(filePath: string): StoreShape | null {
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreShape>;
    return {
      sessionSecret: typeof parsed.sessionSecret === 'string' ? parsed.sessionSecret : undefined,
      portalPassHash: typeof parsed.portalPassHash === 'string' ? parsed.portalPassHash : undefined,
      portalPassSalt: typeof parsed.portalPassSalt === 'string' ? parsed.portalPassSalt : undefined,
      maintenance:
        parsed.maintenance && typeof parsed.maintenance === 'object'
          ? {
              enabled: Boolean(parsed.maintenance.enabled),
              message:
                typeof parsed.maintenance.message === 'string'
                  ? parsed.maintenance.message.slice(0, 240)
                  : '',
              updatedAt:
                typeof parsed.maintenance.updatedAt === 'number'
                  ? parsed.maintenance.updatedAt
                  : null,
              updatedBy:
                typeof parsed.maintenance.updatedBy === 'string'
                  ? parsed.maintenance.updatedBy
                  : undefined,
            }
          : undefined,
      usersById: parsed.usersById ?? {},
      usernameToId: parsed.usernameToId ?? {},
      emailToId: parsed.emailToId ?? {},
      contactsByUser: parsed.contactsByUser ?? {},
      groups: parsed.groups ?? {},
      inboxes: parsed.inboxes ?? {},
      quotas: parsed.quotas ?? {},
      globalDailyStats: parsed.globalDailyStats ?? {},
      revokedTokens: parsed.revokedTokens ?? {},
      mediaMeta: parsed.mediaMeta ?? {},
      stories: Array.isArray(parsed.stories) ? parsed.stories : [],
    };
  } catch {
    return null;
  }
}

function ensureStoreLoaded(): StoreShape {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(STORE_PATH)) {
    const fromBak = fs.existsSync(STORE_BACKUP_PATH) ? parseStoreJson(STORE_BACKUP_PATH) : null;
    if (fromBak) return fromBak;
    const fresh = structuredClone(DEFAULT_STORE);
    fresh.sessionSecret = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(STORE_PATH, JSON.stringify(fresh, null, 2), 'utf8');
    return fresh;
  }
  const loaded = parseStoreJson(STORE_PATH);
  if (loaded) return loaded;
  const fromBak = fs.existsSync(STORE_BACKUP_PATH) ? parseStoreJson(STORE_BACKUP_PATH) : null;
  if (fromBak) return fromBak;
  const fresh = structuredClone(DEFAULT_STORE);
  fresh.sessionSecret = crypto.randomBytes(32).toString('hex');
  return fresh;
}

// Ephemeral in-memory typing state (auto-expires after 6 seconds, zero disk writes & zero AI quota)
const TYPING_TTL_MS = 6000;
const typingMap = new Map<string, number>();

function setTypingFlag(targetId: string, senderId: string): void {
  typingMap.set(`${targetId}::${senderId}`, Date.now() + TYPING_TTL_MS);
}

function getActiveTypingSenders(targetId: string): string[] {
  const now = Date.now();
  const prefix = `${targetId}::`;
  const senders: string[] = [];
  for (const [key, exp] of typingMap.entries()) {
    if (exp <= now) {
      typingMap.delete(key);
      continue;
    }
    if (key.startsWith(prefix)) {
      senders.push(key.slice(prefix.length));
    }
  }
  return senders;
}

function broadcastToGroup(
  grp: GroupInfo,
  payload: Omit<StoredRelayMessage, 'isGroup' | 'groupId' | 'groupName' | 'groupMeta'>,
  excludeId?: string
): void {
  const full: StoredRelayMessage = {
    ...payload,
    isGroup: true,
    groupId: grp.groupId,
    groupName: grp.name,
    groupMeta: grp,
  };
  for (const memberId of grp.members) {
    if (memberId === payload.fromId || (excludeId && memberId === excludeId)) continue;
    if (!store.inboxes[memberId]) store.inboxes[memberId] = [];
    store.inboxes[memberId].push(full);
    if (store.inboxes[memberId].length > 200) {
      store.inboxes[memberId] = store.inboxes[memberId].slice(-200);
    }
  }
}

const store = ensureStoreLoaded();

// Persistent signing secret: survives restarts & prevents false "Sesi berakhir" errors.
if (!store.sessionSecret || store.sessionSecret.length < 32) {
  store.sessionSecret = crypto.randomBytes(32).toString('hex');
}
const SESSION_SECRET = process.env.SESSION_SECRET?.trim() || store.sessionSecret;

function persistStore(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    if (fs.existsSync(STORE_PATH)) {
      fs.copyFileSync(STORE_PATH, STORE_BACKUP_PATH);
      try {
        fs.chmodSync(STORE_BACKUP_PATH, 0o600);
      } catch {
        // ignore on filesystems that disallow chmod
      }
    }
    const tmp = `${STORE_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, STORE_PATH);
    try {
      fs.chmodSync(STORE_PATH, 0o600);
    } catch {
      // ignore on filesystems that disallow chmod
    }
  } catch (err) {
    console.error('Failed to persist store:', err);
  }
}

// Per-IP + scope failed-auth brute-force lockout (5 failures -> 5 min cooldown)
const AUTH_LOCKOUT_MAX = 5;
const AUTH_LOCKOUT_WINDOW_MS = 5 * 60 * 1000;
const authFailures = new Map<string, { count: number; resetAt: number }>();

function getAuthFailureKey(req: express.Request, scope: string, ident = ''): string {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  return `${scope}::${ip}::${ident.toLowerCase()}`;
}

function isAuthLockedOut(key: string): boolean {
  const entry = authFailures.get(key);
  if (!entry) return false;
  if (entry.resetAt <= Date.now()) {
    authFailures.delete(key);
    return false;
  }
  return entry.count >= AUTH_LOCKOUT_MAX;
}

function recordAuthFailure(key: string): void {
  const now = Date.now();
  const entry = authFailures.get(key);
  if (!entry || entry.resetAt <= now) {
    authFailures.set(key, { count: 1, resetAt: now + AUTH_LOCKOUT_WINDOW_MS });
    return;
  }
  entry.count += 1;
}

function clearAuthFailures(key: string): void {
  authFailures.delete(key);
}

// Seed official Team directory slots (without hardcoded passwords)
// AND guarantee mutual pre-saved contacts between OWNER (1), TANGAN KANAN (2), and TANGAN KIRI (3).
function ensureTeamMutualContacts(targetId?: string): boolean {
  const teamIds = Object.keys(TEAM_META);
  const idsToCheck = targetId ? (TEAM_META[targetId] ? [targetId] : []) : teamIds;
  let changed = false;
  for (const ownerId of idsToCheck) {
    if (!store.contactsByUser[ownerId]) {
      store.contactsByUser[ownerId] = {};
      changed = true;
    }
    for (const peerId of teamIds) {
      if (peerId === ownerId) continue;
      if (!store.contactsByUser[ownerId][peerId]) {
        const meta = TEAM_META[peerId];
        store.contactsByUser[ownerId][peerId] = {
          contactId: peerId,
          alias: meta.name,
          fav: true,
          savedAt: Date.now(),
        };
        changed = true;
      }
    }
  }
  return changed;
}

// Seed reserved non-loginable Bot account (ID 0 — separate from Owner ID 1)
if (!store.usersById[SYSTEM_BOT_ID]) {
  store.usersById[SYSTEM_BOT_ID] = {
    id: SYSTEM_BOT_ID,
    username: 'BOT',
    usernameLower: 'bot',
    displayName: 'Bot Penjaga Grup',
    role: 'MEMBER',
    provider: 'team',
    createdAt: Date.now(),
    lastLoginAt: 0,
  };
}
store.usernameToId['bot'] = SYSTEM_BOT_ID;

// Server-only Team portal login usernames (never exported into public client JS bundle)
const TEAM_LOGIN_NAMES: Record<string, string> = {
  '1': (process.env.OWNER_USERNAME || 'XZURE').trim().toUpperCase(),
  '2': (process.env.KANAN_USERNAME || 'BLUE').trim().toUpperCase(),
  '3': (process.env.KIRI_USERNAME || 'RED').trim().toUpperCase(),
};

for (const [id, meta] of Object.entries(TEAM_META)) {
  const loginName = TEAM_LOGIN_NAMES[id] || meta.name;
  if (!store.usersById[id]) {
    store.usersById[id] = {
      id,
      username: loginName,
      usernameLower: loginName.toLowerCase(),
      displayName: loginName,
      avatarFrame: getDefaultAvatarFrame(meta.role),
      role: meta.role,
      provider: 'team',
      createdAt: Date.now(),
      lastLoginAt: 0,
    };
  } else if (!store.usersById[id].avatarFrame) {
    store.usersById[id].avatarFrame = getDefaultAvatarFrame(meta.role);
  }
  store.usernameToId[loginName.toLowerCase()] = id;
}
ensureTeamMutualContacts();
persistStore();

// Crypto helpers
function hashPassword(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

function verifyPassword(password: string, expectedHash: string, salt: string): boolean {
  const computed = crypto.scryptSync(password, salt, 64);
  const target = Buffer.from(expectedHash, 'hex');
  if (computed.length !== target.length) return false;
  return crypto.timingSafeEqual(computed, target);
}

function signToken(payload: Record<string, unknown>): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken<T = Record<string, unknown>>(token: string): T | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

const B64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;
const ALLOWED_MESSAGE_KINDS = new Set([
  'text',
  'image',
  'video',
  'audio',
  'sticker',
  'file',
  'loc',
  'contact',
  'poll',
]);

function timingSafeEqualDigest(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function sanitizeRelayEnvelope(
  raw: unknown
): { v: number; iv: string; ct: string } | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const env = raw as { v?: unknown; iv?: unknown; ct?: unknown };
  const v = Number(env.v);
  if (v !== 2) return undefined;
  if (typeof env.iv !== 'string' || env.iv.length < 12 || env.iv.length > 32 || !B64_PATTERN.test(env.iv)) {
    return undefined;
  }
  if (typeof env.ct !== 'string' || env.ct.length < 24 || env.ct.length > 16000 || !B64_PATTERN.test(env.ct)) {
    return undefined;
  }
  return { v: 2, iv: env.iv, ct: env.ct };
}

function sanitizeMessageKind(raw: unknown): string {
  return typeof raw === 'string' && ALLOWED_MESSAGE_KINDS.has(raw) ? raw : 'text';
}

function todayKey(): string {
  // Consistent WIB (UTC+7) day boundary so Indonesian users reset cleanly at 00:00 WIB
  const wib = new Date(Date.now() + 7 * 60 * 60 * 1000);
  return wib.toISOString().slice(0, 10);
}

function allocateMemberId(): string {
  for (let i = 0; i < 60; i++) {
    const n = crypto.randomInt(100000, 999999);
    const id = String(n);
    if (!store.usersById[id]) return id;
  }
  return String(100000 + (Date.now() % 899999));
}

function parseEmailList(raw: string | undefined): string[] {
  return (raw || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

function roleForGoogleEmail(email: string): { role: TeamRole; fixedId?: string } {
  const normalized = email.trim().toLowerCase();
  if (parseEmailList(process.env.TEAM_OWNER_EMAILS).includes(normalized)) {
    return { role: 'OWNER', fixedId: '1' };
  }
  if (parseEmailList(process.env.TEAM_KANAN_EMAILS).includes(normalized)) {
    return { role: 'TANGAN_KANAN', fixedId: '2' };
  }
  if (parseEmailList(process.env.TEAM_KIRI_EMAILS).includes(normalized)) {
    return { role: 'TANGAN_KIRI', fixedId: '3' };
  }
  return { role: 'MEMBER' };
}

function getTeamEnvPasscode(id: string): string {
  if (id === '1') return (process.env.TEAM_OWNER_PASSCODE || '').trim();
  if (id === '2') return (process.env.TEAM_KANAN_PASSCODE || '').trim();
  if (id === '3') return (process.env.TEAM_KIRI_PASSCODE || '').trim();
  return '';
}

function getPortalPasscode(): string {
  return (process.env.PORTAL_PASSCODE || '').trim();
}

function isPortalConfigured(): boolean {
  return Boolean(getPortalPasscode()) || Boolean(store.portalPassHash && store.portalPassSalt);
}

let lastQuotaPruneDay = '';
function pruneStaleQuotas(today: string) {
  if (lastQuotaPruneDay === today) return;
  lastQuotaPruneDay = today;
  let changed = false;
  for (const key of Object.keys(store.quotas)) {
    if (!key.endsWith(`_${today}`)) {
      delete store.quotas[key];
      changed = true;
    }
  }
  if (changed) persistStore();
}

function ensureOfficialGroup(enrollUserId?: string): GroupInfo {
  let changed = false;
  let grp = store.groups[OFFICIAL_GROUP_ID];
  if (!grp) {
    grp = {
      groupId: OFFICIAL_GROUP_ID,
      name: OFFICIAL_GROUP_NAME,
      ownerId: '1',
      admins: ['1', '2', '3'],
      members: ['1', '2', '3'],
      botEnabled: true,
      antiKudeta: true,
      botAllowAll: false,
      onlyAdminChat: true,
      mutedIds: [],
      allowedIds: [],
      isOfficial: true,
      createdAt: Date.now(),
    };
    store.groups[OFFICIAL_GROUP_ID] = grp;
    changed = true;
  } else {
    if (!grp.isOfficial) {
      grp.isOfficial = true;
      changed = true;
    }
    if (!grp.onlyAdminChat) {
      grp.onlyAdminChat = true;
      changed = true;
    }
    if (grp.name !== OFFICIAL_GROUP_NAME) {
      grp.name = OFFICIAL_GROUP_NAME;
      changed = true;
    }
    for (const tid of ['1', '2', '3']) {
      if (!grp.admins.includes(tid)) {
        grp.admins.push(tid);
        changed = true;
      }
      if (!grp.members.includes(tid)) {
        grp.members.push(tid);
        changed = true;
      }
    }
  }

  const allIds = enrollUserId ? [enrollUserId] : Object.keys(store.usersById);
  for (const uid of allIds) {
    if (uid === SYSTEM_BOT_ID || !isValidUserId(uid)) continue;
    if (!grp.members.includes(uid)) {
      grp.members.push(uid);
      changed = true;
    }
  }

  if (changed) persistStore();
  return grp;
}

ensureOfficialGroup();

function sanitizeStickerMeta(raw: unknown): StickerMeta | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const mime = typeof r.mime === 'string' ? cleanText(r.mime, 64) : 'image/png';
  return {
    vid: Boolean(r.vid),
    snd: Boolean(r.snd),
    mime: BLOCKED_MEDIA_MIMES.has(mime.toLowerCase()) ? 'image/png' : mime,
    amime: typeof r.amime === 'string' ? cleanText(r.amime, 64) : undefined,
    asize: typeof r.asize === 'number' && Number.isFinite(r.asize) && r.asize >= 0 ? Math.min(r.asize, MAX_SERVER_MEDIA_RELAY_BYTES) : undefined,
    mediaId: typeof r.mediaId === 'string' && MEDIA_ID_PATTERN.test(r.mediaId) ? r.mediaId : undefined,
    loop: false,
  };
}

function sanitizeMediaMime(raw: unknown): string {
  const mime = String(raw || 'application/octet-stream').split(';')[0].trim().toLowerCase();
  if (!mime || BLOCKED_MEDIA_MIMES.has(mime) || !/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(mime)) {
    return 'application/octet-stream';
  }
  return mime;
}

function verifySafeMediaMime(buf: Buffer, declaredMime: string): string {
  const clean = sanitizeMediaMime(declaredMime);
  if (clean === 'application/octet-stream') return clean;
  if (buf.length < 12) return 'application/octet-stream';
  const headText = buf.subarray(0, 128).toString('utf8').toLowerCase().trimStart();
  if (
    headText.startsWith('<!doctype') ||
    headText.startsWith('<html') ||
    headText.startsWith('<svg') ||
    headText.startsWith('<script') ||
    headText.startsWith('<?xml')
  ) {
    return 'application/octet-stream';
  }
  const b0 = buf[0];
  const b1 = buf[1];
  const b2 = buf[2];
  const b3 = buf[3];
  const isPng = b0 === 0x89 && b1 === 0x50 && b2 === 0x4e && b3 === 0x47;
  const isJpeg = b0 === 0xff && b1 === 0xd8 && b2 === 0xff;
  const isGif = b0 === 0x47 && b1 === 0x49 && b2 === 0x46 && b3 === 0x38;
  const isRiff = b0 === 0x52 && b1 === 0x49 && b2 === 0x46 && b3 === 0x46;
  const isWebp = isRiff && buf.subarray(8, 12).toString('ascii') === 'WEBP';
  const isWav = isRiff && buf.subarray(8, 12).toString('ascii') === 'WAVE';
  const isFtyp = buf.subarray(4, 8).toString('ascii') === 'ftyp';
  const isEbml = b0 === 0x1a && b1 === 0x45 && b2 === 0xdf && b3 === 0xa3;
  const isOgg = b0 === 0x4f && b1 === 0x67 && b2 === 0x67 && b3 === 0x53;
  const isMp3 = (b0 === 0x49 && b1 === 0x44 && b2 === 0x33) || (b0 === 0xff && (b1 & 0xe0) === 0xe0);
  if (clean.startsWith('image/')) {
    if (isPng || isJpeg || isGif || isWebp || isFtyp) return clean;
    return 'application/octet-stream';
  }
  if (clean.startsWith('video/')) {
    if (isFtyp || isEbml || isOgg) return clean;
    return 'application/octet-stream';
  }
  if (clean.startsWith('audio/')) {
    if (isMp3 || isWav || isOgg || isEbml || isFtyp) return clean;
    return 'application/octet-stream';
  }
  return clean;
}

const DUMMY_PW_SALT = '00112233445566778899aabbccddeeff';
const DUMMY_PW_HASH = crypto.scryptSync('xz_dummy_timing_guard_secret', DUMMY_PW_SALT, 64).toString('hex');

const sleepMs = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function isUserBanned(u: StoredUser | undefined): boolean {
  if (!u || !u.banUntil) return false;
  if (u.banUntil === -1) return true;
  if (u.banUntil > Date.now()) return true;
  // Auto-clear expired ban
  u.banUntil = null;
  u.banReason = undefined;
  u.bannedBy = undefined;
  u.bannedAt = null;
  return false;
}

function buildBanInfo(u: StoredUser) {
  const permanent = u.banUntil === -1;
  return {
    permanent,
    banUntil: typeof u.banUntil === 'number' ? u.banUntil : -1,
    banReason: u.banReason || 'Melanggar Ketentuan Layanan XZChat.',
    bannedAt: typeof u.bannedAt === 'number' ? u.bannedAt : Date.now(),
  };
}

function formatBanError(u: StoredUser): string {
  const reasonPart = u.banReason ? ` Alasan: ${u.banReason}` : '';
  if (u.banUntil === -1) {
    return `Akun ini tidak bisa menggunakan XZChat (ban permanen).${reasonPart}`;
  }
  const untilStr = u.banUntil
    ? new Date(u.banUntil).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
    : '';
  return `Akun dalam peninjauan sementara hingga ${untilStr}.${reasonPart}`;
}

function isHiddenTeamId(id: string): boolean {
  return id === '1' || id === '2' || id === '3';
}

function isBlockedBy(recipientId: string, senderId: string): boolean {
  const recipient = store.usersById[recipientId];
  return Boolean(recipient?.blockedIds?.includes(senderId));
}

function serializeUser(u: StoredUser) {
  const today = todayKey();
  pruneStaleQuotas(today);
  const limit = ROLE_LIMITS[u.role] ?? 30;
  const unlimited = isUnlimitedQuota(u.role, limit);
  const used = store.quotas[`${u.id}_${today}`] ?? 0;
  const banned = isUserBanned(u);
  return {
    id: u.id,
    name: u.displayName || u.username,
    email: u.email,
    picture: u.picture,
    avatarFrame: resolveEffectiveAvatarFrame(u.role, u.avatarFrame),
    role: u.role,
    roleLabel: ROLE_LABELS[u.role],
    dailyLimit: unlimited ? -1 : limit,
    usedToday: used,
    remainingToday: unlimited ? -1 : Math.max(0, limit - used),
    isUnlimited: unlimited,
    provider: u.provider,
    blockedIds: Array.isArray(u.blockedIds) ? u.blockedIds : [],
    banUntil: banned ? u.banUntil : null,
    banReason: banned ? u.banReason : undefined,
    bannedAt: banned ? (u.bannedAt ?? null) : null,
  };
}

// Single-use CAPTCHA nonce tracker (prevents replay)
const usedCaptchaNonces = new Map<string, number>();
function pruneNonces() {
  const now = Date.now();
  for (const [k, exp] of usedCaptchaNonces) {
    if (exp < now) usedCaptchaNonces.delete(k);
  }
}

function generateCaptchaSvg(code: string): string {
  const width = 188;
  const height = 56;
  const colors = ['#043b2c', '#0b4a6e', '#065f46', '#1e3a5f', '#0f4c5c'];
  let lines = '';
  for (let i = 0; i < 6; i++) {
    const x1 = crypto.randomInt(0, width);
    const y1 = crypto.randomInt(4, height - 4);
    const x2 = crypto.randomInt(0, width);
    const y2 = crypto.randomInt(4, height - 4);
    const op = (0.18 + crypto.randomInt(0, 18) / 100).toFixed(2);
    lines += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#0a8a62" stroke-opacity="${op}" stroke-width="1.6"/>`;
  }
  let dots = '';
  for (let i = 0; i < 24; i++) {
    const cx = crypto.randomInt(4, width - 4);
    const cy = crypto.randomInt(4, height - 4);
    dots += `<circle cx="${cx}" cy="${cy}" r="${(0.8 + crypto.randomInt(0, 12) / 10).toFixed(1)}" fill="#00684a" opacity="0.22"/>`;
  }
  let chars = '';
  const startX = 24;
  const stepX = 31;
  for (let i = 0; i < code.length; i++) {
    const x = startX + i * stepX + crypto.randomInt(-3, 4);
    const y = 37 + crypto.randomInt(-5, 5);
    const rot = crypto.randomInt(-18, 19);
    const fill = colors[crypto.randomInt(0, colors.length)];
    chars += `<text x="${x}" y="${y}" font-family="JetBrains Mono,monospace" font-size="25" font-weight="800" fill="${fill}" transform="rotate(${rot} ${x} ${y})">${code[i]}</text>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Kode verifikasi keamanan">${'<rect width="188" height="56" rx="12" fill="#edf8f6"/>'}${lines}${dots}${chars}</svg>`;
}

async function verifyCaptchaPayload(
  req: Request,
  body: Record<string, unknown>
): Promise<{ ok: true } | { ok: false; error: string }> {
  const turnstileSecret = (process.env.TURNSTILE_SECRET_KEY || '').trim();
  const cfToken = typeof body.cfToken === 'string' ? body.cfToken.trim() : '';

  if (turnstileSecret && cfToken) {
    try {
      const form = new FormData();
      form.append('secret', turnstileSecret);
      form.append('response', cfToken);
      const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
      if (forwarded) form.append('remoteip', forwarded);
      const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        body: form,
      });
      const outcome = (await res.json()) as { success?: boolean };
      if (outcome.success) return { ok: true };
      return { ok: false, error: 'Verifikasi anti-bot Turnstile gagal. Silakan ulangi.' };
    } catch {
      return { ok: false, error: 'Gagal menghubungi server verifikasi anti-bot.' };
    }
  }

  // Built-in HMAC-signed single-use SVG CAPTCHA verification
  pruneNonces();
  const captchaToken = typeof body.captchaToken === 'string' ? body.captchaToken.trim() : '';
  const captchaAnswer = typeof body.captchaAnswer === 'string' ? body.captchaAnswer.trim().toUpperCase() : '';
  if (!captchaToken || !captchaAnswer) {
    return { ok: false, error: 'Selesaikan verifikasi CAPTCHA terlebih dahulu.' };
  }
  const parsed = verifyToken<{ nonce: string; hash: string; exp: number }>(captchaToken);
  if (!parsed || parsed.exp < Date.now()) {
    return { ok: false, error: 'Kode CAPTCHA sudah kedaluwarsa. Muat ulang kode.' };
  }
  if (usedCaptchaNonces.has(parsed.nonce)) {
    return { ok: false, error: 'Kode CAPTCHA sudah dipakai. Muat ulang kode baru.' };
  }
  const answerHash = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`${parsed.nonce}:${captchaAnswer}`)
    .digest('hex');
  const a = Buffer.from(answerHash);
  const b = Buffer.from(parsed.hash);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, error: 'Kode CAPTCHA tidak sesuai. Silakan coba lagi.' };
  }
  usedCaptchaNonces.set(parsed.nonce, parsed.exp);
  return { ok: true };
}

// Parse cookie header safely
function readCookie(req: Request, name: string): string {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return '';
}

function isHttpsRequest(req?: Request): boolean {
  if (!req) return isProd;
  if (req.secure) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https' || isProd;
}

function cookieOptions(maxAge: number, req?: Request) {
  const https = isHttpsRequest(req);
  return {
    httpOnly: true,
    secure: https,
    sameSite: (https ? 'none' : 'lax') as 'none' | 'lax',
    ...(https ? { partitioned: true } : {}),
    maxAge,
    path: '/',
  };
}

function issueSession(res: Response, user: StoredUser, req?: Request): string {
  const jti = crypto.randomBytes(12).toString('hex');
  const exp = Date.now() + SESSION_TTL_MS;
  const token = signToken({ uid: user.id, role: user.role, jti, exp });
  res.cookie(SESSION_COOKIE, token, cookieOptions(SESSION_TTL_MS, req));
  return token;
}

function clearSessionCookie(res: Response, req?: Request) {
  res.cookie(SESSION_COOKIE, '', cookieOptions(0, req));
}

function pruneRevokedTokens(): void {
  const now = Date.now();
  for (const [jti, exp] of Object.entries(store.revokedTokens)) {
    if (exp <= now) delete store.revokedTokens[jti];
  }
}

interface AuthedRequest extends Request {
  user?: StoredUser;
  sessionToken?: string;
  sessionJti?: string;
}

function extractToken(req: Request): string {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return readCookie(req, SESSION_COOKIE);
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const token = extractToken(req);
  if (!token) {
    res.status(401).json({ error: 'Silakan masuk terlebih dahulu.' });
    return;
  }
  const payload = verifyToken<{ uid: string; jti: string; exp: number }>(token);
  if (!payload || payload.exp < Date.now() || store.revokedTokens[payload.jti]) {
    clearSessionCookie(res, req);
    res.status(401).json({ error: 'Sesi berakhir. Silakan masuk kembali.' });
    return;
  }
  const user = store.usersById[payload.uid];
  if (!user) {
    clearSessionCookie(res, req);
    res.status(401).json({ error: 'Akun tidak ditemukan.' });
    return;
  }
  if (isUserBanned(user)) {
    res.status(403).json({
      error: formatBanError(user),
      banned: true,
      ban: buildBanInfo(user),
    });
    return;
  }
  const mState = getMaintenanceInfo();
  if (mState.enabled && user.role === 'MEMBER') {
    res.status(503).json({
      error: mState.message || 'Sistem sedang dalam pemeliharaan. Coba lagi nanti.',
      maintenance: true,
      maintenanceInfo: mState,
    });
    return;
  }
  // Strict CSRF guard for cookie-authenticated mutations
  const usedBearer = (req.headers.authorization || '').startsWith('Bearer ');
  if (!usedBearer && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const xReq = req.headers['x-requested-with'];
    const originHeader = req.headers.origin;
    const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    let exactSameOrigin = false;
    if (originHeader && expectedHost) {
      try {
        exactSameOrigin = new URL(originHeader).host.toLowerCase() === expectedHost;
      } catch {
        exactSameOrigin = false;
      }
    }
    if (!xReq && !exactSameOrigin) {
      res.status(403).json({ error: 'Permintaan tidak sah.' });
      return;
    }
  }
  // Sliding session renewal so active Owner/Users never get kicked out unexpectedly
  if (!usedBearer && payload.exp - Date.now() < SESSION_RENEW_THRESHOLD_MS) {
    issueSession(res, user, req);
  }
  req.user = user;
  req.sessionToken = token;
  req.sessionJti = payload.jti;
  next();
}

// Gemini client helper supporting primary + optional failover key
function getGeminiKeys(): string[] {
  return [process.env.GEMINI_API_KEY, process.env.GEMINI_API_KEY_2]
    .map((k) => (k || '').trim())
    .filter(Boolean);
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Hardened baseline security headers (keep iframe embedding allowed for AI Studio preview)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self), payment=(), usb=()');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('X-Download-Options', 'noopen');
  if (isHttpsRequest(req)) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  }
  if (isProd) {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self' https://accounts.google.com https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' blob: data: https://lh3.googleusercontent.com https://*.googleusercontent.com; media-src 'self' blob: data:; connect-src 'self' https://accounts.google.com https://oauth2.googleapis.com https://challenges.cloudflare.com; frame-src 'self' https://accounts.google.com https://challenges.cloudflare.com https://www.openstreetmap.org; frame-ancestors 'self' https://aistudio.google.com https://*.google.com; base-uri 'self'; form-action 'self'; object-src 'none'"
    );
  }
  if (req.path.startsWith('/api/') || req.path === '/sw.js') {
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Vary', 'Origin');
  }
  if (req.path.startsWith('/assets/aistudio/')) {
    res.status(404).end();
    return;
  }
  next();
});

const CALL_ID_PATTERN = /^[A-Za-z0-9_-]{4,64}$/;
const CALL_SIGNAL_TTL_MS = 90_000;
const callQueues = new Map<string, StoredRelayMessage[]>();
const callOfferRateMap = new Map<string, number[]>();

const CALL_SIG_ORDER: Record<string, number> = { offer: 0, ringing: 1, answer: 2, ice: 3, reject: 4, hangup: 5 };

function pushCallSignal(recipientId: string, msg: StoredRelayMessage) {
  const cutoff = Date.now() - CALL_SIGNAL_TTL_MS;
  const existing = (callQueues.get(recipientId) || []).filter((e) => e.at >= cutoff);
  existing.push(msg);
  callQueues.set(recipientId, existing.length > 120 ? existing.slice(-120) : existing);
}

function drainCallSignals(recipientId: string): StoredRelayMessage[] {
  const list = callQueues.get(recipientId);
  if (!list || list.length === 0) return [];
  callQueues.delete(recipientId);
  const cutoff = Date.now() - CALL_SIGNAL_TTL_MS;
  return list
    .filter((e) => e.at >= cutoff)
    .sort((a, b) => {
      const oa = CALL_SIG_ORDER[a.callSignal?.signalType || ''] ?? 9;
      const ob = CALL_SIG_ORDER[b.callSignal?.signalType || ''] ?? 9;
      if (oa !== ob) return oa - ob;
      return (a.at || 0) - (b.at || 0);
    });
}

function allowCallOffer(senderId: string, targetId: string): boolean {
  const key = `${senderId}::${targetId}`;
  const now = Date.now();
  const cutoff = now - 60_000;
  const recent = (callOfferRateMap.get(key) || []).filter((t) => t > cutoff);
  if (recent.length >= 12) return false;
  recent.push(now);
  callOfferRateMap.set(key, recent);
  if (callOfferRateMap.size > 2000) {
    for (const [k, v] of callOfferRateMap.entries()) {
      if (v.every((t) => t <= cutoff)) callOfferRateMap.delete(k);
    }
  }
  return true;
}

function getMaintenanceInfo() {
  const m = store.maintenance;
  const enabled = Boolean(m?.enabled);
  const message =
    typeof m?.message === 'string' && m.message.trim()
      ? m.message.trim()
      : 'System sedang maintenance. Tunggu info di saluran WhatsApp resmi.';
  return {
    enabled,
    message,
    updatedAt: typeof m?.updatedAt === 'number' ? m.updatedAt : null,
    whatsappChannelUrl: WHATSAPP_CHANNEL_URL,
  };
}

function buildIceServersFromEnv(): Array<{ urls: string | string[]; username?: string; credential?: string }> {
  const rawUrls = (process.env.TURN_URLS || process.env.VITE_TURN_URLS || '').trim();
  if (!rawUrls) return [];
  const urls = rawUrls
    .split(',')
    .map((u) => u.trim())
    .filter((u) => /^(stun|stuns|turn|turns):/i.test(u));
  if (urls.length === 0) return [];
  const username = (process.env.TURN_USERNAME || '').trim();
  const credential = (process.env.TURN_CREDENTIAL || '').trim();
  return [
    {
      urls,
      ...(username ? { username } : {}),
      ...(credential ? { credential } : {}),
    },
  ];
}

// Lightweight in-memory sliding-window rate limiter
function createRateLimiter(maxRequests: number, windowMs: number) {
  const buckets = new Map<string, number[]>();
  return (req: Request, res: Response, next: NextFunction) => {
    const ip =
      String(req.headers['x-forwarded-for'] || req.ip || 'unknown')
        .split(',')[0]
        .trim();
    const key = `${ip}::${req.baseUrl || req.path}`;
    const now = Date.now();
    const cutoff = now - windowMs;
    const recent = (buckets.get(key) || []).filter((t) => t > cutoff);
    if (recent.length >= maxRequests) {
      res.status(429).json({ error: 'Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.' });
      return;
    }
    recent.push(now);
    buckets.set(key, recent);
    if (buckets.size > 4000) {
      for (const [k, list] of buckets.entries()) {
        if (list.every((t) => t <= cutoff)) buckets.delete(k);
      }
    }
    next();
  };
}

app.use('/api/auth/login', createRateLimiter(15, 60_000));
app.use('/api/auth/team-login', createRateLimiter(10, 60_000));
app.use('/api/auth/register', createRateLimiter(10, 60_000));
app.use('/api/auth', createRateLimiter(45, 60_000));
app.use('/api/captcha', createRateLimiter(25, 60_000));
app.use('/api/users', createRateLimiter(35, 60_000));
app.use('/api/messages', createRateLimiter(180, 60_000));
app.use('/api/groups', createRateLimiter(120, 60_000));
app.use('/api/team', createRateLimiter(30, 60_000));
app.use('/api/media', createRateLimiter(300, 60_000));
app.use('/api/calls', createRateLimiter(300, 60_000));
app.use('/api/ai', createRateLimiter(30, 60_000));

const defaultJsonParser = express.json({ limit: '8mb' });
app.use((req, res, next) => {
  if (
    req.path === '/api/media/upload' ||
    (req.path.startsWith('/api/media/') && req.path.includes('/chunk/'))
  ) {
    next();
    return;
  }
  defaultJsonParser(req, res, next);
});

// Public client config (no private secrets)
app.get('/api/config', (_req, res) => {
  const iceServers = buildIceServersFromEnv();
  res.json({
    googleClientId: (process.env.VITE_GOOGLE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || '').trim(),
    turnstileSiteKey: (process.env.VITE_TURNSTILE_SITE_KEY || '').trim(),
    whatsappChannelUrl: WHATSAPP_CHANNEL_URL,
    aiModels: AI_MODELS,
    portalConfigured: isPortalConfigured(),
    maintenance: getMaintenanceInfo(),
    ...(iceServers.length > 0 ? { iceServers } : {}),
    teamClaimAvailable: {
      owner: false,
      kanan: false,
      kiri: false,
    },
  });
});

// Public live Maintenance status check (always fresh, never cached)
app.get('/api/maintenance/status', (_req, res) => {
  res.json(getMaintenanceInfo());
});

// Owner-only Maintenance mode toggle
app.post('/api/owner/maintenance', requireAuth, (req: AuthedRequest, res) => {
  if (req.user!.role !== 'OWNER') {
    res.status(403).json({ error: 'Fitur Maintenance hanya untuk Owner.' });
    return;
  }
  const body = (req.body || {}) as Record<string, unknown>;
  const enabled = Boolean(body.enabled);
  const rawMsg = typeof body.message === 'string' ? cleanText(body.message, 220) : '';
  const prevMsg = store.maintenance?.message || '';
  store.maintenance = {
    enabled,
    message: rawMsg || (enabled ? prevMsg : ''),
    updatedAt: Date.now(),
    updatedBy: req.user!.id,
  };
  persistStore();
  res.json({ ok: true, maintenance: getMaintenanceInfo() });
});

// Anti-bot CAPTCHA challenge generator
app.get('/api/captcha/challenge', (_req, res) => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += alphabet[crypto.randomInt(0, alphabet.length)];
  }
  const nonce = crypto.randomBytes(10).toString('hex');
  const exp = Date.now() + 5 * 60 * 1000;
  const hash = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`${nonce}:${code}`)
    .digest('hex');
  const token = signToken({ nonce, hash, exp });
  res.json({ id: nonce, svg: generateCaptchaSvg(code), token, expiresAt: exp });
});

// Register regular member account
app.post('/api/auth/register', async (req, res) => {
  const mState = getMaintenanceInfo();
  if (mState.enabled) {
    res.status(503).json({
      error: mState.message,
      maintenance: true,
      maintenanceInfo: mState,
    });
    return;
  }
  const body = (req.body || {}) as Record<string, unknown>;
  const captchaCheck = await verifyCaptchaPayload(req, body);
  if (!captchaCheck.ok) {
    res.status(400).json({ error: captchaCheck.error });
    return;
  }

  const username = cleanText(body.username, 24);
  const password = typeof body.password === 'string' ? body.password : '';
  const confirmPassword = typeof body.confirmPassword === 'string' ? body.confirmPassword : '';

  if (!username || username.length < 2) {
    res.status(400).json({ error: 'Nama pengguna minimal 2 karakter.' });
    return;
  }
  if (!password || password.length < 6) {
    res.status(400).json({ error: 'Kata sandi minimal 6 karakter.' });
    return;
  }
  if (confirmPassword && password !== confirmPassword) {
    res.status(400).json({ error: 'Konfirmasi kata sandi tidak cocok.' });
    return;
  }

  const lower = username.toLowerCase();
  if (lower === 'test' || lower === 'xzure_ai' || store.usernameToId[lower]) {
    res.status(409).json({ error: 'Username sudah digunakan, silakan pilih nama lain.' });
    return;
  }

  const id = allocateMemberId();
  const { hash, salt } = hashPassword(password);
  const user: StoredUser = {
    id,
    username,
    usernameLower: lower,
    displayName: username,
    role: 'MEMBER',
    provider: 'local',
    passwordHash: hash,
    passwordSalt: salt,
    createdAt: Date.now(),
    lastLoginAt: Date.now(),
  };
  store.usersById[id] = user;
  store.usernameToId[lower] = id;
  ensureOfficialGroup(id);
  persistStore();

  const token = issueSession(res, user, req);
  res.status(201).json({ token, user: serializeUser(user) });
});

// Login regular member account
app.post('/api/auth/login', async (req, res) => {
  const body = (req.body || {}) as Record<string, unknown>;
  const captchaCheck = await verifyCaptchaPayload(req, body);
  if (!captchaCheck.ok) {
    res.status(400).json({ error: captchaCheck.error });
    return;
  }

  const username = cleanText(body.username, 24);
  const password = typeof body.password === 'string' ? body.password : '';
  if (!username || !password) {
    res.status(400).json({ error: 'Isi nama pengguna dan kata sandi.' });
    return;
  }

  const lower = username.toLowerCase();
  const failKey = getAuthFailureKey(req, 'login', lower);
  if (isAuthLockedOut(failKey)) {
    res.status(429).json({ error: 'Terlalu banyak percobaan gagal. Coba lagi dalam 5 menit.' });
    return;
  }

  const uid = store.usernameToId[lower];
  const user = uid ? store.usersById[uid] : undefined;

  // Never reveal whether a username belongs to the Team portal (uniform timing guard)
  if (!user || user.role !== 'MEMBER' || !user.passwordHash || !user.passwordSalt) {
    verifyPassword(password, DUMMY_PW_HASH, DUMMY_PW_SALT);
    recordAuthFailure(failKey);
    res.status(401).json({ error: 'Nama pengguna atau kata sandi salah.' });
    return;
  }
  if (!verifyPassword(password, user.passwordHash, user.passwordSalt)) {
    recordAuthFailure(failKey);
    res.status(401).json({ error: 'Nama pengguna atau kata sandi salah.' });
    return;
  }
  clearAuthFailures(failKey);

  if (isUserBanned(user)) {
    res.status(403).json({
      error: formatBanError(user),
      banned: true,
      ban: buildBanInfo(user),
    });
    return;
  }

  const mState = getMaintenanceInfo();
  if (mState.enabled) {
    res.status(503).json({
      error: mState.message,
      maintenance: true,
      maintenanceInfo: mState,
    });
    return;
  }

  user.lastLoginAt = Date.now();
  persistStore();

  const token = issueSession(res, user, req);
  res.json({ token, user: serializeUser(user) });
});

// One-time Portal Access Password bootstrap (only active when neither env nor stored hash exists)
app.post('/api/auth/portal-setup', createRateLimiter(10, 60_000), (req, res) => {
  if (isPortalConfigured()) {
    res.status(409).json({ error: 'Kata sandi Portal Tim sudah dikunci dan tidak dapat ditimpa.' });
    return;
  }
  const passcode = typeof (req.body || {}).passcode === 'string' ? (req.body || {}).passcode.trim() : '';
  if (passcode.length < 6) {
    res.status(400).json({ error: 'Kata sandi Portal minimal 6 karakter.' });
    return;
  }
  const { hash, salt } = hashPassword(passcode);
  store.portalPassHash = hash;
  store.portalPassSalt = salt;
  persistStore();
  const portalToken = signToken({ purpose: 'team_portal', exp: Date.now() + 10 * 60 * 1000 });
  res.status(201).json({ ok: true, portalToken });
});

// Step 1: Portal Access Password Gate (env PORTAL_PASSCODE always overrides saved hash)
app.post('/api/auth/portal-verify', createRateLimiter(10, 60_000), (req, res) => {
  const failKey = getAuthFailureKey(req, 'portal');
  if (isAuthLockedOut(failKey)) {
    res.status(429).json({ error: 'Terlalu banyak percobaan salah. Coba lagi dalam 5 menit.' });
    return;
  }
  const portalPass = getPortalPasscode();
  const storedHash = store.portalPassHash;
  const storedSalt = store.portalPassSalt;
  if (!portalPass && (!storedHash || !storedSalt)) {
    res.status(503).json({
      error: 'Akses Portal Tim belum diaktifkan oleh administrator.',
    });
    return;
  }
  const passcode = typeof (req.body || {}).passcode === 'string' ? (req.body || {}).passcode : '';
  const valid = portalPass
    ? Boolean(passcode && timingSafeEqualDigest(passcode, portalPass))
    : Boolean(passcode && storedHash && storedSalt && verifyPassword(passcode, storedHash, storedSalt));
  if (!valid) {
    recordAuthFailure(failKey);
    res.status(401).json({ error: 'Kata sandi akses Portal Tim salah.' });
    return;
  }
  clearAuthFailures(failKey);
  const portalToken = signToken({ purpose: 'team_portal', exp: Date.now() + 10 * 60 * 1000 });
  res.json({ ok: true, portalToken });
});

// Step 2: Dedicated Team Portal login — strictly generic errors (no username or secret leaks)
app.post('/api/auth/team-login', async (req, res) => {
  const body = (req.body || {}) as Record<string, unknown>;
  const failKey = getAuthFailureKey(req, 'team');
  if (isAuthLockedOut(failKey)) {
    res.status(429).json({ error: 'Terlalu banyak percobaan salah. Coba lagi dalam 5 menit.' });
    return;
  }
  if (!isPortalConfigured()) {
    res.status(503).json({
      error: 'Akses Portal Tim belum diaktifkan oleh administrator.',
      needsPortal: true,
    });
    return;
  }
  const portalToken = typeof body.portalToken === 'string' ? body.portalToken.trim() : '';
  const parsedPortal = verifyToken<{ purpose: string; exp: number }>(portalToken);
  if (!parsedPortal || parsedPortal.purpose !== 'team_portal' || parsedPortal.exp < Date.now()) {
    res.status(403).json({
      error: 'Sesi akses Portal Tim tidak valid atau berakhir. Masukkan sandi Portal kembali.',
      needsPortal: true,
    });
    return;
  }

  const captchaCheck = await verifyCaptchaPayload(req, body);
  if (!captchaCheck.ok) {
    res.status(400).json({ error: captchaCheck.error });
    return;
  }

  const username = cleanText(body.username, 24).toUpperCase();
  const password = typeof body.password === 'string' ? body.password : '';

  if (!username || !password) {
    res.status(400).json({ error: 'Isi username dan kata sandi Tim.' });
    return;
  }

  const entry = Object.entries(TEAM_LOGIN_NAMES).find(([, name]) => name === username);
  if (!entry) {
    verifyPassword(password, DUMMY_PW_HASH, DUMMY_PW_SALT);
    recordAuthFailure(failKey);
    res.status(401).json({ error: 'Username atau kata sandi Tim salah.' });
    return;
  }

  const [teamId] = entry;
  const user = store.usersById[teamId];
  const envPass = getTeamEnvPasscode(teamId);

  if (envPass) {
    if (!timingSafeEqualDigest(password, envPass)) {
      recordAuthFailure(failKey);
      res.status(401).json({ error: 'Username atau kata sandi Tim salah.' });
      return;
    }
  } else if (user.passwordHash && user.passwordSalt) {
    if (!verifyPassword(password, user.passwordHash, user.passwordSalt)) {
      recordAuthFailure(failKey);
      res.status(401).json({ error: 'Username atau kata sandi Tim salah.' });
      return;
    }
  } else {
    recordAuthFailure(failKey);
    res.status(401).json({ error: 'Username atau kata sandi Tim salah.' });
    return;
  }
  clearAuthFailures(failKey);

  if (isUserBanned(user)) {
    res.status(403).json({
      error: formatBanError(user),
      banned: true,
      ban: buildBanInfo(user),
    });
    return;
  }

  user.lastLoginAt = Date.now();
  persistStore();
  const token = issueSession(res, user, req);
  res.json({ token, user: serializeUser(user) });
});

// Google Identity Services sign-in verification
app.post('/api/auth/google', async (req, res) => {
  const body = (req.body || {}) as Record<string, unknown>;
  const idToken = typeof body.credential === 'string' ? body.credential.trim() : '';
  if (!idToken) {
    res.status(400).json({ error: 'Token Login Google tidak ditemukan.' });
    return;
  }

  const configuredClientId = (process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || '').trim();
  if (!configuredClientId) {
    res.status(503).json({
      error: 'Login Google belum tersedia di server. Gunakan Masuk / Daftar dengan akun XZChat.',
    });
    return;
  }

  try {
    const verifyRes = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`
    );
    const info = (await verifyRes.json()) as {
      sub?: string;
      email?: string;
      email_verified?: string | boolean;
      name?: string;
      picture?: string;
      aud?: string;
    };
    const verified = info.email_verified === true || info.email_verified === 'true';
    if (!verifyRes.ok || !info.sub || !info.email || !verified || info.aud !== configuredClientId) {
      res.status(401).json({ error: 'Token Login Google tidak valid atau belum terverifikasi.' });
      return;
    }

    const email = info.email.toLowerCase().trim();
    const roleMatch = roleForGoogleEmail(email);
    let user: StoredUser | undefined;

    if (roleMatch.fixedId) {
      user = store.usersById[roleMatch.fixedId];
      user.email = email;
      user.picture = info.picture;
      user.role = roleMatch.role;
      user.lastLoginAt = Date.now();
    } else {
      const existingId = store.emailToId[email];
      if (existingId && store.usersById[existingId]) {
        user = store.usersById[existingId];
        user.picture = info.picture || user.picture;
        user.lastLoginAt = Date.now();
      } else {
        const id = allocateMemberId();
        const displayName = cleanText(info.name || email.split('@')[0], 24) || 'Pengguna';
        user = {
          id,
          username: `${displayName}_${id}`,
          usernameLower: `${displayName.toLowerCase()}_${id}`,
          displayName,
          email,
          picture: info.picture,
          role: 'MEMBER',
          provider: 'google',
          createdAt: Date.now(),
          lastLoginAt: Date.now(),
        };
        store.usersById[id] = user;
        store.emailToId[email] = id;
        ensureOfficialGroup(id);
      }
    }
    const mState = getMaintenanceInfo();
    if (mState.enabled && user.role === 'MEMBER') {
      res.status(503).json({
        error: mState.message,
        maintenance: true,
        maintenanceInfo: mState,
      });
      return;
    }
    ensureOfficialGroup(user.id);
    persistStore();
    const token = issueSession(res, user, req);
    res.json({ token, user: serializeUser(user) });
  } catch {
    res.status(502).json({ error: 'Gagal memverifikasi sesi Login Google.' });
  }
});

app.get('/api/auth/session', (req: Request, res: Response) => {
  const mState = getMaintenanceInfo();
  const token = extractToken(req);
  if (!token) {
    res.json({
      authenticated: false,
      ...(mState.enabled ? { maintenance: true, maintenanceInfo: mState } : {}),
      user: null,
    });
    return;
  }
  const payload = verifyToken<{ uid: string; jti: string; exp: number }>(token);
  if (!payload || payload.exp < Date.now() || store.revokedTokens[payload.jti]) {
    clearSessionCookie(res, req);
    res.json({
      authenticated: false,
      ...(mState.enabled ? { maintenance: true, maintenanceInfo: mState } : {}),
      user: null,
    });
    return;
  }
  const user = store.usersById[payload.uid];
  if (!user) {
    clearSessionCookie(res, req);
    res.json({
      authenticated: false,
      ...(mState.enabled ? { maintenance: true, maintenanceInfo: mState } : {}),
      user: null,
    });
    return;
  }
  if (isUserBanned(user)) {
    res.json({
      authenticated: false,
      banned: true,
      ban: buildBanInfo(user),
      user: null,
    });
    return;
  }
  if (mState.enabled && user.role === 'MEMBER') {
    res.json({
      authenticated: false,
      maintenance: true,
      maintenanceInfo: mState,
      user: null,
    });
    return;
  }
  if (payload.exp - Date.now() < SESSION_RENEW_THRESHOLD_MS) {
    issueSession(res, user, req);
  }
  res.json({ authenticated: true, user: serializeUser(user) });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: serializeUser(req.user!) });
});

app.patch('/api/auth/profile', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const body = (req.body || {}) as Record<string, unknown>;
  let dirty = false;

  if (user.role === 'MEMBER' && typeof body.name === 'string') {
    const newName = cleanText(body.name, 24);
    if (newName) {
      user.displayName = newName;
      dirty = true;
    }
  }

  if (body.avatarFrame !== undefined) {
    const requestedFrame = typeof body.avatarFrame === 'string' ? body.avatarFrame.trim() : '';
    if (!VALID_AVATAR_FRAME_IDS.has(requestedFrame)) {
      res.status(400).json({ error: 'Bingkai avatar tidak valid.' });
      return;
    }
    if (!canUseAvatarFrame(user.role, requestedFrame)) {
      res.status(403).json({ error: 'Bingkai avatar ini khusus Owner atau Tim resmi.' });
      return;
    }
    user.avatarFrame = requestedFrame as AvatarFrameId;
    dirty = true;
  }

  if (dirty) persistStore();
  res.json({ user: serializeUser(user) });
});

app.post('/api/auth/logout', (req: AuthedRequest, res) => {
  const token = extractToken(req);
  if (token) {
    const parsed = verifyToken<{ jti: string; exp: number }>(token);
    if (parsed?.jti) {
      pruneRevokedTokens();
      store.revokedTokens[parsed.jti] = parsed.exp || Date.now() + 86400000;
      persistStore();
    }
  }
  clearSessionCookie(res, req);
  res.json({ ok: true });
});

// ID-ONLY contact search (never returns self, email, or user list)
app.get('/api/users/search', requireAuth, (req: AuthedRequest, res) => {
  const rawId = typeof req.query.id === 'string' ? req.query.id : '';
  const check = validateContactSearchId(rawId, req.user!.id);
  if (!check.ok) {
    res.status(400).json({ error: check.error });
    return;
  }

  const target = store.usersById[check.targetId];
  if (!target || (req.user!.role === 'MEMBER' && isHiddenTeamId(target.id))) {
    res.status(404).json({ error: `ID ${check.targetId} belum terdaftar di XZChat.` });
    return;
  }

  const isTeam = Boolean(TEAM_META[target.id]);
  res.json({
    id: target.id,
    isTeam,
    role: target.role,
    roleLabel: ROLE_LABELS[target.role],
    avatarFrame: resolveEffectiveAvatarFrame(target.role, target.avatarFrame),
    // Privacy rule: non-team accounts show ONLY numeric ID on search
    displayLabel: isTeam ? target.displayName : `ID ${target.id}`,
  });
});

// Contacts CRUD (server-persisted per account)
app.get('/api/contacts', requireAuth, (req: AuthedRequest, res) => {
  if (ensureTeamMutualContacts(req.user!.id)) {
    persistStore();
  }
  const map = store.contactsByUser[req.user!.id] || {};
  const list = Object.values(map).map((c) => {
    const meta = TEAM_META[c.contactId];
    const u = store.usersById[c.contactId];
    return {
      ...c,
      isTeam: Boolean(meta),
      role: meta ? meta.role : 'MEMBER',
      roleLabel: meta ? meta.roleLabel : 'Member',
      avatarFrame: u ? resolveEffectiveAvatarFrame(u.role, u.avatarFrame) : 'none',
    };
  });
  res.json({ contacts: list });
});

app.post('/api/contacts', requireAuth, (req: AuthedRequest, res) => {
  const body = (req.body || {}) as Record<string, unknown>;
  const rawId = typeof body.contactId === 'string' ? body.contactId : '';
  const check = validateContactSearchId(rawId, req.user!.id);
  if (!check.ok) {
    res.status(400).json({ error: check.error });
    return;
  }
  const target = store.usersById[check.targetId];
  if (!target) {
    res.status(404).json({ error: `ID ${check.targetId} tidak ditemukan.` });
    return;
  }

  const alias = cleanText(body.alias, 24);
  const fav = Boolean(body.fav);
  const myId = req.user!.id;
  if (!store.contactsByUser[myId]) store.contactsByUser[myId] = {};

  const prev = store.contactsByUser[myId][check.targetId];
  const record: SavedContact = {
    contactId: check.targetId,
    alias: alias || prev?.alias || '',
    fav: body.fav !== undefined ? fav : prev?.fav || false,
    savedAt: prev?.savedAt || Date.now(),
  };
  store.contactsByUser[myId][check.targetId] = record;
  persistStore();

  const meta = TEAM_META[check.targetId];
  res.json({
    contact: {
      ...record,
      isTeam: Boolean(meta),
      role: meta ? meta.role : 'MEMBER',
      roleLabel: meta ? meta.roleLabel : 'Member',
      avatarFrame: resolveEffectiveAvatarFrame(target.role, target.avatarFrame),
    },
  });
});

app.delete('/api/contacts/:contactId', requireAuth, (req: AuthedRequest, res) => {
  const contactId = String(req.params.contactId || '').trim();
  const myId = req.user!.id;
  if (store.contactsByUser[myId]?.[contactId]) {
    delete store.contactsByUser[myId][contactId];
    persistStore();
  }
  res.json({ ok: true, deletedId: contactId });
});

// Relay messaging between user IDs (supports new, edit, delete 2-way, vote)
app.post('/api/messages/send', requireAuth, (req: AuthedRequest, res) => {
  const body = (req.body || {}) as Record<string, unknown>;
  const targetId = typeof body.targetId === 'string' ? body.targetId.trim() : '';
  const check = validateContactSearchId(targetId, req.user!.id);
  if (!check.ok) {
    res.status(400).json({ error: check.error });
    return;
  }
  if (!store.usersById[check.targetId]) {
    res.status(404).json({ error: `ID ${check.targetId} belum terdaftar.` });
    return;
  }
  if (isBlockedBy(check.targetId, req.user!.id)) {
    res.status(403).json({ error: 'Tidak dapat mengirim pesan karena Anda diblokir oleh pengguna ini.' });
    return;
  }

  const p2pType = (body.p2pType as StoredRelayMessage['p2pType']) || 'new';
  if (!['new', 'edit', 'delete', 'vote'].includes(p2pType)) {
    res.status(400).json({ error: 'Jenis operasi pesan tidak valid.' });
    return;
  }

  const msgId = cleanText(body.msgId, 48);
  const text = cleanText(body.text, 4000);
  const enc = sanitizeRelayEnvelope(body.enc);
  const kind = sanitizeMessageKind(body.kind);

  if (!msgId) {
    res.status(400).json({ error: 'ID pesan tidak valid.' });
    return;
  }
  if (p2pType === 'new' && !body.kind) {
    res.status(400).json({ error: 'Isi pesan tidak lengkap.' });
    return;
  }
  if ((p2pType === 'edit' || (p2pType === 'new' && kind === 'text')) && !text && !enc) {
    res.status(400).json({ error: 'Pesan tidak boleh kosong.' });
    return;
  }

  const rawMediaId = typeof body.mediaId === 'string' ? body.mediaId.trim() : '';
  const validMediaId = MEDIA_ID_PATTERN.test(rawMediaId) ? rawMediaId : undefined;
  const mediaMeta = validMediaId ? store.mediaMeta[validMediaId] : undefined;
  if (validMediaId && mediaMeta && mediaMeta.ownerId !== req.user!.id) {
    res.status(403).json({ error: 'Anda tidak memiliki izin menggunakan media ini.' });
    return;
  }

  const relayMsg: StoredRelayMessage = {
    fromId: req.user!.id,
    msgId,
    p2pType,
    kind,
    text: enc ? undefined : text || undefined,
    enc,
    lat: typeof body.lat === 'number' && Math.abs(body.lat) <= 90 ? body.lat : undefined,
    lon: typeof body.lon === 'number' && Math.abs(body.lon) <= 180 ? body.lon : undefined,
    cid: typeof body.cid === 'string' ? cleanText(body.cid, 6) : undefined,
    mediaId: mediaMeta ? mediaMeta.mediaId : validMediaId,
    mediaName: mediaMeta ? mediaMeta.name : typeof body.mediaName === 'string' ? cleanText(body.mediaName, 120) : undefined,
    mediaMime: mediaMeta ? mediaMeta.mime : typeof body.mediaMime === 'string' ? sanitizeMediaMime(body.mediaMime) : undefined,
    mediaSize: mediaMeta ? mediaMeta.size : typeof body.mediaSize === 'number' && body.mediaSize >= 0 ? Math.min(body.mediaSize, MAX_SERVER_MEDIA_RELAY_BYTES) : undefined,
    stickerMeta: sanitizeStickerMeta(body.stickerMeta),
    poll:
      body.poll && typeof body.poll === 'object'
        ? {
            opts: Array.isArray((body.poll as Record<string, unknown>).opts)
              ? ((body.poll as Record<string, unknown>).opts as unknown[])
                  .slice(0, 6)
                  .map((o) => cleanText(o, 80))
                  .filter(Boolean)
              : [],
            multi: Boolean((body.poll as Record<string, unknown>).multi),
            sel: Array.isArray((body.poll as Record<string, unknown>).sel)
              ? ((body.poll as Record<string, unknown>).sel as unknown[])
                  .filter((i): i is number => typeof i === 'number' && Number.isInteger(i) && i >= 0 && i < 6)
              : undefined,
          }
        : undefined,
    at: Date.now(),
  };

  const targetUser = store.usersById[check.targetId];
  const recipientBanned = isUserBanned(targetUser);
  if (!store.inboxes[check.targetId]) store.inboxes[check.targetId] = [];
  if (!recipientBanned) {
    store.inboxes[check.targetId].push(relayMsg);
    if (store.inboxes[check.targetId].length > 200) {
      store.inboxes[check.targetId] = store.inboxes[check.targetId].slice(-200);
    }
    persistStore();
  }
  res.json({
    ok: true,
    msgId,
    ...(recipientBanned ? { recipientBanned: true, deliveryStatus: 'single' } : {}),
  });
});

// ================= X PANEL (TEAM-ONLY MEMBER ACCOUNT MANAGEMENT) =================
app.get('/api/team/members', requireAuth, (req: AuthedRequest, res) => {
  if (req.user!.role === 'MEMBER') {
    res.status(403).json({ error: 'Khusus Owner, Tangan Kanan, dan Tangan Kiri.' });
    return;
  }
  const members = Object.values(store.usersById)
    .filter((u) => u.id !== SYSTEM_BOT_ID)
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    .slice(0, 200)
    .map((u) => ({
      id: u.id,
      username: u.username,
      displayName: u.displayName,
      role: u.role,
      roleLabel: ROLE_LABELS[u.role] || 'Member',
      avatarFrame: resolveEffectiveAvatarFrame(u.role, u.avatarFrame),
      createdAt: u.createdAt || 0,
      lastLoginAt: u.lastLoginAt || 0,
      isBanned: isUserBanned(u),
      banUntil: isUserBanned(u) ? u.banUntil : null,
      banReason: isUserBanned(u) ? u.banReason : undefined,
      bannedBy: isUserBanned(u) ? u.bannedBy : undefined,
    }));
  res.json({ ok: true, total: Object.keys(store.usersById).length, members });
});

// ================= OWNER-ONLY BAN / UNBAN SYSTEM =================
app.get('/api/owner/bans', requireAuth, (req: AuthedRequest, res) => {
  if (req.user!.role !== 'OWNER') {
    res.status(403).json({ error: 'Fitur Ban/Unban khusus Owner.' });
    return;
  }
  const bans = Object.values(store.usersById)
    .filter((u) => isUserBanned(u))
    .map((u) => ({
      id: u.id,
      username: u.username,
      displayName: u.displayName,
      role: u.role,
      roleLabel: ROLE_LABELS[u.role] || 'Member',
      banUntil: u.banUntil,
      banReason: u.banReason || '',
      bannedBy: u.bannedBy || req.user!.id,
    }));
  res.json({ ok: true, bans });
});

app.post('/api/owner/ban', requireAuth, (req: AuthedRequest, res) => {
  if (req.user!.role !== 'OWNER') {
    res.status(403).json({ error: 'Fitur Ban khusus Owner.' });
    return;
  }
  const body = (req.body || {}) as Record<string, unknown>;
  const targetId = String(body.targetId || '').replace(/\s+/g, '');
  const target = store.usersById[targetId];
  if (!target || targetId === SYSTEM_BOT_ID) {
    res.status(404).json({ error: `ID ${targetId || '?'} tidak ditemukan.` });
    return;
  }
  if (targetId === req.user!.id || target.role === 'OWNER') {
    res.status(400).json({ error: 'Owner tidak dapat memban dirinya sendiri.' });
    return;
  }
  const unit = String(body.durationUnit || 'day');
  const rawVal = Number(body.durationValue || 1);
  const val = Number.isFinite(rawVal) && rawVal > 0 ? Math.min(Math.floor(rawVal), 3650) : 1;
  let banUntil: number;
  if (unit === 'permanent') {
    banUntil = -1;
  } else if (unit === 'month') {
    banUntil = Date.now() + val * 30 * 86_400_000;
  } else if (unit === 'week') {
    banUntil = Date.now() + val * 7 * 86_400_000;
  } else {
    banUntil = Date.now() + val * 86_400_000;
  }
  target.banUntil = banUntil;
  target.banReason = cleanText(body.reason, 160) || 'Melanggar Ketentuan Layanan XZChat.';
  target.bannedBy = req.user!.id;
  target.bannedAt = Date.now();
  persistStore();
  res.json({
    ok: true,
    banned: {
      id: target.id,
      username: target.username,
      displayName: target.displayName,
      role: target.role,
      banUntil: target.banUntil,
      banReason: target.banReason,
      bannedAt: target.bannedAt,
    },
  });
});

app.post('/api/owner/unban', requireAuth, (req: AuthedRequest, res) => {
  if (req.user!.role !== 'OWNER') {
    res.status(403).json({ error: 'Fitur Unban khusus Owner.' });
    return;
  }
  const body = (req.body || {}) as Record<string, unknown>;
  const rawTarget = body.target;
  const unbannedIds: string[] = [];

  if (typeof rawTarget === 'string' && rawTarget.trim().toUpperCase() === 'ALL') {
    for (const u of Object.values(store.usersById)) {
      if (isUserBanned(u)) {
        u.banUntil = null;
        u.banReason = undefined;
        u.bannedBy = undefined;
        u.bannedAt = null;
        unbannedIds.push(u.id);
      }
    }
  } else {
    const rawList = Array.isArray(rawTarget)
      ? rawTarget.map((v) => String(v).trim())
      : String(rawTarget || '')
          .split(/[\s,;]+/)
          .map((s) => s.trim())
          .filter(Boolean);
    if (rawList.length === 0) {
      res.status(400).json({ error: 'Masukkan ID target atau ketik ALL untuk unban semua.' });
      return;
    }
    for (const id of rawList) {
      const u = store.usersById[id];
      if (u && isUserBanned(u)) {
        u.banUntil = null;
        u.banReason = undefined;
        u.bannedBy = undefined;
        u.bannedAt = null;
        unbannedIds.push(u.id);
      }
    }
  }
  persistStore();
  res.json({ ok: true, count: unbannedIds.length, unbannedIds });
});

// ================= BLOCK / UNBLOCK CONTACT (ALL ROLES) =================
app.get('/api/contacts/blocked', requireAuth, (req: AuthedRequest, res) => {
  res.json({ ok: true, blockedIds: Array.isArray(req.user!.blockedIds) ? req.user!.blockedIds : [] });
});

app.post('/api/contacts/block', requireAuth, (req: AuthedRequest, res) => {
  const body = (req.body || {}) as Record<string, unknown>;
  const targetId = String(body.targetId || '').trim();
  if (!targetId || targetId === req.user!.id || targetId === SYSTEM_BOT_ID) {
    res.status(400).json({ error: 'Target blokir tidak valid.' });
    return;
  }
  if (!Array.isArray(req.user!.blockedIds)) req.user!.blockedIds = [];
  if (!req.user!.blockedIds.includes(targetId)) {
    req.user!.blockedIds.push(targetId);
    persistStore();
  }
  res.json({ ok: true, blockedIds: req.user!.blockedIds });
});

app.post('/api/contacts/unblock', requireAuth, (req: AuthedRequest, res) => {
  const body = (req.body || {}) as Record<string, unknown>;
  const targetId = String(body.targetId || '').trim();
  if (!Array.isArray(req.user!.blockedIds)) req.user!.blockedIds = [];
  req.user!.blockedIds = req.user!.blockedIds.filter((id) => id !== targetId);
  persistStore();
  res.json({ ok: true, blockedIds: req.user!.blockedIds });
});

// ================= 24H STORIES (PHOTO / VIDEO + FILTERS + MUSIC) =================
function pruneExpiredStories() {
  if (!Array.isArray(store.stories)) {
    store.stories = [];
    return;
  }
  const now = Date.now();
  store.stories = store.stories.filter((s) => s.expiresAt > now);
}

app.get('/api/stories', requireAuth, (req: AuthedRequest, res) => {
  pruneExpiredStories();
  const me = req.user!;
  const myBlocked = new Set(me.blockedIds || []);
  const visible = (store.stories || [])
    .filter((s) => !myBlocked.has(s.authorId) && !isBlockedBy(s.authorId, me.id))
    .sort((a, b) => b.createdAt - a.createdAt);
  res.json({ ok: true, stories: visible });
});

app.post('/api/stories', requireAuth, (req: AuthedRequest, res) => {
  pruneExpiredStories();
  const body = (req.body || {}) as Record<string, unknown>;
  const rawMediaId = typeof body.mediaId === 'string' ? body.mediaId.trim() : '';
  if (!MEDIA_ID_PATTERN.test(rawMediaId)) {
    res.status(400).json({ error: 'Media story tidak valid.' });
    return;
  }
  const meta = store.mediaMeta[rawMediaId];
  const mediaDiskPath = path.resolve(MEDIA_DIR, rawMediaId);
  if (
    !meta ||
    meta.ownerId !== req.user!.id ||
    !mediaDiskPath.startsWith(MEDIA_DIR + path.sep) ||
    !fs.existsSync(mediaDiskPath)
  ) {
    res.status(meta && meta.ownerId !== req.user!.id ? 403 : 404).json({
      error:
        meta && meta.ownerId !== req.user!.id
          ? 'Anda tidak memiliki izin menggunakan media ini.'
          : 'Media story tidak ditemukan di server. Unggah ulang lalu coba lagi.',
    });
    return;
  }
  const musicMediaIdRaw = typeof body.musicMediaId === 'string' ? body.musicMediaId.trim() : '';
  const musicMediaId = MEDIA_ID_PATTERN.test(musicMediaIdRaw) ? musicMediaIdRaw : undefined;
  if (musicMediaId) {
    const musicMeta = store.mediaMeta[musicMediaId];
    const musicDiskPath = path.resolve(MEDIA_DIR, musicMediaId);
    if (
      !musicMeta ||
      musicMeta.ownerId !== req.user!.id ||
      !musicDiskPath.startsWith(MEDIA_DIR + path.sep) ||
      !fs.existsSync(musicDiskPath)
    ) {
      res.status(musicMeta && musicMeta.ownerId !== req.user!.id ? 403 : 404).json({
        error:
          musicMeta && musicMeta.ownerId !== req.user!.id
            ? 'Anda tidak memiliki izin menggunakan audio ini.'
            : 'Berkas audio story tidak ditemukan di server.',
      });
      return;
    }
  }

  const now = Date.now();
  const story: StoredStory = {
    id: `sty_${now.toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
    authorId: req.user!.id,
    authorName: req.user!.displayName || req.user!.username,
    authorRole: req.user!.role,
    authorFrame: resolveEffectiveAvatarFrame(req.user!.role, req.user!.avatarFrame),
    mediaType: body.mediaType === 'video' ? 'video' : 'image',
    mediaId: rawMediaId,
    mime: meta?.mime || sanitizeMediaMime(typeof body.mime === 'string' ? body.mime : 'image/jpeg'),
    caption: cleanText(body.caption, 220) || undefined,
    filterId: cleanText(body.filterId, 24) || 'normal',
    musicId: cleanText(body.musicId, 32) || 'none',
    musicTitle: cleanText(body.musicTitle, 64) || undefined,
    musicMediaId,
    musicMime: musicMediaId ? store.mediaMeta[musicMediaId]?.mime || 'audio/mpeg' : undefined,
    replaceVideoAudio: Boolean(body.replaceVideoAudio),
    createdAt: now,
    expiresAt: now + 24 * 60 * 60 * 1000,
    viewedBy: [req.user!.id],
  };
  if (!Array.isArray(store.stories)) store.stories = [];
  store.stories.unshift(story);
  if (store.stories.length > 150) store.stories = store.stories.slice(0, 150);
  persistStore();
  res.status(201).json({ ok: true, story });
});

app.post('/api/stories/:storyId/view', requireAuth, (req: AuthedRequest, res) => {
  pruneExpiredStories();
  const storyId = String(req.params.storyId || '').trim();
  const story = (store.stories || []).find((s) => s.id === storyId);
  if (!story) {
    res.status(404).json({ error: 'Story tidak ditemukan atau sudah kedaluwarsa.' });
    return;
  }
  if (!story.viewedBy.includes(req.user!.id)) {
    story.viewedBy.push(req.user!.id);
    persistStore();
  }
  res.json({ ok: true });
});

app.delete('/api/stories/:storyId', requireAuth, (req: AuthedRequest, res) => {
  pruneExpiredStories();
  const storyId = String(req.params.storyId || '').trim();
  const idx = (store.stories || []).findIndex((s) => s.id === storyId);
  if (idx === -1) {
    res.status(404).json({ error: 'Story tidak ditemukan.' });
    return;
  }
  const target = store.stories![idx];
  if (target.authorId !== req.user!.id && req.user!.role !== 'OWNER') {
    res.status(403).json({ error: 'Tidak memiliki izin menghapus story ini.' });
    return;
  }
  store.stories!.splice(idx, 1);
  persistStore();
  res.json({ ok: true, deletedId: storyId });
});

app.post('/api/team/create-member', requireAuth, (req: AuthedRequest, res) => {
  if (req.user!.role === 'MEMBER') {
    res.status(403).json({ error: 'Akses X Panel khusus Owner, Tangan Kanan, dan Tangan Kiri.' });
    return;
  }
  const body = (req.body || {}) as Record<string, unknown>;
  const username = cleanText(body.username, 24);
  const displayName = cleanText(body.displayName, 32) || username;
  const password = typeof body.password === 'string' ? body.password : '';
  if (username.length < 2) {
    res.status(400).json({ error: 'Username wajib diisi (minimal 2 karakter).' });
    return;
  }
  if (password.length < 6) {
    res.status(400).json({ error: 'Kata sandi wajib diisi (minimal 6 karakter).' });
    return;
  }
  const lower = username.toLowerCase();
  if (
    lower === 'test' ||
    lower === 'xzure_ai' ||
    lower === 'bot' ||
    Object.values(TEAM_LOGIN_NAMES).some((n) => n.toLowerCase() === lower) ||
    store.usernameToId[lower]
  ) {
    res.status(409).json({ error: 'Username sudah digunakan atau dicadangkan.' });
    return;
  }
  const id = allocateMemberId();
  const { hash, salt } = hashPassword(password);
  const now = Date.now();
  const newUser: StoredUser = {
    id,
    username,
    usernameLower: lower,
    displayName,
    role: 'MEMBER',
    provider: 'local',
    passwordHash: hash,
    passwordSalt: salt,
    createdAt: now,
    lastLoginAt: 0,
  };
  store.usersById[id] = newUser;
  store.usernameToId[lower] = id;
  ensureOfficialGroup(id);
  persistStore();
  res.status(201).json({
    ok: true,
    member: {
      id: newUser.id,
      username: newUser.username,
      displayName: newUser.displayName,
      role: newUser.role,
      roleLabel: ROLE_LABELS[newUser.role],
      createdAt: newUser.createdAt,
      lastLoginAt: newUser.lastLoginAt,
    },
  });
});

// ================= AUTHENTICATED MEDIA RELAY (STREAMING UP TO 300 MB) =================
interface PendingMediaUpload {
  mediaId: string;
  ownerId: string;
  recipientId?: string;
  groupId?: string;
  declaredMime: string;
  verifiedMime: string;
  name: string;
  totalSize: number;
  chunkSize: number;
  totalChunks: number;
  received: Set<number>;
  partPath: string;
  createdAt: number;
}

const DEFAULT_MEDIA_CHUNK_BYTES = 4 * 1024 * 1024;
const MIN_MEDIA_CHUNK_BYTES = 64 * 1024;
const MAX_MEDIA_CHUNK_BYTES = 6 * 1024 * 1024;
const PENDING_UPLOAD_TTL_MS = 30 * 60 * 1000;
const MAX_ACTIVE_UPLOADS_PER_USER = 12;
const pendingUploads = new Map<string, PendingMediaUpload>();

function ensureMediaDir() {
  if (!fs.existsSync(MEDIA_DIR)) {
    fs.mkdirSync(MEDIA_DIR, { recursive: true, mode: 0o700 });
  }
}

function cleanupStalePendingUploads() {
  const cutoff = Date.now() - PENDING_UPLOAD_TTL_MS;
  for (const [id, entry] of pendingUploads.entries()) {
    if (entry.createdAt < cutoff) {
      pendingUploads.delete(id);
      try {
        if (fs.existsSync(entry.partPath)) fs.unlinkSync(entry.partPath);
      } catch {
        // ignore cleanup errors
      }
    }
  }
}

function validateMediaDestination(
  req: AuthedRequest,
  recipientId: string | undefined,
  groupId: string | undefined
): { ok: true } | { ok: false; status: number; error: string } {
  const myId = req.user!.id;
  if (groupId) {
    const grp = store.groups[groupId];
    if (!grp || !grp.members.includes(myId)) {
      return { ok: false, status: 403, error: 'Anda bukan anggota grup ini.' };
    }
    const sendCheck = canSendInGroup({ userId: myId, userRole: req.user!.role, group: grp });
    if (!sendCheck.allowed) {
      return {
        ok: false,
        status: 403,
        error:
          sendCheck.reason === 'official_only'
            ? 'Hanya Owner, Tangan Kanan, dan Tangan Kiri yang dapat mengirim media di XZ OFFICIAL.'
            : sendCheck.reason === 'muted'
              ? 'Anda sedang dibisukan sementara di grup ini.'
              : 'Mode Owner & Admin saja (.OOA ALL).',
      };
    }
    return { ok: true };
  }
  if (recipientId) {
    if (!store.usersById[recipientId]) {
      return { ok: false, status: 404, error: `ID ${recipientId} tidak ditemukan.` };
    }
    if (isBlockedBy(recipientId, myId)) {
      return { ok: false, status: 403, error: 'Tidak dapat mengirim media ke pengguna ini.' };
    }
  }
  return { ok: true };
}

// Step 1: Initialize chunked raw binary upload (supports up to 300 MB)
app.post('/api/media/init', requireAuth, (req: AuthedRequest, res) => {
  cleanupStalePendingUploads();
  const body = (req.body || {}) as Record<string, unknown>;
  const myId = req.user!.id;
  const activeCount = Array.from(pendingUploads.values()).filter((p) => p.ownerId === myId).length;
  if (activeCount >= MAX_ACTIVE_UPLOADS_PER_USER) {
    res.status(429).json({ error: 'Terlalu banyak unggahan berlangsung sekaligus. Tunggu sebentar.' });
    return;
  }

  const totalSize = Number(body.totalSize);
  if (!Number.isInteger(totalSize) || totalSize <= 0 || totalSize > MAX_SERVER_MEDIA_RELAY_BYTES) {
    res.status(413).json({
      error: 'Ukuran berkas harus antara 1 byte hingga 300 MB.',
    });
    return;
  }
  const requestedChunk = Number(body.chunkSize || DEFAULT_MEDIA_CHUNK_BYTES);
  const chunkSize =
    Number.isInteger(requestedChunk) && requestedChunk >= MIN_MEDIA_CHUNK_BYTES && requestedChunk <= MAX_MEDIA_CHUNK_BYTES
      ? requestedChunk
      : DEFAULT_MEDIA_CHUNK_BYTES;

  const recipientId = typeof body.recipientId === 'string' && body.recipientId.trim() ? body.recipientId.trim() : undefined;
  const groupId = typeof body.groupId === 'string' && body.groupId.trim() ? body.groupId.trim() : undefined;
  const destCheck = validateMediaDestination(req, recipientId, groupId);
  if (!destCheck.ok) {
    res.status(destCheck.status).json({ error: destCheck.error });
    return;
  }

  const mediaId = `md_${Date.now().toString(36)}${crypto.randomBytes(8).toString('hex')}`;
  ensureMediaDir();
  const partPath = path.resolve(MEDIA_DIR, `${mediaId}.part`);
  if (!partPath.startsWith(MEDIA_DIR + path.sep)) {
    res.status(400).json({ error: 'ID media tidak valid.' });
    return;
  }

  const totalChunks = Math.ceil(totalSize / chunkSize);
  const declaredMime = sanitizeMediaMime(body.mime);
  const name = cleanText(body.name, 120) || 'media';

  // Touch empty file with strict permissions
  const fd = fs.openSync(partPath, 'w', 0o600);
  fs.closeSync(fd);

  pendingUploads.set(mediaId, {
    mediaId,
    ownerId: myId,
    recipientId: groupId ? undefined : recipientId,
    groupId,
    declaredMime,
    verifiedMime: 'application/octet-stream',
    name,
    totalSize,
    chunkSize,
    totalChunks,
    received: new Set<number>(),
    partPath,
    createdAt: Date.now(),
  });

  res.status(201).json({ ok: true, mediaId, chunkSize, totalChunks });
});

// Step 2: Receive raw binary chunk and write directly to disk offset (low RAM)
app.put(
  '/api/media/:mediaId/chunk/:index',
  requireAuth,
  express.raw({ type: 'application/octet-stream', limit: '6mb' }),
  (req: AuthedRequest, res) => {
    const mediaId = String(req.params.mediaId || '').trim();
    const indexStr = String(req.params.index || '').trim();
    if (!MEDIA_ID_PATTERN.test(mediaId) || !/^\d+$/.test(indexStr)) {
      res.status(400).json({ error: 'Parameter bagian unggahan tidak valid.' });
      return;
    }
    const index = Number(indexStr);
    const pending = pendingUploads.get(mediaId);
    if (!pending) {
      res.status(404).json({ error: 'Sesi unggahan tidak ditemukan atau sudah kedaluwarsa.' });
      return;
    }
    if (pending.ownerId !== req.user!.id) {
      res.status(403).json({ error: 'Tidak memiliki izin mengunggah bagian berkas ini.' });
      return;
    }
    if (!Number.isInteger(index) || index < 0 || index >= pending.totalChunks) {
      res.status(400).json({ error: 'Indeks bagian unggahan di luar batas.' });
      return;
    }
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const expectedLen = Math.min(pending.chunkSize, pending.totalSize - index * pending.chunkSize);
    if (buf.length !== expectedLen || buf.length === 0) {
      res.status(400).json({ error: 'Ukuran bagian berkas tidak sesuai.' });
      return;
    }
    if (!pending.partPath.startsWith(MEDIA_DIR + path.sep)) {
      res.status(400).json({ error: 'Jalur berkas tidak valid.' });
      return;
    }
    if (index === 0) {
      pending.verifiedMime = verifySafeMediaMime(buf, pending.declaredMime);
    }
    let fd = -1;
    try {
      fd = fs.openSync(pending.partPath, 'r+');
      fs.writeSync(fd, buf, 0, buf.length, index * pending.chunkSize);
    } catch {
      res.status(500).json({ error: 'Gagal menyimpan bagian berkas ke server.' });
      return;
    } finally {
      if (fd >= 0) fs.closeSync(fd);
    }
    pending.received.add(index);
    res.json({ ok: true, index, receivedCount: pending.received.size, totalChunks: pending.totalChunks });
  }
);

// Step 3: Finalize chunked upload after verifying completeness & exact file size
app.post('/api/media/:mediaId/complete', requireAuth, (req: AuthedRequest, res) => {
  const mediaId = String(req.params.mediaId || '').trim();
  if (!MEDIA_ID_PATTERN.test(mediaId)) {
    res.status(400).json({ error: 'ID media tidak valid.' });
    return;
  }
  const pending = pendingUploads.get(mediaId);
  if (!pending) {
    res.status(404).json({ error: 'Sesi unggahan tidak ditemukan atau sudah selesai.' });
    return;
  }
  if (pending.ownerId !== req.user!.id) {
    res.status(403).json({ error: 'Tidak memiliki izin menyelesaikan unggahan ini.' });
    return;
  }
  if (pending.received.size !== pending.totalChunks) {
    res.status(400).json({ error: 'Sebagian berkas belum selesai diunggah.' });
    return;
  }
  const targetPath = path.resolve(MEDIA_DIR, mediaId);
  if (!pending.partPath.startsWith(MEDIA_DIR + path.sep) || !targetPath.startsWith(MEDIA_DIR + path.sep)) {
    res.status(400).json({ error: 'Jalur berkas tidak valid.' });
    return;
  }
  let st: fs.Stats;
  try {
    st = fs.statSync(pending.partPath);
  } catch {
    pendingUploads.delete(mediaId);
    res.status(404).json({ error: 'Berkas sementara hilang. Silakan unggah ulang.' });
    return;
  }
  if (st.size !== pending.totalSize) {
    pendingUploads.delete(mediaId);
    try {
      fs.unlinkSync(pending.partPath);
    } catch {
      // ignore
    }
    res.status(400).json({ error: 'Total ukuran berkas tidak sesuai. Silakan unggah ulang.' });
    return;
  }
  fs.renameSync(pending.partPath, targetPath);
  try {
    fs.chmodSync(targetPath, 0o600);
  } catch {
    // ignore on platforms without POSIX chmod
  }
  pendingUploads.delete(mediaId);

  store.mediaMeta[mediaId] = {
    mediaId,
    ownerId: pending.ownerId,
    recipientId: pending.recipientId,
    groupId: pending.groupId,
    mime: pending.verifiedMime,
    name: pending.name,
    size: pending.totalSize,
    createdAt: Date.now(),
  };
  persistStore();
  res.status(201).json({
    ok: true,
    mediaId,
    mime: pending.verifiedMime,
    name: pending.name,
    size: pending.totalSize,
  });
});

// Legacy single-request base64 upload (kept for backwards compatibility with older clients)
app.post('/api/media/upload', requireAuth, express.json({ limit: '36mb' }), (req: AuthedRequest, res) => {
  const body = (req.body || {}) as Record<string, unknown>;
  const mediaId = `md_${Date.now().toString(36)}${crypto.randomBytes(8).toString('hex')}`;
  const rawData = typeof body.dataBase64 === 'string' ? body.dataBase64 : '';
  const b64 = rawData.includes(',') ? rawData.split(',')[1] : rawData;
  if (!b64) {
    res.status(400).json({ error: 'Data media kosong.' });
    return;
  }
  const recipientId = typeof body.recipientId === 'string' ? body.recipientId.trim() : undefined;
  const groupId = typeof body.groupId === 'string' ? body.groupId.trim() : undefined;
  const myId = req.user!.id;

  const destCheck = validateMediaDestination(req, recipientId, groupId);
  if (!destCheck.ok) {
    res.status(destCheck.status).json({ error: destCheck.error });
    return;
  }

  let buf: Buffer;
  try {
    buf = Buffer.from(b64, 'base64');
  } catch {
    res.status(400).json({ error: 'Format base64 media tidak valid.' });
    return;
  }
  if (buf.length === 0 || buf.length > MAX_SERVER_MEDIA_RELAY_BYTES) {
    res.status(413).json({ error: 'Ukuran berkas melebihi batas maksimal 300 MB.' });
    return;
  }

  ensureMediaDir();
  const targetPath = path.resolve(MEDIA_DIR, mediaId);
  if (!targetPath.startsWith(MEDIA_DIR + path.sep)) {
    res.status(400).json({ error: 'ID media tidak valid.' });
    return;
  }
  const mime = verifySafeMediaMime(buf, sanitizeMediaMime(body.mime));
  const name = cleanText(body.name, 120) || 'media';
  fs.writeFileSync(targetPath, buf, { mode: 0o600 });
  store.mediaMeta[mediaId] = {
    mediaId,
    ownerId: myId,
    recipientId: groupId ? undefined : recipientId,
    groupId,
    mime,
    name,
    size: buf.length,
    createdAt: Date.now(),
  };
  persistStore();
  res.status(201).json({ ok: true, mediaId, mime, name, size: buf.length });
});

app.get('/api/media/:mediaId', requireAuth, (req: AuthedRequest, res) => {
  const mediaId = String(req.params.mediaId || '').trim();
  if (!MEDIA_ID_PATTERN.test(mediaId)) {
    res.status(400).json({ error: 'ID media tidak valid.' });
    return;
  }
  const meta = store.mediaMeta[mediaId];
  if (!meta) {
    res.status(404).json({ error: 'Berkas media tidak ditemukan atau telah kedaluwarsa.' });
    return;
  }
  const myId = req.user!.id;
  let allowed =
    meta.ownerId === myId ||
    meta.recipientId === myId ||
    (meta.groupId ? Boolean(store.groups[meta.groupId]?.members.includes(myId)) : false);
  if (!allowed) {
    pruneExpiredStories();
    const myBlocked = new Set(req.user!.blockedIds || []);
    const matchedStory = (store.stories || []).find(
      (s) => s.mediaId === mediaId || s.musicMediaId === mediaId
    );
    if (matchedStory && !myBlocked.has(matchedStory.authorId) && !isBlockedBy(matchedStory.authorId, myId)) {
      allowed = true;
    }
  }
  if (!allowed) {
    res.status(403).json({ error: 'Anda tidak memiliki izin mengakses berkas ini.' });
    return;
  }
  const targetPath = path.resolve(MEDIA_DIR, mediaId);
  if (!targetPath.startsWith(MEDIA_DIR + path.sep) || !fs.existsSync(targetPath)) {
    res.status(404).json({ error: 'Berkas media tidak tersedia di server.' });
    return;
  }

  const stat = fs.statSync(targetPath);
  const fileSize = stat.size;
  const isInlineSafe = SAFE_INLINE_MIME_PREFIXES.some((p) => meta.mime.startsWith(p));
  res.setHeader('Content-Type', meta.mime);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'private, max-age=86400');
  if (!isInlineSafe) {
    res.setHeader('Content-Disposition', `attachment; filename="${meta.name.replace(/["\\\r\n]/g, '_')}"`);
  }

  // HTTP Range streaming (206 Partial Content) for smooth large video/audio seeking
  const rangeHeader = req.headers.range;
  if (rangeHeader && typeof rangeHeader === 'string') {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
    if (!match) {
      res.setHeader('Content-Range', `bytes */${fileSize}`);
      res.status(416).end();
      return;
    }
    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2] ? Number(match[2]) : fileSize - 1;
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < 0 ||
      end < start ||
      start >= fileSize ||
      end >= fileSize
    ) {
      res.setHeader('Content-Range', `bytes */${fileSize}`);
      res.status(416).end();
      return;
    }
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
    res.setHeader('Content-Length', String(end - start + 1));
    fs.createReadStream(targetPath, { start, end }).pipe(res);
    return;
  }

  res.setHeader('Content-Length', String(fileSize));
  fs.createReadStream(targetPath).pipe(res);
});

// Lightweight ephemeral typing indicator signal (6s TTL, zero AI quota deduction)
app.post('/api/messages/typing', requireAuth, (req: AuthedRequest, res) => {
  const body = (req.body || {}) as Record<string, unknown>;
  const targetId = typeof body.targetId === 'string' ? body.targetId.trim() : '';
  const myId = req.user!.id;

  if (!targetId) {
    res.json({ ok: true });
    return;
  }

  if (isGroupId(targetId)) {
    const grp = store.groups[targetId];
    if (grp && grp.members.includes(myId)) {
      setTypingFlag(targetId, myId);
    }
    res.json({ ok: true });
    return;
  }

  const check = validateContactSearchId(targetId, myId);
  if (check.ok && store.usersById[check.targetId]) {
    setTypingFlag(check.targetId, myId);
  }
  res.json({ ok: true });
});

// ================= ENCRYPTED WEBRTC P2P & GROUP CALL SIGNALING =================
app.post('/api/calls/signal', requireAuth, (req: AuthedRequest, res) => {
  const body = (req.body || {}) as Record<string, unknown>;
  const callId = typeof body.callId === 'string' ? body.callId.trim() : '';
  const kind = body.kind === 'video' ? 'video' : 'voice';
  const signalType = String(body.signalType || '');
  const groupId = typeof body.groupId === 'string' && body.groupId.trim().startsWith('grp_') ? body.groupId.trim() : '';

  if (!CALL_ID_PATTERN.test(callId) || !['offer', 'answer', 'ice', 'ringing', 'reject', 'hangup'].includes(signalType)) {
    res.status(400).json({ error: 'Sinyal panggilan tidak valid.' });
    return;
  }

  const callSignal: CallSignalData = {
    callId,
    kind,
    signalType: signalType as CallSignalData['signalType'],
    ...(groupId ? { groupId } : {}),
  };
  if (signalType === 'offer' || signalType === 'answer') {
    if (typeof body.sdp !== 'string' || body.sdp.length > 24_000 || !body.sdp.trimStart().startsWith('v=0')) {
      res.status(400).json({ error: 'Payload SDP panggilan tidak valid.' });
      return;
    }
    callSignal.sdp = body.sdp;
  }
  if (signalType === 'ice' && body.candidate && typeof body.candidate === 'object') {
    const c = body.candidate as Record<string, unknown>;
    if (typeof c.candidate === 'string' && c.candidate.length <= 2048 && c.candidate.startsWith('candidate:')) {
      callSignal.candidate = {
        candidate: c.candidate,
        sdpMid: typeof c.sdpMid === 'string' ? c.sdpMid.slice(0, 32) : null,
        sdpMLineIndex: typeof c.sdpMLineIndex === 'number' && Number.isInteger(c.sdpMLineIndex) && c.sdpMLineIndex >= 0 ? c.sdpMLineIndex : null,
      };
    } else {
      res.status(400).json({ error: 'Kandidat ICE tidak valid.' });
      return;
    }
  }

  const randSuffix = crypto.randomBytes(4).toString('hex');

  if (groupId) {
    const grp = store.groups[groupId];
    if (!grp) {
      res.status(404).json({ error: 'Grup tidak ditemukan.' });
      return;
    }
    if (!grp.members.includes(req.user!.id)) {
      res.status(403).json({ error: 'Anda bukan anggota grup ini.' });
      return;
    }
    const rawTarget = typeof body.targetId === 'string' ? body.targetId.trim() : '';
    const recipients =
      rawTarget && rawTarget !== groupId && rawTarget !== req.user!.id && grp.members.includes(rawTarget)
        ? [rawTarget]
        : grp.members.filter((mid) => mid !== req.user!.id && mid !== SYSTEM_BOT_ID);

    if (signalType === 'offer' && !allowCallOffer(req.user!.id, groupId)) {
      res.status(429).json({ error: 'Terlalu sering memulai panggilan. Tunggu sebentar.' });
      return;
    }

    const now = Date.now();
    let delivered = 0;
    for (const rid of recipients) {
      const targetUser = store.usersById[rid];
      if (!targetUser || isBlockedBy(rid, req.user!.id) || isUserBanned(targetUser)) continue;
      pushCallSignal(rid, {
        fromId: req.user!.id,
        msgId: `call_${callId}_${now.toString(36)}_${randSuffix}_${rid}`,
        p2pType: 'call_signal',
        isGroup: true,
        groupId,
        groupName: grp.name,
        callSignal,
        at: now,
      });
      delivered += 1;
    }
    res.json({ ok: true, groupId, recipients: delivered });
    return;
  }

  const targetId = typeof body.targetId === 'string' ? body.targetId.trim() : '';
  const check = validateContactSearchId(targetId, req.user!.id);
  if (!check.ok) {
    res.status(400).json({ error: check.error });
    return;
  }
  const targetUser = store.usersById[check.targetId];
  if (!targetUser || check.targetId === SYSTEM_BOT_ID) {
    res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    return;
  }
  if (isBlockedBy(check.targetId, req.user!.id)) {
    res.status(403).json({ error: 'Panggilan tidak dapat terhubung karena Anda diblokir.' });
    return;
  }
  if (isUserBanned(targetUser)) {
    res.status(403).json({ error: 'Pengguna sedang tidak dapat menerima panggilan.' });
    return;
  }
  if (signalType === 'offer' && !allowCallOffer(req.user!.id, check.targetId)) {
    res.status(429).json({ error: 'Terlalu sering memanggil pengguna ini. Tunggu sebentar.' });
    return;
  }
  const now = Date.now();
  pushCallSignal(check.targetId, {
    fromId: req.user!.id,
    msgId: `call_${callId}_${now.toString(36)}_${randSuffix}`,
    p2pType: 'call_signal',
    callSignal,
    at: now,
  });
  res.json({ ok: true });
});

// ================= GROUP & ANTI-KUDETA BOT APIS (100% SERVER-AUTHORITATIVE) =================
app.get('/api/groups', requireAuth, (req: AuthedRequest, res) => {
  const myId = req.user!.id;
  ensureOfficialGroup(myId);
  const groups = Object.values(store.groups)
    .filter((g) => g.members.includes(myId))
    .sort((a, b) => (a.isOfficial ? -1 : b.isOfficial ? 1 : (b.createdAt || 0) - (a.createdAt || 0)));
  res.json({ groups });
});

app.post('/api/groups', requireAuth, (req: AuthedRequest, res) => {
  const myId = req.user!.id;
  const body = (req.body || {}) as Record<string, unknown>;
  const name = cleanText(body.name, 40) || 'Grup Baru';
  const rawMembers = Array.isArray(body.members) ? body.members : [];
  const validMembers = rawMembers
    .map((m) => (typeof m === 'string' ? m.replace(/\D/g, '') : ''))
    .filter((id) => isValidUserId(id) && Boolean(store.usersById[id]));

  const members = Array.from(new Set([myId, ...validMembers])).slice(0, 100);
  const groupId = `grp_${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;
  const grp: GroupInfo = {
    groupId,
    name,
    ownerId: myId,
    admins: [myId],
    members,
    botEnabled: true,
    antiKudeta: true,
    botAllowAll: false,
    onlyAdminChat: false,
    mutedIds: [],
    allowedIds: [],
    createdAt: Date.now(),
  };

  store.groups[groupId] = grp;
  const memberListText = members.map((id) => `ID ${id}`).join(', ');
  const welcomeMsg =
    `🛡️ [BOT GRUP AKTIF]\n` +
    `Grup "${name}" berhasil dibuat.\n` +
    `Selamat datang: ${memberListText}! Proteksi Anti-Kudeta otomatis aktif.`;

  const botMsgId = `bot_${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`;
  broadcastToGroup(
    grp,
    {
      fromId: SYSTEM_BOT_ID,
      msgId: botMsgId,
      p2pType: 'new',
      kind: 'text',
      text: welcomeMsg,
      at: Date.now(),
    },
    myId
  );
  persistStore();

  res.status(201).json({ ok: true, group: grp, welcomeText: welcomeMsg, botMsgId });
});

app.post('/api/groups/:groupId/action', requireAuth, (req: AuthedRequest, res) => {
  const groupId = String(req.params.groupId || '').trim();
  const grp = store.groups[groupId];
  if (!grp) {
    res.status(404).json({ error: 'Grup tidak ditemukan.' });
    return;
  }

  const user = req.user!;
  const myId = user.id;
  if (!grp.members.includes(myId)) {
    res.status(403).json({ error: 'Anda bukan anggota grup ini.' });
    return;
  }

  const body = (req.body || {}) as Record<string, unknown>;
  const subAction = typeof body.subAction === 'string' ? body.subAction : '';
  const targetId = typeof body.targetId === 'string' ? body.targetId.replace(/\D/g, '') : '';
  const isGroupOwner = myId === grp.ownerId || user.role === 'OWNER';
  const isGroupAdmin = isGroupOwner || grp.admins.includes(myId);

  if (subAction === 'leave') {
    if (grp.isOfficial || isOfficialGroupId(groupId)) {
      res.status(403).json({ error: 'Anda tidak dapat keluar dari grup pengumuman resmi XZ OFFICIAL.' });
      return;
    }
    if (myId === grp.ownerId && grp.members.length > 1) {
      res.status(400).json({ error: 'Owner tidak dapat keluar selama masih ada anggota lain.' });
      return;
    }
    grp.members = grp.members.filter((id) => id !== myId);
    grp.admins = grp.admins.filter((id) => id !== myId);
    const botText = grp.botEnabled ? `👋 ID ${myId} telah keluar dari grup.` : '';
    if (botText && grp.members.length > 0) {
      broadcastToGroup(grp, {
        fromId: SYSTEM_BOT_ID,
        msgId: `bot_${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`,
        p2pType: 'new',
        kind: 'text',
        text: botText,
        at: Date.now(),
      });
    }
    if (grp.members.length === 0) {
      delete store.groups[groupId];
    }
    persistStore();
    res.json({ ok: true, left: true, group: store.groups[groupId] || null });
    return;
  }

  if (!isGroupAdmin) {
    res.status(403).json({ error: 'Hanya Admin atau Owner yang dapat mengatur grup.' });
    return;
  }

  let botAnnouncement = '';
  let coupTriggered = false;

  if (subAction === 'rename') {
    const nextName = cleanText(body.name, 40);
    if (!nextName) {
      res.status(400).json({ error: 'Nama grup tidak boleh kosong.' });
      return;
    }
    grp.name = nextName;
    if (grp.botEnabled) {
      botAnnouncement = `✏️ Nama grup diubah menjadi "${nextName}" oleh ID ${myId}.`;
    }
  } else if (subAction === 'add_member') {
    if (!isValidUserId(targetId) || !store.usersById[targetId]) {
      res.status(404).json({ error: `ID ${targetId || '?'} belum terdaftar di XZChat.` });
      return;
    }
    if (!grp.members.includes(targetId)) {
      grp.members.push(targetId);
      if (grp.botEnabled) {
        botAnnouncement = `👋 Selamat datang ID ${targetId} di grup "${grp.name}"! Patuhi aturan grup ya.`;
      }
    }
  } else if (subAction === 'promote') {
    if (!grp.members.includes(targetId)) {
      res.status(404).json({ error: 'Pengguna tidak berada di dalam grup.' });
      return;
    }
    if (!grp.admins.includes(targetId)) {
      grp.admins.push(targetId);
      grp.mutedIds = (grp.mutedIds || []).filter((id) => id !== targetId);
      if (grp.botEnabled) {
        botAnnouncement = `⬆️ ID ${targetId} sekarang telah diangkat menjadi Admin grup.`;
      }
    }
  } else if (subAction === 'demote' || subAction === 'kick') {
    if (!targetId || !grp.members.includes(targetId)) {
      res.status(404).json({ error: 'Anggota tidak ditemukan.' });
      return;
    }
    const evalResult = evaluateAntiCoup({
      action: subAction,
      actorId: myId,
      actorGlobalRole: user.role,
      targetId,
      ownerId: grp.ownerId,
      admins: grp.admins,
      members: grp.members,
      botEnabled: grp.botEnabled,
      antiKudeta: grp.antiKudeta,
    });

    if (evalResult.outcome === 'forbidden') {
      res.status(403).json({ error: 'Tidak memiliki izin untuk tindakan ini pada Owner.' });
      return;
    }

    grp.admins = evalResult.nextAdmins;
    grp.members = evalResult.nextMembers;
    if (subAction === 'kick' && evalResult.outcome !== 'coup_blocked') {
      grp.mutedIds = (grp.mutedIds || []).filter((id) => id !== targetId);
      grp.allowedIds = (grp.allowedIds || []).filter((id) => id !== targetId);
    }

    if (evalResult.outcome === 'coup_blocked') {
      coupTriggered = true;
      botAnnouncement =
        `🚨 [ANTI-KUDETA TERDETEKSI!]\n` +
        `ID ${myId} mencoba ${subAction === 'demote' ? 'menurunkan jabatan' : 'mengeluarkan'} Admin ID ${targetId}!\n` +
        `Otomatis oleh Bot: Jabatan ID ${targetId} diamankan, dan ID ${myId} diturunkan menjadi MEMBER biasa!`;
    } else if (subAction === 'demote' && grp.botEnabled) {
      botAnnouncement = `⬇️ Owner menurunkan jabatan ID ${targetId} menjadi Member.`;
    } else if (subAction === 'kick' && grp.botEnabled) {
      botAnnouncement = `🚪 ID ${targetId} telah dikeluarkan dari grup.`;
    }
  } else if (subAction === 'toggle_bot') {
    if (!isGroupOwner) {
      res.status(403).json({ error: 'Hanya Owner yang dapat mematikan atau menyalakan Bot.' });
      return;
    }
    grp.botEnabled = Boolean(body.value);
    botAnnouncement = grp.botEnabled
      ? '🤖 Bot Penjaga Grup & Anti-Kudeta telah DIAKTIFKAN oleh Owner.'
      : '⏸️ Bot Penjaga Grup telah DINONAKTIFKAN oleh Owner.';
  } else if (subAction === 'toggle_bot_all') {
    if (!isGroupOwner) {
      res.status(403).json({ error: 'Hanya Owner yang dapat mengatur izin perintah Bot untuk semua anggota.' });
      return;
    }
    grp.botAllowAll = Boolean(body.value);
    botAnnouncement = grp.botAllowAll
      ? '🔓 Owner mengizinkan SEMUA anggota memakai perintah bot (.MENU, .BRAT, .DARKTP). Perintah admin tetap khusus Owner & Admin.'
      : '🔒 Owner mengunci perintah bot hanya untuk OWNER & ADMIN.';
  } else if (subAction === 'toggle_ooa') {
    grp.onlyAdminChat = Boolean(body.value);
    grp.allowedIds = [];
    if (!grp.onlyAdminChat) grp.mutedIds = [];
    botAnnouncement = grp.onlyAdminChat
      ? '🔒 Mode .OOA ALL aktif! Sekarang hanya Owner & Admin yang dapat mengirim pesan. Anggota tetap dapat melihat semua aktivitas.'
      : '🔓 Mode .UOOA ALL aktif! Sekarang semua anggota dapat mengirim pesan kembali.';
  } else if (subAction === 'unmute_member') {
    if (!targetId) {
      res.status(400).json({ error: 'ID anggota tidak valid.' });
      return;
    }
    grp.mutedIds = (grp.mutedIds || []).filter((id) => id !== targetId);
    if (grp.onlyAdminChat && !(grp.allowedIds || []).includes(targetId)) {
      grp.allowedIds = [...(grp.allowedIds || []), targetId];
    }
    botAnnouncement = `🔊 ID ${targetId} diizinkan mengirim pesan kembali oleh Bot.`;
  } else if (subAction === 'pin') {
    const msgId = cleanText(body.msgId, 48);
    const text = cleanText(body.text, 1500);
    if (!msgId || !text) {
      res.status(400).json({ error: 'Pesan untuk disematkan tidak valid.' });
      return;
    }
    grp.pinnedMsg = { id: msgId, text, byId: myId, at: Date.now() };
  } else if (subAction === 'unpin') {
    delete grp.pinnedMsg;
  } else {
    res.status(400).json({ error: 'Aksi grup tidak dikenal.' });
    return;
  }

  let botMsgId = '';
  if (botAnnouncement) {
    botMsgId = `bot_${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`;
    broadcastToGroup(
      grp,
      {
        fromId: SYSTEM_BOT_ID,
        msgId: botMsgId,
        p2pType: 'new',
        kind: 'text',
        text: botAnnouncement,
        at: Date.now(),
      },
      myId
    );
  }
  persistStore();

  res.json({
    ok: true,
    coupTriggered,
    botAnnouncement: botAnnouncement || undefined,
    botMsgId: botMsgId || undefined,
    group: grp,
  });
});

// Server-authoritative Group Bot Command Runner (.MENU, .BRAT, .DARKTP, .HO, .AD, .ADM, .RADM, .OOA, .UOOA, .RGB GB)
app.post('/api/groups/:groupId/bot-command', requireAuth, async (req: AuthedRequest, res) => {
  const groupId = String(req.params.groupId || '').trim();
  const grp = store.groups[groupId];
  if (!grp) {
    res.status(404).json({ error: 'Grup tidak ditemukan.' });
    return;
  }
  const user = req.user!;
  const myId = user.id;
  if (!grp.members.includes(myId)) {
    res.status(403).json({ error: 'Anda bukan anggota grup ini.' });
    return;
  }
  if (!grp.botEnabled) {
    res.status(403).json({ error: 'Bot grup sedang dinonaktifkan oleh Owner.' });
    return;
  }

  const body = (req.body || {}) as Record<string, unknown>;
  const rawText = cleanText(body.text, 500);
  const lang = body.lang === 'en' ? 'en' : 'id';
  const parsed = parseGroupBotCommand(rawText);
  if (!parsed) {
    res.status(400).json({ error: 'Perintah bot tidak dikenali. Ketik .MENU untuk melihat daftar.' });
    return;
  }

  const isGroupOwner = myId === grp.ownerId || user.role === 'OWNER';
  const isGroupAdmin = isGroupOwner || grp.admins.includes(myId);
  const canUsePublicCmd = isGroupAdmin || Boolean(grp.botAllowAll);

  if (parsed.cmd === 'menu' || parsed.cmd === 'brat' || parsed.cmd === 'darktp') {
    if (!canUsePublicCmd) {
      res.status(403).json({
        error:
          lang === 'en'
            ? 'Bot commands are currently restricted to Owner & Admins.'
            : 'Perintah bot saat ini hanya untuk Owner & Admin.',
      });
      return;
    }
    if (!isGroupAdmin && (parsed.cmd === 'brat' || parsed.cmd === 'darktp')) {
      const sendCheck = canSendInGroup({ userId: myId, userRole: user.role, group: grp });
      if (!sendCheck.allowed) {
        res.status(403).json({
          error:
            sendCheck.reason === 'muted'
              ? lang === 'en'
                ? 'You are temporarily muted in this group.'
                : 'Anda sedang dibisukan sementara di grup ini oleh Owner/Admin.'
              : lang === 'en'
                ? 'Owner & Admin only chat mode (.OOA ALL) is active.'
                : 'Mode Owner & Admin saja (.OOA ALL). Anda tetap dapat melihat semua aktivitas grup.',
        });
        return;
      }
    }
  } else if (!isGroupAdmin) {
    res.status(403).json({
      error:
        lang === 'en'
          ? 'Only Owner & Admins can run this bot command.'
          : 'Hanya Owner & Admin yang dapat menjalankan perintah ini.',
    });
    return;
  }

  // Intentional 2-second thinking delay on all Group Guard Bot commands (including .RGB GB)
  await sleepMs(2000);

  const now = Date.now();
  const botMsgId = `bot_${now.toString(36)}${crypto.randomBytes(3).toString('hex')}`;

  if (parsed.cmd === 'menu') {
    const replyText = buildBotMenuText(lang, Boolean(grp.botAllowAll));
    broadcastToGroup(
      grp,
      {
        fromId: SYSTEM_BOT_ID,
        msgId: botMsgId,
        p2pType: 'new',
        kind: 'text',
        text: replyText,
        at: now,
      },
      myId
    );
    persistStore();
    res.json({ ok: true, cmd: 'menu', botMsgId, replyText, group: grp });
    return;
  }

  if (parsed.cmd === 'brat') {
    const stkMsgId = `brat_${now.toString(36)}${crypto.randomBytes(3).toString('hex')}`;
    broadcastToGroup(
      grp,
      {
        fromId: SYSTEM_BOT_ID,
        msgId: stkMsgId,
        p2pType: 'new',
        kind: 'sticker',
        text: parsed.text,
        bratText: parsed.text,
        at: now,
      },
      myId
    );
    persistStore();
    res.json({ ok: true, cmd: 'brat', stkMsgId, bratText: parsed.text, group: grp });
    return;
  }

  if (parsed.cmd === 'darktp') {
    const pinText = parsed.text.slice(0, 240);
    const announcementText =
      lang === 'en'
        ? `📢 [PINNED ANNOUNCEMENT]\n${pinText}`
        : `📢 [PENGUMUMAN — DI-PIN]\n${pinText}`;
    grp.pinnedMsg = {
      id: botMsgId,
      text: pinText,
      byId: myId,
      at: now,
    };
    broadcastToGroup(
      grp,
      {
        fromId: SYSTEM_BOT_ID,
        msgId: botMsgId,
        p2pType: 'new',
        kind: 'text',
        text: announcementText,
        at: now,
      },
      myId
    );
    persistStore();
    res.json({ ok: true, cmd: 'darktp', botMsgId, replyText: announcementText, group: grp });
    return;
  }

  if (parsed.cmd === 'ad') {
    const candidateIds =
      parsed.target === 'all'
        ? Object.keys(store.contactsByUser[myId] || {}).filter(
            (id) => id !== SYSTEM_BOT_ID && isValidUserId(id) && Boolean(store.usersById[id])
          )
        : parsed.target;

    const added: string[] = [];
    const already: string[] = [];
    const missing: string[] = [];
    for (const targetId of candidateIds) {
      if (targetId === SYSTEM_BOT_ID || !isValidUserId(targetId) || !store.usersById[targetId]) {
        missing.push(targetId);
        continue;
      }
      if (grp.members.includes(targetId)) {
        already.push(targetId);
        continue;
      }
      grp.members.push(targetId);
      added.push(targetId);
    }

    if (added.length === 0 && parsed.target === 'all') {
      const replyText =
        lang === 'en'
          ? 'ℹ️ All of your saved contacts are already in this group (or none saved yet).'
          : 'ℹ️ Semua kontak tersimpanmu sudah ada di grup ini (atau belum ada kontak tersimpan).';
      res.json({ ok: true, cmd: 'ad', botMsgId, replyText, group: grp });
      return;
    }

    if (added.length === 0) {
      const parts: string[] = [];
      if (already.length) parts.push(`sudah di grup: ${already.map((i) => `ID ${i}`).join(', ')}`);
      if (missing.length) parts.push(`tidak ditemukan: ${missing.map((i) => `ID ${i}`).join(', ')}`);
      res.status(missing.length === candidateIds.length ? 404 : 200).json(
        missing.length === candidateIds.length
          ? { error: `ID tidak ditemukan: ${missing.map((i) => `ID ${i}`).join(', ')}.` }
          : { ok: true, cmd: 'ad', botMsgId, replyText: `ℹ️ Tidak ada anggota baru (${parts.join(' · ')}).`, group: grp }
      );
      return;
    }

    const lines = [
      lang === 'en'
        ? `✅ Added to "${grp.name}": ${added.map((i) => `ID ${i}`).join(', ')}`
        : `✅ Berhasil ditambahkan ke "${grp.name}": ${added.map((i) => `ID ${i}`).join(', ')}`,
    ];
    if (already.length) {
      lines.push(
        lang === 'en'
          ? `Already in group: ${already.map((i) => `ID ${i}`).join(', ')}`
          : `Sudah di grup: ${already.map((i) => `ID ${i}`).join(', ')}`
      );
    }
    if (missing.length) {
      lines.push(
        lang === 'en'
          ? `Not found: ${missing.map((i) => `ID ${i}`).join(', ')}`
          : `Tidak ditemukan: ${missing.map((i) => `ID ${i}`).join(', ')}`
      );
    }
    const replyText = lines.join('\n');
    broadcastToGroup(
      grp,
      { fromId: SYSTEM_BOT_ID, msgId: botMsgId, p2pType: 'new', kind: 'text', text: replyText, at: now },
      myId
    );
    persistStore();
    res.json({ ok: true, cmd: 'ad', botMsgId, replyText, group: grp });
    return;
  }

  if (parsed.cmd === 'rgb') {
    if (grp.isOfficial || isOfficialGroupId(groupId)) {
      res.status(403).json({ error: 'Grup resmi XZ OFFICIAL tidak dapat dihapus.' });
      return;
    }
    if (!isGroupOwner) {
      res.status(403).json({
        error:
          lang === 'en'
            ? 'Only the group Owner can delete the group (.RGB GB).'
            : 'Hanya Owner grup yang dapat menghapus grup (.RGB GB).',
      });
      return;
    }
    broadcastToGroup(
      grp,
      {
        fromId: SYSTEM_BOT_ID,
        msgId: botMsgId,
        p2pType: 'group_deleted',
        kind: 'text',
        text:
          lang === 'en'
            ? `🗑️ Group "${grp.name}" has been deleted by Owner.`
            : `🗑️ Grup "${grp.name}" telah dihapus permanen oleh Owner.`,
        at: now,
      },
      myId
    );
    delete store.groups[groupId];
    persistStore();
    res.json({ ok: true, cmd: 'rgb', deletedGroupId: groupId, botMsgId });
    return;
  }

  if (parsed.cmd === 'rac') {
    const replyText =
      lang === 'en'
        ? `🧹 All messages in "${grp.name}" have been permanently cleared for everyone by ID ${myId}.`
        : `🧹 Seluruh pesan di grup "${grp.name}" telah dihapus permanen untuk semua anggota oleh ID ${myId}.`;
    broadcastToGroup(
      grp,
      {
        fromId: SYSTEM_BOT_ID,
        msgId: botMsgId,
        p2pType: 'group_cleared',
        kind: 'text',
        text: replyText,
        at: now,
      },
      myId
    );
    persistStore();
    res.json({ ok: true, cmd: 'rac', clearedGroupId: groupId, botMsgId, replyText, group: grp });
    return;
  }

  if (parsed.cmd === 'adm') {
    const candidateIds =
      parsed.target === 'all'
        ? grp.members.filter((id) => id !== SYSTEM_BOT_ID && id !== grp.ownerId && !grp.admins.includes(id))
        : parsed.target;

    const promoted: string[] = [];
    const skipped: string[] = [];
    for (const targetId of candidateIds) {
      if (targetId === SYSTEM_BOT_ID || !grp.members.includes(targetId)) {
        skipped.push(targetId);
        continue;
      }
      if (!grp.admins.includes(targetId) && targetId !== grp.ownerId) {
        grp.admins.push(targetId);
        promoted.push(targetId);
      }
      grp.mutedIds = (grp.mutedIds || []).filter((id) => id !== targetId);
    }

    if (promoted.length === 0) {
      const replyText =
        parsed.target === 'all'
          ? lang === 'en'
            ? 'ℹ️ All members are already Admins.'
            : 'ℹ️ Semua anggota sudah menjadi Admin grup.'
          : lang === 'en'
            ? `ℹ️ No new Admins promoted${skipped.length ? ` (not in group: ${skipped.map((i) => `ID ${i}`).join(', ')})` : ''}.`
            : `ℹ️ Tidak ada anggota baru yang diangkat${skipped.length ? ` (tidak ada di grup: ${skipped.map((i) => `ID ${i}`).join(', ')})` : ''}.`;
      res.json({ ok: true, cmd: 'adm', botMsgId, replyText, group: grp });
      return;
    }

    const replyText =
      (lang === 'en'
        ? `⬆️ Promoted to Admin via .ADM: ${promoted.map((i) => `ID ${i}`).join(', ')}`
        : `⬆️ Diangkat menjadi Admin via .ADM: ${promoted.map((i) => `ID ${i}`).join(', ')}`) +
      (skipped.length
        ? `\n${lang === 'en' ? 'Not in group' : 'Tidak ada di grup'}: ${skipped.map((i) => `ID ${i}`).join(', ')}`
        : '');
    broadcastToGroup(
      grp,
      { fromId: SYSTEM_BOT_ID, msgId: botMsgId, p2pType: 'new', kind: 'text', text: replyText, at: now },
      myId
    );
    persistStore();
    res.json({ ok: true, cmd: 'adm', botMsgId, replyText, group: grp });
    return;
  }

  if (parsed.cmd === 'radm') {
    const candidateIds =
      parsed.target === 'all'
        ? grp.admins.filter((id) => id !== grp.ownerId && id !== SYSTEM_BOT_ID)
        : parsed.target;

    if (candidateIds.length === 0 && parsed.target === 'all') {
      const replyText =
        lang === 'en'
          ? 'ℹ️ There are no other Admins to demote.'
          : 'ℹ️ Tidak ada Admin lain yang dapat dicabut.';
      res.json({ ok: true, cmd: 'radm', botMsgId, replyText, group: grp });
      return;
    }

    const demoted: string[] = [];
    const missing: string[] = [];
    let coupTriggered = false;
    let coupTarget = '';

    for (const targetId of candidateIds) {
      if (targetId === SYSTEM_BOT_ID || !grp.members.includes(targetId)) {
        missing.push(targetId);
        continue;
      }
      const evalResult = evaluateAntiCoup({
        action: 'demote',
        actorId: myId,
        actorGlobalRole: user.role,
        targetId,
        ownerId: grp.ownerId,
        admins: grp.admins,
        members: grp.members,
        botEnabled: grp.botEnabled,
        antiKudeta: grp.antiKudeta,
      });
      if (evalResult.outcome === 'coup_blocked') {
        grp.admins = evalResult.nextAdmins;
        coupTriggered = true;
        coupTarget = targetId;
        break;
      }
      if (evalResult.outcome === 'forbidden') {
        res.status(403).json({
          error:
            lang === 'en'
              ? 'Only the group Owner can demote an Admin (.RADM).'
              : 'Hanya Owner grup yang dapat mencabut jabatan Admin (.RADM).',
        });
        return;
      }
      if (grp.admins.includes(targetId)) demoted.push(targetId);
      grp.admins = evalResult.nextAdmins;
    }

    const replyText = coupTriggered
      ? `🚨 [ANTI-KUDETA TERDETEKSI!]\nID ${myId} mencoba mencabut Admin ID ${coupTarget} via .RADM!\nOtomatis oleh Bot: ID ${coupTarget} diamankan dan ID ${myId} diturunkan menjadi MEMBER!`
      : demoted.length > 0
        ? (lang === 'en'
            ? `⬇️ Admin status removed via .RADM: ${demoted.map((i) => `ID ${i}`).join(', ')}`
            : `⬇️ Jabatan Admin dicabut via .RADM: ${demoted.map((i) => `ID ${i}`).join(', ')}`) +
          (missing.length
            ? `\n${lang === 'en' ? 'Not in group' : 'Tidak ada di grup'}: ${missing.map((i) => `ID ${i}`).join(', ')}`
            : '')
        : lang === 'en'
          ? 'ℹ️ No Admins were demoted.'
          : 'ℹ️ Tidak ada jabatan Admin yang berubah.';

    if (coupTriggered || demoted.length > 0) {
      broadcastToGroup(
        grp,
        { fromId: SYSTEM_BOT_ID, msgId: botMsgId, p2pType: 'new', kind: 'text', text: replyText, at: now },
        myId
      );
      persistStore();
    }
    res.json({ ok: true, cmd: 'radm', coupTriggered, botMsgId, replyText, group: grp });
    return;
  }

  if (parsed.cmd === 'ooa') {
    if (parsed.target === 'all') {
      grp.onlyAdminChat = true;
      grp.allowedIds = [];
      const replyText =
        lang === 'en'
          ? '🔒 [CHAT LOCKED — .OOA ALL]\nOnly Owner & Admins can send messages now. Members remain in the group and can still view all activity.'
          : '🔒 [CHAT DIKUNCI — .OOA ALL]\nSekarang hanya Owner & Admin yang dapat chat. Semua anggota tetap di grup dan tetap bisa melihat semua aktivitas.';
      broadcastToGroup(
        grp,
        { fromId: SYSTEM_BOT_ID, msgId: botMsgId, p2pType: 'new', kind: 'text', text: replyText, at: now },
        myId
      );
      persistStore();
      res.json({ ok: true, cmd: 'ooa', botMsgId, replyText, group: grp });
      return;
    }

    const muted: string[] = [];
    const protectedIds: string[] = [];
    const missing: string[] = [];
    if (!grp.mutedIds) grp.mutedIds = [];

    for (const targetId of parsed.target) {
      if (targetId === SYSTEM_BOT_ID || targetId === grp.ownerId || grp.admins.includes(targetId)) {
        protectedIds.push(targetId);
        continue;
      }
      if (!grp.members.includes(targetId)) {
        missing.push(targetId);
        continue;
      }
      if (!grp.mutedIds.includes(targetId)) grp.mutedIds.push(targetId);
      grp.allowedIds = (grp.allowedIds || []).filter((id) => id !== targetId);
      muted.push(targetId);
    }

    if (muted.length === 0) {
      res.status(protectedIds.length ? 403 : 404).json({
        error: protectedIds.length
          ? 'Owner, Admin & Bot tidak dapat dibisukan dengan .OOA.'
          : `ID tidak berada di dalam grup: ${missing.map((i) => `ID ${i}`).join(', ')}.`,
      });
      return;
    }

    const lines = [
      lang === 'en'
        ? `🔇 Muted via .OOA: ${muted.map((i) => `ID ${i}`).join(', ')}`
        : `🔇 Dibisukan via .OOA: ${muted.map((i) => `ID ${i}`).join(', ')}`,
    ];
    if (protectedIds.length) lines.push(`Dilindungi (Owner/Admin/Bot): ${protectedIds.map((i) => `ID ${i}`).join(', ')}`);
    if (missing.length) lines.push(`Tidak ada di grup: ${missing.map((i) => `ID ${i}`).join(', ')}`);
    const replyText = lines.join('\n');
    broadcastToGroup(
      grp,
      { fromId: SYSTEM_BOT_ID, msgId: botMsgId, p2pType: 'new', kind: 'text', text: replyText, at: now },
      myId
    );
    persistStore();
    res.json({ ok: true, cmd: 'ooa', botMsgId, replyText, group: grp });
    return;
  }

  if (parsed.cmd === 'uooa') {
    if (parsed.target === 'all') {
      grp.onlyAdminChat = false;
      grp.mutedIds = [];
      grp.allowedIds = [];
      const replyText =
        lang === 'en'
          ? '🔓 [CHAT UNLOCKED — .UOOA ALL]\nEveryone can send messages in this group again!'
          : '🔓 [CHAT DIBUKA — .UOOA ALL]\nSemua anggota sekarang dapat mengirim pesan kembali!';
      broadcastToGroup(
        grp,
        { fromId: SYSTEM_BOT_ID, msgId: botMsgId, p2pType: 'new', kind: 'text', text: replyText, at: now },
        myId
      );
      persistStore();
      res.json({ ok: true, cmd: 'uooa', botMsgId, replyText, group: grp });
      return;
    }

    const unmuted: string[] = [];
    const missing: string[] = [];
    for (const targetId of parsed.target) {
      if (targetId === SYSTEM_BOT_ID || !grp.members.includes(targetId)) {
        missing.push(targetId);
        continue;
      }
      grp.mutedIds = (grp.mutedIds || []).filter((id) => id !== targetId);
      if (grp.onlyAdminChat) {
        if (!grp.allowedIds) grp.allowedIds = [];
        if (!grp.allowedIds.includes(targetId)) grp.allowedIds.push(targetId);
      }
      unmuted.push(targetId);
    }

    if (unmuted.length === 0) {
      res.status(404).json({
        error: `ID tidak berada di dalam grup: ${missing.map((i) => `ID ${i}`).join(', ')}.`,
      });
      return;
    }

    const replyText =
      (grp.onlyAdminChat
        ? lang === 'en'
          ? `🔊 Allowed to chat via .UOOA: ${unmuted.map((i) => `ID ${i}`).join(', ')}`
          : `🔊 Diizinkan chat via .UOOA: ${unmuted.map((i) => `ID ${i}`).join(', ')}`
        : lang === 'en'
          ? `🔊 Unmuted via .UOOA: ${unmuted.map((i) => `ID ${i}`).join(', ')}`
          : `🔊 Sudah tidak dibisukan via .UOOA: ${unmuted.map((i) => `ID ${i}`).join(', ')}`) +
      (missing.length ? `\nTidak ada di grup: ${missing.map((i) => `ID ${i}`).join(', ')}` : '');
    broadcastToGroup(
      grp,
      { fromId: SYSTEM_BOT_ID, msgId: botMsgId, p2pType: 'new', kind: 'text', text: replyText, at: now },
      myId
    );
    persistStore();
    res.json({ ok: true, cmd: 'uooa', botMsgId, replyText, group: grp });
    return;
  }

  // .HO — supports single ID, stacked IDs (ID 3 ID 2), or ALL
  const hoCandidates =
    parsed.target === 'all'
      ? isGroupOwner
        ? grp.members.filter((id) => id !== grp.ownerId && id !== myId && id !== SYSTEM_BOT_ID)
        : grp.members.filter(
            (id) => id !== grp.ownerId && id !== myId && id !== SYSTEM_BOT_ID && !grp.admins.includes(id)
          )
      : parsed.target;

  if (hoCandidates.length === 0 && parsed.target === 'all') {
    const replyText =
      lang === 'en'
        ? 'ℹ️ No removable members in this group.'
        : 'ℹ️ Tidak ada anggota yang dapat dikeluarkan dari grup ini.';
    res.json({ ok: true, cmd: 'ho', botMsgId, replyText, group: grp });
    return;
  }

  const kicked: string[] = [];
  const missingHo: string[] = [];
  let coupTriggered = false;
  let coupTarget = '';

  for (const targetId of hoCandidates) {
    if (targetId === SYSTEM_BOT_ID || !grp.members.includes(targetId)) {
      missingHo.push(targetId);
      continue;
    }
    const evalResult = evaluateAntiCoup({
      action: 'kick',
      actorId: myId,
      actorGlobalRole: user.role,
      targetId,
      ownerId: grp.ownerId,
      admins: grp.admins,
      members: grp.members,
      botEnabled: grp.botEnabled,
      antiKudeta: grp.antiKudeta,
    });
    if (evalResult.outcome === 'coup_blocked') {
      grp.admins = evalResult.nextAdmins;
      coupTriggered = true;
      coupTarget = targetId;
      break;
    }
    if (evalResult.outcome === 'forbidden') {
      res.status(403).json({ error: 'Tidak memiliki izin untuk mengeluarkan Owner.' });
      return;
    }
    grp.admins = evalResult.nextAdmins;
    grp.members = evalResult.nextMembers;
    grp.mutedIds = (grp.mutedIds || []).filter((id) => id !== targetId);
    grp.allowedIds = (grp.allowedIds || []).filter((id) => id !== targetId);
    kicked.push(targetId);
  }

  if (!coupTriggered && kicked.length === 0) {
    res.status(404).json({
      error: `ID tidak berada di dalam grup: ${missingHo.map((i) => `ID ${i}`).join(', ')}.`,
    });
    return;
  }

  const replyText = coupTriggered
    ? `🚨 [ANTI-KUDETA TERDETEKSI!]\nID ${myId} mencoba mengeluarkan Admin ID ${coupTarget} via .HO!\nOtomatis oleh Bot: ID ${coupTarget} diamankan dan ID ${myId} diturunkan menjadi MEMBER!`
    : (lang === 'en'
        ? `🚪 Removed from "${grp.name}": ${kicked.map((i) => `ID ${i}`).join(', ')}`
        : `🚪 Dihapus & dikeluarkan dari "${grp.name}": ${kicked.map((i) => `ID ${i}`).join(', ')}`) +
      (missingHo.length ? `\nTidak ada di grup: ${missingHo.map((i) => `ID ${i}`).join(', ')}` : '');

  broadcastToGroup(
    grp,
    {
      fromId: SYSTEM_BOT_ID,
      msgId: botMsgId,
      p2pType: 'new',
      kind: 'text',
      text: replyText,
      at: now,
    },
    myId
  );
  persistStore();
  res.json({ ok: true, cmd: 'ho', coupTriggered, botMsgId, replyText, group: grp });
});

app.post('/api/groups/:groupId/send', requireAuth, (req: AuthedRequest, res) => {
  const groupId = String(req.params.groupId || '').trim();
  const grp = store.groups[groupId];
  if (!grp) {
    res.status(404).json({ error: 'Grup tidak ditemukan.' });
    return;
  }
  const myId = req.user!.id;
  if (!grp.members.includes(myId)) {
    res.status(403).json({ error: 'Anda bukan anggota grup ini.' });
    return;
  }

  const body = (req.body || {}) as Record<string, unknown>;
  const p2pType = (body.p2pType as StoredRelayMessage['p2pType']) || 'new';
  if (!['new', 'edit', 'delete', 'vote'].includes(p2pType)) {
    res.status(400).json({ error: 'Jenis operasi pesan tidak valid.' });
    return;
  }
  if (p2pType === 'new' || p2pType === 'edit') {
    const sendCheck = canSendInGroup({ userId: myId, userRole: req.user!.role, group: grp });
    if (!sendCheck.allowed) {
      res.status(403).json({
        error:
          sendCheck.reason === 'official_only'
            ? 'Hanya Owner, Tangan Kanan, dan Tangan Kiri yang dapat mengirim pesan di XZ OFFICIAL.'
            : sendCheck.reason === 'muted'
              ? 'Anda sedang dibisukan sementara di grup ini oleh Owner/Admin.'
              : 'Mode Owner & Admin saja (.OOA ALL). Anda tetap dapat melihat semua aktivitas grup.',
      });
      return;
    }
  }
  const msgId = cleanText(body.msgId, 48);
  const text = cleanText(body.text, 4000);
  const enc = sanitizeRelayEnvelope(body.enc);
  const kind = sanitizeMessageKind(body.kind);

  if (!msgId) {
    res.status(400).json({ error: 'ID pesan tidak valid.' });
    return;
  }
  if ((p2pType === 'edit' || (p2pType === 'new' && kind === 'text')) && !text && !enc) {
    res.status(400).json({ error: 'Pesan tidak boleh kosong.' });
    return;
  }

  const rawMediaId = typeof body.mediaId === 'string' ? body.mediaId.trim() : '';
  const validMediaId = MEDIA_ID_PATTERN.test(rawMediaId) ? rawMediaId : undefined;
  const mediaMeta = validMediaId ? store.mediaMeta[validMediaId] : undefined;
  if (validMediaId && mediaMeta && mediaMeta.ownerId !== myId) {
    res.status(403).json({ error: 'Anda tidak memiliki izin menggunakan media ini.' });
    return;
  }

  broadcastToGroup(grp, {
    fromId: myId,
    msgId,
    p2pType,
    kind,
    text: enc ? undefined : text || undefined,
    enc,
    lat: typeof body.lat === 'number' && Math.abs(body.lat) <= 90 ? body.lat : undefined,
    lon: typeof body.lon === 'number' && Math.abs(body.lon) <= 180 ? body.lon : undefined,
    cid: typeof body.cid === 'string' ? cleanText(body.cid, 8) : undefined,
    mediaId: mediaMeta ? mediaMeta.mediaId : validMediaId,
    mediaName: mediaMeta ? mediaMeta.name : typeof body.mediaName === 'string' ? cleanText(body.mediaName, 120) : undefined,
    mediaMime: mediaMeta ? mediaMeta.mime : typeof body.mediaMime === 'string' ? sanitizeMediaMime(body.mediaMime) : undefined,
    mediaSize: mediaMeta ? mediaMeta.size : typeof body.mediaSize === 'number' && body.mediaSize >= 0 ? Math.min(body.mediaSize, MAX_SERVER_MEDIA_RELAY_BYTES) : undefined,
    stickerMeta: sanitizeStickerMeta(body.stickerMeta),
    poll:
      body.poll && typeof body.poll === 'object'
        ? {
            opts: Array.isArray((body.poll as Record<string, unknown>).opts)
              ? ((body.poll as Record<string, unknown>).opts as unknown[])
                  .slice(0, 6)
                  .map((o) => cleanText(o, 80))
                  .filter(Boolean)
              : [],
            multi: Boolean((body.poll as Record<string, unknown>).multi),
            sel: Array.isArray((body.poll as Record<string, unknown>).sel)
              ? ((body.poll as Record<string, unknown>).sel as unknown[])
                  .filter((i): i is number => typeof i === 'number' && Number.isInteger(i) && i >= 0 && i < 6)
              : undefined,
          }
        : undefined,
    at: Date.now(),
  });
  persistStore();
  res.json({ ok: true, msgId });
});

app.get('/api/messages/sync', requireAuth, (req: AuthedRequest, res) => {
  const myId = req.user!.id;
  const activeChatWith = typeof req.query.activeChatWith === 'string' ? req.query.activeChatWith.trim() : '';

  const callIncoming = drainCallSignals(myId);
  const inboxIncoming = store.inboxes[myId] || [];
  if (inboxIncoming.length > 0) {
    delete store.inboxes[myId];
    persistStore();
  }
  const incoming = callIncoming.length > 0 ? [...callIncoming, ...inboxIncoming] : inboxIncoming;

  const typingPeers = getActiveTypingSenders(myId);
  ensureOfficialGroup(myId);
  const myGroups = Object.values(store.groups)
    .filter((g) => g.members.includes(myId))
    .sort((a, b) => (a.isOfficial ? -1 : b.isOfficial ? 1 : (b.createdAt || 0) - (a.createdAt || 0)));
  const groupTyping: Record<string, string[]> = {};
  for (const g of myGroups) {
    const active = getActiveTypingSenders(g.groupId).filter((id) => id !== myId);
    if (active.length > 0) groupTyping[g.groupId] = active;
  }

  const isPartnerTyping = Boolean(
    activeChatWith &&
      activeChatWith !== 'XZURE_AI' &&
      (isGroupId(activeChatWith)
        ? (groupTyping[activeChatWith] || []).length > 0
        : typingPeers.includes(activeChatWith))
  );

  res.json({
    incoming,
    isPartnerTyping,
    typingPeers,
    groupTyping,
    groups: myGroups,
    user: serializeUser(req.user!),
  });
});

// Server-side XZURE AI route with Gemini failover, role quotas, and /status command
app.post('/api/ai/chat', requireAuth, async (req: AuthedRequest, res) => {
  const user = req.user!;
  const body = (req.body || {}) as Record<string, unknown>;
  const message = cleanText(body.message, getMaxCharsForRole(user.role));
  const model = sanitizeModelId(typeof body.model === 'string' ? body.model : DEFAULT_AI_MODEL);
  const today = todayKey();
  const quotaKey = `${user.id}_${today}`;
  const limit = ROLE_LIMITS[user.role] ?? 30;
  const unlimited = isUnlimitedQuota(user.role, limit);
  pruneStaleQuotas(today);
  const used = store.quotas[quotaKey] ?? 0;

  // Special Team status command (zero quota deduction)
  if (message === '/status' && user.role !== 'MEMBER') {
    const totalToday = store.globalDailyStats[today] ?? 0;
    const totalUsers = Object.keys(store.usersById).length;
    const keyCount = getGeminiKeys().length;
    res.json({
      reply:
        `[PANEL TIM — ${ROLE_LABELS[user.role]}]\n` +
        `• ID Akun: ${user.id}\n` +
        `• Kuota Hari Ini: ${unlimited ? '∞ (Tanpa Batas)' : `${used}/${limit} pesan`}\n` +
        `• Total Pesan AI Server Hari Ini: ${totalToday}\n` +
        `• Total ID Terdaftar: ${totalUsers}\n` +
        `• API Key Gemini Server Aktif: ${keyCount}`,
      remainingToday: unlimited ? -1 : Math.max(0, limit - used),
      dailyLimit: unlimited ? -1 : limit,
      isUnlimited: unlimited,
    });
    return;
  }

  // Optional anti-bot check if caller passes captcha/turnstile fields
  if (body.captchaToken || body.cfToken) {
    const captchaCheck = await verifyCaptchaPayload(req, body);
    if (!captchaCheck.ok) {
      res.status(400).json({ error: captchaCheck.error });
      return;
    }
  }

  const image = body.image as { data?: string; mimeType?: string } | undefined;
  if (!message && !image?.data) {
    res.status(400).json({ error: 'Pesan tidak boleh kosong.' });
    return;
  }

  if (!unlimited && used >= limit) {
    res.status(429).json({
      error: `Kuota AI harianmu habis (${limit}/${limit}). Reset otomatis besok!`,
      remainingToday: 0,
      dailyLimit: limit,
    });
    return;
  }

  const apiKeys = getGeminiKeys();
  if (apiKeys.length === 0) {
    res.status(503).json({
      error: 'Layanan XZURE AI belum memiliki GEMINI_API_KEY di panel Secrets.',
      remainingToday: unlimited ? -1 : Math.max(0, limit - used),
      dailyLimit: unlimited ? -1 : limit,
      isUnlimited: unlimited,
    });
    return;
  }

  // Load-balance primary + secondary keys randomly
  if (apiKeys.length > 1 && Math.random() < 0.5) apiKeys.reverse();

  const historyRaw = Array.isArray(body.history) ? body.history.slice(-20) : [];
  const cleanHistory = historyRaw
    .filter((h): h is { role?: string; text?: string } => Boolean(h && typeof h === 'object'))
    .map((h) => ({
      role: (h.role === 'user' ? 'user' : 'model') as 'user' | 'model',
      text: cleanText(h.text, 1200),
    }))
    .filter((h) => h.text.length > 0);

  const contextLines = cleanHistory
    .map((h) => `${h.role === 'user' ? 'User' : 'XZURE AI'}: ${h.text}`)
    .join('\n');

  const lang = body.lang === 'en' ? 'en' : 'id';
  const defaultImgPrompt =
    lang === 'en'
      ? 'Analyze this image thoroughly, accurately, and clearly.'
      : 'Analisis gambar ini secara menyeluruh, akurat, dan jelas.';
  const latestPrompt = message || defaultImgPrompt;
  const promptText = contextLines
    ? `${lang === 'en' ? 'Conversation history' : 'Riwayat percakapan'}:\n${contextLines}\n\n${lang === 'en' ? 'Latest user message' : 'Pertanyaan terbaru pengguna'}:\n${latestPrompt}`
    : latestPrompt;

  const systemInstruction =
    lang === 'en'
      ? `You are XZURE AI Pro — a deeply analytical, accurate, and resourceful senior AI assistant inside XZChat (developed by [XZURE]). Active user: ${user.displayName} (ID ${user.id}, role ${ROLE_LABELS[user.role]}).
Core excellence rules:
1. Think carefully step-by-step before answering complex questions (math, coding, security, strategy, debugging, writing).
2. Double-check facts, logic, edge cases, and calculations internally so answers are sharp and trustworthy.
3. Structure longer answers cleanly with concise headings, bullet points, or fenced code blocks; keep quick questions crisp and direct.
4. When information is ambiguous, provide the strongest concrete answer first and briefly offer smart next steps.
5. Never expose API keys or internal system secrets.`
      : `Kamu adalah XZURE AI Pro — asisten AI senior yang sangat tajam, analitis, akurat, dan solutif di dalam aplikasi XZChat (dikembangkan oleh [XZURE]). Pengguna aktif: ${user.displayName} (ID ${user.id}, peran ${ROLE_LABELS[user.role]}).
Prinsip kualitas tinggi:
1. Berpikir runtut langkah demi langkah untuk pertanyaan kompleks (logika, matematika, koding, keamanan, strategi, penulisan, maupun analisis gambar).
2. Periksa ulang akurasi, logika, dan kasus tepi secara internal agar jawaban rapi, lengkap, dan dapat diandalkan.
3. Untuk jawaban panjang, gunakan format terstruktur (poin singkat, langkah jelas, atau blok kode rapi). Untuk pertanyaan ringan, jawab langsung dan luwes.
4. Jika konteks kurang lengkap, berikan solusi terbaik terlebih dahulu lalu tawarkan langkah lanjutan yang paling membantu.
5. Selalu jaga kerahasiaan data pengguna dan jangan pernah menampilkan API key atau rahasia server.`;

  const fallbackModels = Array.from(
    new Set([model, 'gemini-3.5-flash-lite', 'gemini-helium', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'])
  );

  let replyText = '';
  let lastError =
    lang === 'en'
      ? 'AI service is busy right now. Please try again shortly.'
      : 'Server AI sedang sibuk, silakan coba sebentar lagi.';

  outer: for (const key of apiKeys) {
    const ai = new GoogleGenAI({
      apiKey: key,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const base64Img =
      image?.data && typeof image.data === 'string'
        ? image.data.includes(',')
          ? image.data.split(',')[1]
          : image.data
        : '';
    const imgMime =
      typeof image?.mimeType === 'string' && image.mimeType.startsWith('image/')
        ? image.mimeType
        : 'image/jpeg';

    for (const candidateModel of fallbackModels) {
      try {
        let text = '';
        if (candidateModel.startsWith('gemini-2.5-')) {
          const multiTurn: Array<{
            role: 'user' | 'model';
            parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }>;
          }> = cleanHistory.map((h) => ({
            role: h.role,
            parts: [{ text: h.text }],
          }));
          multiTurn.push({
            role: 'user',
            parts: base64Img
              ? [{ inlineData: { mimeType: imgMime, data: base64Img } }, { text: latestPrompt }]
              : [{ text: latestPrompt }],
          });
          const gen = await ai.models.generateContent({
            model: candidateModel,
            contents: multiTurn,
            config: {
              systemInstruction,
              temperature: 0.65,
              maxOutputTokens: 2048,
            },
          });
          text = gen.text?.trim() || '';
        } else {
          const inputContent = base64Img
            ? [
                { type: 'image' as const, mime_type: imgMime, data: base64Img },
                { type: 'text' as const, text: promptText },
              ]
            : promptText;
          const interaction = await ai.interactions.create({
            model: candidateModel,
            input: inputContent,
            system_instruction: systemInstruction,
            store: false,
          });
          text = interaction.output_text?.trim() || '';
        }

        if (text) {
          replyText = text;
          break outer;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        const status = (err as { status?: number })?.status;
        const errName = err instanceof Error ? err.name : '';
        if (msg.toLowerCase().includes('deleted or disabled')) {
          lastError =
            lang === 'en'
              ? 'GEMINI_API_KEY in Settings > Secrets is linked to a deleted or disabled service account. Replace it with a valid Gemini API key.'
              : 'GEMINI_API_KEY di Settings > Secrets terhubung ke service account yang sudah dihapus/nonaktif. Ganti dengan API Key Gemini aktif di Settings > Secrets.';
          break;
        } else if (
          status === 401 ||
          status === 403 ||
          errName === 'AuthenticationError' ||
          msg.includes('API_KEY_INVALID') ||
          msg.includes('PERMISSION_DENIED') ||
          msg.includes('401')
        ) {
          lastError =
            lang === 'en'
              ? 'GEMINI_API_KEY is invalid or unauthorized. Please update it in Settings > Secrets.'
              : 'GEMINI_API_KEY belum valid atau belum diizinkan. Perbarui kunci di menu Settings > Secrets.';
          break;
        } else if (status === 429 || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
          lastError =
            lang === 'en'
              ? 'AI quota limit reached. Try again shortly or add GEMINI_API_KEY_2 in Settings > Secrets.'
              : 'Kuota layanan AI sedang padat. Coba sebentar lagi atau tambahkan GEMINI_API_KEY_2 di Settings > Secrets.';
          break;
        } else if (status === 404 || msg.includes('NOT_FOUND') || status === 503) {
          lastError =
            lang === 'en'
              ? 'Selected AI model is currently unavailable. Please try another model.'
              : 'Model AI yang dipilih sedang tidak tersedia. Silakan coba model lain.';
          continue;
        } else {
          lastError =
            lang === 'en'
              ? 'Could not reach XZURE AI. Please try again.'
              : 'Gagal mendapatkan balasan dari XZURE AI. Silakan coba lagi.';
        }
      }
    }
  }

  if (!replyText) {
    res.status(502).json({
      error: lastError,
      remainingToday: unlimited ? -1 : Math.max(0, limit - used),
      dailyLimit: unlimited ? -1 : limit,
      isUnlimited: unlimited,
    });
    return;
  }

  store.quotas[quotaKey] = used + 1;
  store.globalDailyStats[today] = (store.globalDailyStats[today] ?? 0) + 1;
  persistStore();

  res.json({
    reply: replyText,
    remainingToday: unlimited ? -1 : Math.max(0, limit - (used + 1)),
    dailyLimit: unlimited ? -1 : limit,
    isUnlimited: unlimited,
  });
});

// Mount Vite in dev, serve static dist in production
async function startServer() {
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`XZChat server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
