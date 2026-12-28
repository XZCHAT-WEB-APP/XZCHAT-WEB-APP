import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import {
  AI_MODELS,
  DEFAULT_AI_MODEL,
  ROLE_LABELS,
  ROLE_LIMITS,
  SYSTEM_BOT_ID,
  TEAM_META,
  WHATSAPP_CHANNEL_URL,
  buildBotMenuText,
  canSendInGroup,
  cleanText,
  evaluateAntiCoup,
  getMaxCharsForRole,
  isGroupId,
  isUnlimitedQuota,
  isValidUserId,
  parseGroupBotCommand,
  sanitizeModelId,
  validateContactSearchId,
} from './src/utils/chatLogic.ts';
import type { GroupInfo, SavedContact, TeamRole } from './src/types/xzchat.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

const SESSION_COOKIE = 'xz_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const SESSION_RENEW_THRESHOLD_MS = 15 * 24 * 60 * 60 * 1000; // renew when < 15 days left

// Persistent JSON data store (no external database required when Firebase is declined).
const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');

interface StoredUser {
  id: string;
  username: string;
  usernameLower: string;
  displayName: string;
  email?: string;
  picture?: string;
  role: TeamRole;
  provider: 'local' | 'google' | 'team';
  passwordHash?: string;
  passwordSalt?: string;
  createdAt: number;
  lastLoginAt: number;
}

interface StoredRelayMessage {
  fromId: string;
  msgId: string;
  p2pType: 'new' | 'edit' | 'delete' | 'vote' | 'group_deleted';
  kind?: string;
  text?: string;
  lat?: number;
  lon?: number;
  cid?: string;
  enc?: { v: number; iv: string; ct: string };
  poll?: { opts: string[]; multi: boolean; sel?: number[] };
  at: number;
  isGroup?: boolean;
  groupId?: string;
  groupName?: string;
  groupMeta?: GroupInfo;
  bratText?: string;
}

interface StoreShape {
  sessionSecret?: string;
  portalPassHash?: string;
  portalPassSalt?: string;
  usersById: Record<string, StoredUser>;
  usernameToId: Record<string, string>;
  emailToId: Record<string, string>;
  contactsByUser: Record<string, Record<string, SavedContact>>;
  groups: Record<string, GroupInfo>;
  inboxes: Record<string, StoredRelayMessage[]>;
  quotas: Record<string, number>; // key: `${userId}_${YYYY-MM-DD}`
  globalDailyStats: Record<string, number>; // key: `YYYY-MM-DD`
  revokedTokens: Record<string, number>;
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
      usersById: parsed.usersById ?? {},
      usernameToId: parsed.usernameToId ?? {},
      emailToId: parsed.emailToId ?? {},
      contactsByUser: parsed.contactsByUser ?? {},
      groups: parsed.groups ?? {},
      inboxes: parsed.inboxes ?? {},
      quotas: parsed.quotas ?? {},
      globalDailyStats: parsed.globalDailyStats ?? {},
      revokedTokens: parsed.revokedTokens ?? {},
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

for (const [id, meta] of Object.entries(TEAM_META)) {
  if (!store.usersById[id]) {
    store.usersById[id] = {
      id,
      username: meta.name,
      usernameLower: meta.name.toLowerCase(),
      displayName: meta.name,
      role: meta.role,
      provider: 'team',
      createdAt: Date.now(),
      lastLoginAt: 0,
    };
  }
  store.usernameToId[meta.name.toLowerCase()] = id;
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
  return new Date().toISOString().slice(0, 10);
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

function serializeUser(u: StoredUser) {
  const today = todayKey();
  pruneStaleQuotas(today);
  const limit = ROLE_LIMITS[u.role] ?? 150;
  const unlimited = isUnlimitedQuota(u.role, limit);
  const used = store.quotas[`${u.id}_${today}`] ?? 0;
  return {
    id: u.id,
    name: u.displayName || u.username,
    email: u.email,
    picture: u.picture,
    role: u.role,
    roleLabel: ROLE_LABELS[u.role],
    dailyLimit: unlimited ? -1 : limit,
    usedToday: used,
    remainingToday: unlimited ? -1 : Math.max(0, limit - used),
    isUnlimited: unlimited,
    provider: u.provider,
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
  // CSRF guard for cookie-authenticated mutations
  const usedBearer = (req.headers.authorization || '').startsWith('Bearer ');
  if (!usedBearer && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const xReq = req.headers['x-requested-with'];
    const origin = req.headers.origin;
    const host = req.headers['x-forwarded-host'] || req.headers.host || '';
    const sameOrigin = origin ? origin.includes(String(host).split(',')[0].trim()) : false;
    if (!xReq && !sameOrigin) {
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
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self)');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('X-Download-Options', 'noopen');
  if (req.path.startsWith('/api/') || req.path === '/sw.js') {
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Pragma', 'no-cache');
  }
  next();
});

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
app.use('/api/ai', createRateLimiter(30, 60_000));

app.use(express.json({ limit: '8mb' }));

// Public client config (no private secrets)
app.get('/api/config', (_req, res) => {
  res.json({
    googleClientId: (process.env.VITE_GOOGLE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || '').trim(),
    turnstileSiteKey: (process.env.VITE_TURNSTILE_SITE_KEY || '').trim(),
    whatsappChannelUrl: WHATSAPP_CHANNEL_URL,
    aiModels: AI_MODELS,
    portalConfigured: isPortalConfigured(),
    teamClaimAvailable: {
      owner: false,
      kanan: false,
      kiri: false,
    },
  });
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

  // Never reveal whether a username belongs to the Team portal
  if (!user || user.role !== 'MEMBER' || !user.passwordHash || !user.passwordSalt) {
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
  if (isPortalConfigured()) {
    const portalToken = typeof body.portalToken === 'string' ? body.portalToken.trim() : '';
    const parsedPortal = verifyToken<{ purpose: string; exp: number }>(portalToken);
    if (!parsedPortal || parsedPortal.purpose !== 'team_portal' || parsedPortal.exp < Date.now()) {
      res.status(403).json({
        error: 'Sesi akses Portal Tim tidak valid atau berakhir. Masukkan sandi Portal kembali.',
        needsPortal: true,
      });
      return;
    }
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

  const entry = Object.entries(TEAM_META).find(([, m]) => m.name === username);
  if (!entry) {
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
      }
    }
    persistStore();
    const token = issueSession(res, user, req);
    res.json({ token, user: serializeUser(user) });
  } catch {
    res.status(502).json({ error: 'Gagal memverifikasi sesi Login Google.' });
  }
});

app.get('/api/auth/session', (req: Request, res: Response) => {
  const token = extractToken(req);
  if (!token) {
    res.json({ authenticated: false, user: null });
    return;
  }
  const payload = verifyToken<{ uid: string; jti: string; exp: number }>(token);
  if (!payload || payload.exp < Date.now() || store.revokedTokens[payload.jti]) {
    clearSessionCookie(res, req);
    res.json({ authenticated: false, user: null });
    return;
  }
  const user = store.usersById[payload.uid];
  if (!user) {
    clearSessionCookie(res, req);
    res.json({ authenticated: false, user: null });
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
  if (user.role === 'MEMBER') {
    const newName = cleanText((req.body || {}).name, 24);
    if (newName) {
      user.displayName = newName;
      persistStore();
    }
  }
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
  if (!target) {
    res.status(404).json({ error: `ID ${check.targetId} belum terdaftar di XZChat.` });
    return;
  }

  const isTeam = Boolean(TEAM_META[target.id]);
  res.json({
    id: target.id,
    isTeam,
    role: target.role,
    roleLabel: ROLE_LABELS[target.role],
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
    return {
      ...c,
      isTeam: Boolean(meta),
      role: meta ? meta.role : 'MEMBER',
      roleLabel: meta ? meta.roleLabel : 'Member',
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

  if (!store.inboxes[check.targetId]) store.inboxes[check.targetId] = [];
  store.inboxes[check.targetId].push(relayMsg);
  if (store.inboxes[check.targetId].length > 200) {
    store.inboxes[check.targetId] = store.inboxes[check.targetId].slice(-200);
  }
  persistStore();
  res.json({ ok: true, msgId });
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

// ================= GROUP & ANTI-KUDETA BOT APIS (100% SERVER-AUTHORITATIVE) =================
app.get('/api/groups', requireAuth, (req: AuthedRequest, res) => {
  const myId = req.user!.id;
  const groups = Object.values(store.groups).filter((g) => g.members.includes(myId));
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
    const text = cleanText(body.text, 240);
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

// Server-authoritative Group Bot Command Runner (.MENU, .BRAT, .DARKTP, .HO, .AD)
app.post('/api/groups/:groupId/bot-command', requireAuth, (req: AuthedRequest, res) => {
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
          sendCheck.reason === 'muted'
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

  const incoming = store.inboxes[myId] || [];
  if (incoming.length > 0) {
    delete store.inboxes[myId];
    persistStore();
  }

  const typingPeers = getActiveTypingSenders(myId);
  const myGroups = Object.values(store.groups).filter((g) => g.members.includes(myId));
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
  const limit = ROLE_LIMITS[user.role] ?? 150;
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
    new Set([model, 'gemini-3.5-flash-lite', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'])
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
