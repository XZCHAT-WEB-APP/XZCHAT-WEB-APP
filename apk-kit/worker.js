/**
 * XZChat Cloudflare Worker Backend — Full Parity with server.ts
 * Zero hardcoded secrets.
 *
 * Bind KV Namespace in Cloudflare Dashboard -> Settings -> Bindings:
 * - LIMIT_KV
 *
 * Optional Secrets in Cloudflare Dashboard -> Settings -> Variables and Secrets:
 * - GEMINI_API_KEY       (Primary Gemini API Key for XZURE AI)
 * - GEMINI_API_KEY_2     (Optional failover Gemini API Key)
 * - SESSION_SECRET       (Recommended random secret; auto-persisted in LIMIT_KV if omitted)
 * - APP_SECRET           (Alternative fallback secret if SESSION_SECRET is omitted)
 * - GOOGLE_CLIENT_ID     (Optional Google OAuth Web Client ID)
 * - TURNSTILE_SECRET_KEY (Optional Cloudflare Turnstile secret key)
 * - TEAM_OWNER_EMAILS    (Optional comma-separated Google emails for primary team role)
 * - TEAM_KANAN_EMAILS    (Optional comma-separated Google emails for secondary team role)
 * - TEAM_KIRI_EMAILS     (Optional comma-separated Google emails for tertiary team role)
 * - PORTAL_PASSCODE      (Required secret passcode to unlock Team Portal step 1)
 * - TEAM_OWNER_PASSCODE  (Required Team Portal passcode for primary team account)
 * - TEAM_KANAN_PASSCODE  (Required Team Portal passcode for secondary team account)
 * - TEAM_KIRI_PASSCODE   (Required Team Portal passcode for tertiary team account)
 * - ALLOWED_ORIGINS      (Optional comma-separated origins, e.g. https://xzchat.pages.dev)
 */

const ROLE_LIMITS = {
  OWNER: -1, // Unlimited
  TANGAN_KANAN: 300,
  TANGAN_KIRI: 300,
  MEMBER: 30,
};

const ROLE_LABELS = {
  OWNER: 'OWNER',
  TANGAN_KANAN: 'TANGAN KANAN',
  TANGAN_KIRI: 'TANGAN KIRI',
  MEMBER: 'Member',
};

const TEAM_META = {
  '1': { name: 'XZURE', role: 'OWNER', roleLabel: 'OWNER' },
  '2': { name: 'BLUE', role: 'TANGAN_KANAN', roleLabel: 'TANGAN KANAN' },
  '3': { name: 'RED', role: 'TANGAN_KIRI', roleLabel: 'TANGAN KIRI' },
};

const AI_MODELS = [
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite', desc: 'Cepat & cerdas untuk chat harian' },
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', desc: 'Analisis mendalam & visual gambar' },
  { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash Lite', desc: 'Ringan & hemat kuota' },
];

const WHATSAPP_CHANNEL_URL = 'https://whatsapp.com/channel/0029Vb9G6D71yT2AUCr8ey2c';
const OFFICIAL_GROUP_ID = 'grp_xz_official';
const OFFICIAL_GROUP_NAME = 'XZ OFFICIAL';
const MAX_MEDIA_RELAY_BYTES = 300 * 1024 * 1024;
const MEDIA_CHUNK_BYTES = 4 * 1024 * 1024;
const MIN_MEDIA_CHUNK_BYTES = 64 * 1024;
const MAX_MEDIA_CHUNK_BYTES = 6 * 1024 * 1024;
const MEDIA_CHUNK_CHARS = 512 * 1024;
const MEDIA_TTL_SEC = 7 * 86400;
const MEDIA_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
const SAFE_INLINE_MIME_PREFIXES = ['image/', 'video/', 'audio/'];
const BLOCKED_MEDIA_MIMES = new Set([
  'image/svg+xml',
  'text/html',
  'application/xhtml+xml',
  'application/javascript',
  'text/javascript',
]);
const SYSTEM_BOT_ID = '0';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const ID_PATTERN = /^([123]|\d{6}|\d{8})$/;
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
const ALLOWED_P2P_TYPES = new Set(['new', 'edit', 'delete', 'vote', 'group_deleted', 'group_cleared', 'call_signal']);

const AVATAR_FRAME_RULES = {
  none: 'all',
  royal_gold: 'OWNER',
  elite_blue: 'TEAM_HAND',
  elite_red: 'TEAM_HAND',
  cyber_cyan: 'all',
  emerald_aura: 'all',
  solar_phoenix: 'all',
  frost_crystal: 'all',
  sakura_bloom: 'all',
  obsidian_neon: 'all',
  ocean_wave: 'all',
  amber_rune: 'all',
  silver_wing: 'all',
  aurora_prism: 'all',
  crimson_blade: 'all',
  rose_quartz: 'all',
  violet_velvet: 'all',
};

const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
const isHiddenTeamId = (id) => id === '1' || id === '2' || id === '3';

function safeJsonParse(raw, fallback) {
  if (raw === null || raw === undefined || raw === '') return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed === null || parsed === undefined ? fallback : parsed;
  } catch {
    return fallback;
  }
}

function isKvLimitError(err) {
  const msg = String(err?.message || err || '').toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('too many requests') ||
    msg.includes('too many writes') ||
    msg.includes('limit exceeded') ||
    msg.includes('quota') ||
    msg.includes('rate limit')
  );
}

const memRateMap = new Map();
const memLockMap = new Map();
const memTypingMap = new Map();
const memRelayMap = new Map();
const memRelayOverflowAt = new Map();
const memRelayLastSweepAt = new Map();
const memCallMap = new Map();
const memCallOverflowAt = new Map();
const memCallLastSweepAt = new Map();
let cachedSigningSecret = '';

function pruneMapIfLarge(map, maxEntries, now) {
  if (map.size <= maxEntries) return;
  for (const [k, v] of map) {
    if (typeof v === 'object' && v && v.exp <= now) {
      map.delete(k);
    } else if (typeof v === 'number' && v <= now) {
      map.delete(k);
    }
  }
  if (map.size > maxEntries) {
    const excess = map.size - maxEntries;
    let i = 0;
    for (const k of map.keys()) {
      map.delete(k);
      if (++i >= excess) break;
    }
  }
}

function checkMemRateLimit(key, maxPerMin) {
  const now = Date.now();
  pruneMapIfLarge(memRateMap, 2500, now);
  const bucket = Math.floor(now / 60000);
  const mk = `${key}:${bucket}`;
  const cur = memRateMap.get(mk);
  const count = cur && cur.exp > now ? cur.count : 0;
  if (count >= maxPerMin) return false;
  memRateMap.set(mk, { count: count + 1, exp: (bucket + 2) * 60000 });
  return true;
}

async function kvPutSafe(kv, key, value, options) {
  try {
    await kv.put(key, value, options);
    return true;
  } catch (err) {
    if (isKvLimitError(err)) return false;
    return false;
  }
}

async function kvDeleteSafe(kv, key) {
  try {
    await kv.delete(key);
    return true;
  } catch {
    return false;
  }
}
function isUserBanned(u) {
  if (!u || !u.banUntil) return false;
  if (u.banUntil === -1) return true;
  return u.banUntil > Date.now();
}
function buildBanInfo(u) {
  const permanent = u.banUntil === -1;
  return {
    permanent,
    banUntil: typeof u.banUntil === 'number' ? u.banUntil : -1,
    banReason: u.banReason || 'Melanggar Ketentuan Layanan XZChat.',
    bannedAt: typeof u.bannedAt === 'number' ? u.bannedAt : Date.now(),
  };
}
function formatBanError(u) {
  const reasonPart = u.banReason ? ` Alasan: ${u.banReason}` : '';
  if (u.banUntil === -1) return `Akun ini tidak bisa menggunakan XZChat (ban permanen).${reasonPart}`;
  const untilStr = u.banUntil ? new Date(u.banUntil).toLocaleString('id-ID') : '';
  return `Akun dalam peninjauan sementara hingga ${untilStr}.${reasonPart}`;
}

function canUseAvatarFrame(role, frameId) {
  const rule = AVATAR_FRAME_RULES[frameId || 'none'];
  if (!rule) return false;
  if (rule === 'all') return true;
  if (rule === 'OWNER') return role === 'OWNER';
  if (rule === 'TEAM_HAND') return role === 'TANGAN_KANAN' || role === 'TANGAN_KIRI';
  return false;
}

function getDefaultAvatarFrame(role) {
  if (role === 'OWNER') return 'royal_gold';
  if (role === 'TANGAN_KANAN') return 'elite_blue';
  if (role === 'TANGAN_KIRI') return 'elite_red';
  return 'none';
}

function resolveEffectiveAvatarFrame(role, chosen) {
  if (chosen && canUseAvatarFrame(role, chosen)) return chosen;
  return getDefaultAvatarFrame(role);
}

function sanitizePollPayload(raw) {
  if (!raw || typeof raw !== 'object') return undefined;
  const opts = Array.isArray(raw.opts)
    ? raw.opts
        .slice(0, 6)
        .map((o) => cleanText(o, 80))
        .filter(Boolean)
    : [];
  const sel = Array.isArray(raw.sel)
    ? raw.sel.filter((i) => typeof i === 'number' && Number.isInteger(i) && i >= 0 && i < 6)
    : undefined;
  return { opts, multi: Boolean(raw.multi), sel };
}

function verifySafeMediaMimeBytes(bytes, declaredMime) {
  const clean = sanitizeMediaMime(declaredMime);
  if (clean === 'application/octet-stream') return clean;
  if (!bytes || bytes.length < 12) return 'application/octet-stream';
  const headText = decoder.decode(bytes.subarray(0, 128)).toLowerCase().trimStart();
  if (
    headText.startsWith('<!doctype') ||
    headText.startsWith('<html') ||
    headText.startsWith('<svg') ||
    headText.startsWith('<script') ||
    headText.startsWith('<?xml')
  ) {
    return 'application/octet-stream';
  }
  const b0 = bytes[0];
  const b1 = bytes[1];
  const b2 = bytes[2];
  const b3 = bytes[3];
  const ascii4 = (s) =>
    String.fromCharCode(bytes[s], bytes[s + 1], bytes[s + 2], bytes[s + 3]);
  const isPng = b0 === 0x89 && b1 === 0x50 && b2 === 0x4e && b3 === 0x47;
  const isJpeg = b0 === 0xff && b1 === 0xd8 && b2 === 0xff;
  const isGif = b0 === 0x47 && b1 === 0x49 && b2 === 0x46 && b3 === 0x38;
  const isRiff = b0 === 0x52 && b1 === 0x49 && b2 === 0x46 && b3 === 0x46;
  const isWebp = isRiff && ascii4(8) === 'WEBP';
  const isWav = isRiff && ascii4(8) === 'WAVE';
  const isFtyp = ascii4(4) === 'ftyp';
  const isEbml = b0 === 0x1a && b1 === 0x45 && b2 === 0xdf && b3 === 0xa3;
  const isOgg = b0 === 0x4f && b1 === 0x67 && b2 === 0x67 && b3 === 0x53;
  const isMp3 = (b0 === 0x49 && b1 === 0x44 && b2 === 0x33) || (b0 === 0xff && (b1 & 0xe0) === 0xe0);
  if (clean.startsWith('image/')) {
    return isPng || isJpeg || isGif || isWebp || isFtyp ? clean : 'application/octet-stream';
  }
  if (clean.startsWith('video/')) {
    return isFtyp || isEbml || isOgg ? clean : 'application/octet-stream';
  }
  if (clean.startsWith('audio/')) {
    return isMp3 || isWav || isOgg || isEbml || isFtyp ? clean : 'application/octet-stream';
  }
  return clean;
}

function applySecurityHeaders(response) {
  const headers = new Headers(response.headers);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self), payment=(), usb=()');
  headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  headers.set('X-Permitted-Cross-Domain-Policies', 'none');
  headers.set('X-Download-Options', 'noopen');
  headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  headers.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  headers.set(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' https://accounts.google.com https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' blob: data: https://lh3.googleusercontent.com https://*.googleusercontent.com; media-src 'self' blob: data:; connect-src 'self' https://accounts.google.com https://oauth2.googleapis.com https://challenges.cloudflare.com; frame-src 'self' https://accounts.google.com https://challenges.cloudflare.com https://www.openstreetmap.org; frame-ancestors 'self' https://aistudio.google.com https://*.google.com; base-uri 'self'; form-action 'self'; object-src 'none'; upgrade-insecure-requests"
  );
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function b64UrlEncode(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function b64UrlDecode(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function bytesToHex(bytes) {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function timingSafeEqualStr(a, b) {
  const ab = encoder.encode(String(a || ''));
  const bb = encoder.encode(String(b || ''));
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

async function hmacSha256Hex(secret, message) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return bytesToHex(new Uint8Array(sig));
}

async function timingSafeEqualSecret(secret, a, b) {
  const ah = await hmacSha256Hex(secret, String(a || ''));
  const bh = await hmacSha256Hex(secret, String(b || ''));
  return timingSafeEqualStr(ah, bh);
}

async function isKvAuthLockedOut(kv, scope, ip, ident = '') {
  const now = Date.now();
  const key = `lock_${scope}_${ip}_${String(ident || '').toLowerCase()}`;
  const mem = memLockMap.get(key);
  if (mem && mem.exp > now && mem.count >= 5) return true;
  try {
    const raw = await kv.get(key);
    return parseInt(raw || '0', 10) >= 5;
  } catch {
    return false;
  }
}

async function recordKvAuthFailure(kv, scope, ip, ident = '') {
  const now = Date.now();
  pruneMapIfLarge(memLockMap, 2000, now);
  const key = `lock_${scope}_${ip}_${String(ident || '').toLowerCase()}`;
  const mem = memLockMap.get(key);
  const memCount = mem && mem.exp > now ? mem.count : 0;
  let kvCount = 0;
  try {
    kvCount = parseInt((await kv.get(key)) || '0', 10);
  } catch {
    kvCount = 0;
  }
  const nextCount = Math.max(memCount, kvCount) + 1;
  memLockMap.set(key, { count: nextCount, exp: now + 300_000 });
  await kvPutSafe(kv, key, String(nextCount), { expirationTtl: 300 });
}

async function clearKvAuthFailures(kv, scope, ip, ident = '') {
  const key = `lock_${scope}_${ip}_${String(ident || '').toLowerCase()}`;
  memLockMap.delete(key);
  await kvDeleteSafe(kv, key);
}

async function signToken(secret, payload) {
  const encoded = b64UrlEncode(encoder.encode(JSON.stringify(payload)));
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(encoded)));
  return `${encoded}.${b64UrlEncode(sig)}`;
}

async function verifyToken(secret, token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const expectedBytes = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, encoder.encode(encoded))
  );
  const expected = b64UrlEncode(expectedBytes);
  if (!timingSafeEqualStr(sig, expected)) return null;
  try {
    return JSON.parse(decoder.decode(b64UrlDecode(encoded)));
  } catch {
    return null;
  }
}

async function hashPassword(password, saltHex) {
  const salt = saltHex ? hexToBytes(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const baseKey = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
    baseKey,
    256
  );
  return { hash: bytesToHex(new Uint8Array(bits)), salt: bytesToHex(salt) };
}

async function verifyPassword(password, expectedHash, saltHex) {
  if (!expectedHash || !saltHex) return false;
  const { hash } = await hashPassword(password, saltHex);
  return timingSafeEqualStr(hash, expectedHash);
}

async function getSigningSecret(env) {
  const configured = String(env.SESSION_SECRET || env.APP_SECRET || '').trim();
  if (configured.length >= 16) return configured;
  if (cachedSigningSecret && cachedSigningSecret.length >= 32) return cachedSigningSecret;
  const existing = await env.LIMIT_KV.get('sys_session_secret').catch(() => null);
  if (existing && existing.length >= 32) {
    cachedSigningSecret = existing;
    return existing;
  }
  const fresh = bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
  const saved = await kvPutSafe(env.LIMIT_KV, 'sys_session_secret', fresh);
  if (!saved) {
    const reread = await env.LIMIT_KV.get('sys_session_secret').catch(() => null);
    if (reread && reread.length >= 32) {
      cachedSigningSecret = reread;
      return reread;
    }
  }
  cachedSigningSecret = fresh;
  return fresh;
}

function todayKey() {
  const wib = new Date(Date.now() + 7 * 60 * 60 * 1000);
  return wib.toISOString().slice(0, 10);
}

function cleanText(raw, maxLen) {
  return String(raw || '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

function isGroupId(id) {
  return typeof id === 'string' && id.startsWith('grp_');
}

function isValidUserId(id) {
  return ID_PATTERN.test(String(id || '').trim());
}

function validateContactSearchId(rawId, myId) {
  const targetId = String(rawId || '').replace(/\s+/g, '');
  if (!ID_PATTERN.test(targetId)) {
    return { ok: false, error: 'Masukkan angka ID pengguna yang valid.' };
  }
  if (targetId === myId) {
    return { ok: false, error: 'Itu ID kamu sendiri. Masukkan ID pengguna lain.' };
  }
  return { ok: true, targetId };
}

function parseEmailList(raw) {
  return String(raw || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

function roleForGoogleEmail(env, email) {
  const normalized = String(email || '').trim().toLowerCase();
  if (parseEmailList(env.TEAM_OWNER_EMAILS).includes(normalized)) {
    return { role: 'OWNER', fixedId: '1' };
  }
  if (parseEmailList(env.TEAM_KANAN_EMAILS).includes(normalized)) {
    return { role: 'TANGAN_KANAN', fixedId: '2' };
  }
  if (parseEmailList(env.TEAM_KIRI_EMAILS).includes(normalized)) {
    return { role: 'TANGAN_KIRI', fixedId: '3' };
  }
  return { role: 'MEMBER' };
}

function getPortalPasscode(env) {
  return String(env.PORTAL_PASSCODE || '').trim();
}

function getTeamLoginNames(env) {
  return {
    '1': String(env.OWNER_USERNAME || 'XZURE').trim().toUpperCase(),
    '2': String(env.KANAN_USERNAME || 'BLUE').trim().toUpperCase(),
    '3': String(env.KIRI_USERNAME || 'RED').trim().toUpperCase(),
  };
}

function getTeamEnvPasscode(env, id) {
  if (id === '1') return String(env.TEAM_OWNER_PASSCODE || '').trim();
  if (id === '2') return String(env.TEAM_KANAN_PASSCODE || '').trim();
  if (id === '3') return String(env.TEAM_KIRI_PASSCODE || '').trim();
  return '';
}

function sanitizeRelayEnvelope(raw) {
  if (!raw || typeof raw !== 'object') return undefined;
  if (Number(raw.v) !== 2) return undefined;
  if (typeof raw.iv !== 'string' || raw.iv.length < 12 || raw.iv.length > 32 || !B64_PATTERN.test(raw.iv)) {
    return undefined;
  }
  if (typeof raw.ct !== 'string' || raw.ct.length < 24 || raw.ct.length > 16000 || !B64_PATTERN.test(raw.ct)) {
    return undefined;
  }
  return { v: 2, iv: raw.iv, ct: raw.ct };
}

function sanitizeMessageKind(raw) {
  return typeof raw === 'string' && ALLOWED_MESSAGE_KINDS.has(raw) ? raw : 'text';
}

function sanitizeP2pType(raw) {
  return typeof raw === 'string' && ALLOWED_P2P_TYPES.has(raw) ? raw : 'new';
}

function canSendInGroup({ userId, userRole, group }) {
  const isOfficial = Boolean(group.isOfficial || group.groupId === OFFICIAL_GROUP_ID);
  if (isOfficial) {
    if (userRole === 'OWNER' || userRole === 'TANGAN_KANAN' || userRole === 'TANGAN_KIRI') {
      return { allowed: true };
    }
    return { allowed: false, reason: 'official_only' };
  }
  const isPrivileged =
    userId === group.ownerId || userRole === 'OWNER' || (group.admins || []).includes(userId);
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

function sanitizeMediaMime(raw) {
  const mime = String(raw || 'application/octet-stream').split(';')[0].trim().toLowerCase();
  if (!mime || BLOCKED_MEDIA_MIMES.has(mime) || !/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(mime)) {
    return 'application/octet-stream';
  }
  return mime;
}

function sanitizeStickerMeta(raw) {
  if (!raw || typeof raw !== 'object') return undefined;
  const mime = typeof raw.mime === 'string' ? cleanText(raw.mime, 64) : 'image/png';
  return {
    vid: Boolean(raw.vid),
    snd: Boolean(raw.snd),
    mime: BLOCKED_MEDIA_MIMES.has(mime.toLowerCase()) ? 'image/png' : mime,
    amime: typeof raw.amime === 'string' ? cleanText(raw.amime, 64) : undefined,
    asize: typeof raw.asize === 'number' && Number.isFinite(raw.asize) && raw.asize >= 0 ? Math.min(raw.asize, MAX_MEDIA_RELAY_BYTES) : undefined,
    mediaId: typeof raw.mediaId === 'string' && MEDIA_ID_PATTERN.test(raw.mediaId) ? raw.mediaId : undefined,
    loop: false,
  };
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function parseBotTargetList(rawArg) {
  const cleaned = String(rawArg || '').trim();
  if (!cleaned) return null;
  if (/^all$/i.test(cleaned)) return 'all';
  const normalized = cleaned.replace(/\bid\s*/gi, ' ').trim();
  if (!normalized) return null;
  const parts = normalized.split(/[\s,;]+/).filter(Boolean);
  if (parts.length === 0) return null;
  const ids = [];
  for (const part of parts) {
    if (!/^\d{1,8}$/.test(part)) return null;
    if (!ids.includes(part)) ids.push(part);
    if (ids.length >= 25) break;
  }
  return ids.length > 0 ? ids : null;
}

function parseGroupBotCommand(rawText) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed.startsWith('.')) return null;
  const upper = trimmed.toUpperCase();
  if (upper === '.MENU' || upper === '.HELP') return { cmd: 'menu' };
  const bratMatch = trimmed.match(/^\.brat\s+(.+)$/is);
  if (bratMatch) return { cmd: 'brat', text: bratMatch[1].trim().slice(0, 120) };
  const darktpMatch = trimmed.match(/^\.darktp\s+(.+)$/is);
  if (darktpMatch) return { cmd: 'darktp', text: darktpMatch[1].trim().slice(0, 240) };
  if (/^\.rgb(?:\s+gb|\s+grub|\s+grup)?$/i.test(trimmed)) return { cmd: 'rgb' };
  if (/^\.rac(?:\s+all|\s+gb|\s+chat)?$/i.test(trimmed)) return { cmd: 'rac' };
  const multiMatch = trimmed.match(/^\.(ho|ad|adm|radm|ooa|uooa)\s+(.+)$/i);
  if (multiMatch) {
    const cmd = multiMatch[1].toLowerCase();
    const target = parseBotTargetList(multiMatch[2]);
    if (!target) return null;
    return { cmd, target };
  }
  return null;
}

function buildBotMenuText(lang, botAllowAll) {
  if (lang === 'en') {
    return (
      `🤖 [BOT MENU — BOT ID 0]\n` +
      `Bot Access: ${botAllowAll ? 'All Members (.MENU/.BRAT/.DARKTP)' : 'Owner & Admin Only'}\n` +
      `Tip: You can stack IDs (e.g. ID 3 ID 2) or use ALL.\n\n` +
      `1. .BRAT <text>\n   Create a plain white PNG sticker.\n   Example: .BRAT HELLO\n\n` +
      `2. .DARKTP <text>\n   Post an announcement & pin it automatically.\n   Example: .DARKTP HELLO EVERYONE\n\n` +
      `3. .HO ID <id...> / .HO ALL (Owner/Admin)\n   Kick one, stacked IDs, or ALL members (Anti-Coup active).\n   Example: .HO ID 3 ID 2 · .HO ALL\n\n` +
      `4. .AD ID <id...> / .AD ALL (Owner/Admin)\n   Add ID(s) or ALL saved contacts to this group.\n   Example: .AD ID 3 ID 2 · .AD ALL\n\n` +
      `5. .ADM ID <id...> / .ADM ALL (Owner/Admin)\n   Promote ID(s) or ALL members to Admin.\n   Example: .ADM ID 3 ID 2 · .ADM ALL\n\n` +
      `6. .RADM ID <id...> / .RADM ALL (Owner / Anti-Coup)\n   Remove Admin back to Member.\n   Example: .RADM ID 3 ID 2 · .RADM ALL\n\n` +
      `7. .RGB GB (Owner Only)\n   Delete this group permanently.\n   Example: .RGB GB\n\n` +
      `8. .OOA ALL / .OOA ID <id...> (Owner/Admin)\n   Lock chat to Owner & Admin, or mute ID(s).\n   Example: .OOA ALL · .OOA ID 3 ID 2\n\n` +
      `9. .UOOA ALL / .UOOA ID <id...> (Owner/Admin)\n   Unlock chat for everyone or allow/unmute ID(s).\n   Example: .UOOA ALL · .UOOA ID 3 ID 2\n\n` +
      `10. .RAC (Owner/Admin)\n   Permanently clear ALL messages in this group for everyone.\n   Example: .RAC`
    );
  }
  return (
    `🤖 [MENU BOT PENJAGA GRUP — ID 0]\n` +
    `Akses Bot: ${botAllowAll ? 'Semua Anggota (.MENU/.BRAT/.DARKTP)' : 'Khusus Owner & Admin'}\n` +
    `Tips: Bisa tumpuk ID (contoh: ID 3 ID 2) atau pakai ALL.\n\n` +
    `1. .BRAT <teks>\n   Buat stiker PNG putih polos otomatis.\n   Contoh: .BRAT HELLO\n\n` +
    `2. .DARKTP <teks>\n   Buat pengumuman & langsung di-pin!\n   Contoh: .DARKTP HALO SEMUA\n\n` +
    `3. .HO ID <id...> / .HO ALL (Owner/Admin)\n   Hapus & keluarkan 1, banyak ID, atau ALL (Anti-Kudeta aktif).\n   Contoh: .HO ID 3 ID 2 · .HO ALL\n\n` +
    `4. .AD ID <id...> / .AD ALL (Owner/Admin)\n   Tambahkan ID atau ALL kontak tersimpan ke grup.\n   Contoh: .AD ID 3 ID 2 · .AD ALL\n\n` +
    `5. .ADM ID <id...> / .ADM ALL (Owner/Admin)\n   Angkat ID atau ALL anggota menjadi Admin grup.\n   Contoh: .ADM ID 3 ID 2 · .ADM ALL\n\n` +
    `6. .RADM ID <id...> / .RADM ALL (Owner / Anti-Kudeta)\n   Cabut jabatan Admin menjadi Member biasa.\n   Contoh: .RADM ID 3 ID 2 · .RADM ALL\n\n` +
    `7. .RGB GB (Khusus Owner)\n   Hapus grup ini secara permanen.\n   Contoh: .RGB GB\n\n` +
    `8. .OOA ALL / .OOA ID <id...> (Owner/Admin)\n   Kunci chat (hanya Owner & Admin) atau bisukan ID.\n   Contoh: .OOA ALL · .OOA ID 3 ID 2\n\n` +
    `9. .UOOA ALL / .UOOA ID <id...> (Owner/Admin)\n   Buka kunci chat semua orang atau izinkan ID.\n   Contoh: .UOOA ALL · .UOOA ID 3 ID 2\n\n` +
    `10. .RAC (Owner/Admin)\n   Hapus semua chat di grup ini secara permanen untuk semua orang.\n   Contoh: .RAC`
  );
}

function evaluateAntiCoup(input) {
  const { action, actorId, actorGlobalRole, targetId, ownerId, admins, members, botEnabled, antiKudeta } = input;
  const actorIsOwner = actorId === ownerId || actorGlobalRole === 'OWNER';
  const targetIsOwner = targetId === ownerId;
  const targetIsAdmin = (admins || []).includes(targetId) || targetIsOwner;

  if (!actorIsOwner && targetIsOwner) {
    if (botEnabled && antiKudeta) {
      return {
        outcome: 'coup_blocked',
        nextAdmins: admins.filter((id) => id !== actorId),
        nextMembers: members,
        actorDemoted: true,
      };
    }
    return { outcome: 'forbidden', nextAdmins: admins, nextMembers: members, actorDemoted: false };
  }

  if (!actorIsOwner && targetIsAdmin && botEnabled && antiKudeta) {
    return {
      outcome: 'coup_blocked',
      nextAdmins: admins.filter((id) => id !== actorId),
      nextMembers: members,
      actorDemoted: true,
    };
  }

  if (action === 'demote') {
    return {
      outcome: 'allowed',
      nextAdmins: admins.filter((id) => id !== targetId),
      nextMembers: members,
      actorDemoted: false,
    };
  }
  return {
    outcome: 'allowed',
    nextAdmins: admins.filter((id) => id !== targetId),
    nextMembers: members.filter((id) => id !== targetId),
    actorDemoted: false,
  };
}

function generateCaptchaSvg(code) {
  const width = 188;
  const height = 56;
  const colors = ['#043b2c', '#0b4a6e', '#065f46', '#1e3a5f', '#0f4c5c'];
  let lines = '';
  for (let i = 0; i < 6; i++) {
    const r = crypto.getRandomValues(new Uint8Array(5));
    const x1 = r[0] % width;
    const y1 = 4 + (r[1] % (height - 8));
    const x2 = r[2] % width;
    const y2 = 4 + (r[3] % (height - 8));
    const op = (0.18 + (r[4] % 18) / 100).toFixed(2);
    lines += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#0a8a62" stroke-opacity="${op}" stroke-width="1.6"/>`;
  }
  let chars = '';
  for (let i = 0; i < code.length; i++) {
    const r = crypto.getRandomValues(new Uint8Array(4));
    const x = 24 + i * 31 + ((r[0] % 7) - 3);
    const y = 37 + ((r[1] % 11) - 5);
    const rot = (r[2] % 37) - 18;
    const fill = colors[r[3] % colors.length];
    chars += `<text x="${x}" y="${y}" font-family="JetBrains Mono,monospace" font-size="25" font-weight="800" fill="${fill}" transform="rotate(${rot} ${x} ${y})">${code[i]}</text>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Kode verifikasi keamanan"><rect width="188" height="56" rx="12" fill="#edf8f6"/>${lines}${chars}</svg>`;
}

async function verifyCaptchaPayload(request, env, secret, body) {
  const ip = request.headers.get('CF-Connecting-IP') || '';
  const turnstileSecret = String(env.TURNSTILE_SECRET_KEY || '').trim();
  const cfToken = typeof body.cfToken === 'string' ? body.cfToken.trim() : '';

  if (turnstileSecret && cfToken) {
    try {
      const form = new URLSearchParams();
      form.set('secret', turnstileSecret);
      form.set('response', cfToken);
      if (ip) form.set('remoteip', ip);
      const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
      });
      const outcome = await res.json();
      if (outcome.success) return { ok: true };
      return { ok: false, error: 'Verifikasi Turnstile gagal. Silakan ulangi.' };
    } catch {
      return { ok: false, error: 'Gagal menghubungi server verifikasi Turnstile.' };
    }
  }

  const captchaToken = typeof body.captchaToken === 'string' ? body.captchaToken.trim() : '';
  const captchaAnswer = typeof body.captchaAnswer === 'string' ? body.captchaAnswer.trim().toUpperCase() : '';
  if (!captchaToken || !captchaAnswer) {
    return { ok: false, error: 'Selesaikan verifikasi CAPTCHA terlebih dahulu.' };
  }
  const parsed = await verifyToken(secret, captchaToken);
  if (!parsed || parsed.exp < Date.now()) {
    return { ok: false, error: 'Kode CAPTCHA sudah kedaluwarsa. Muat ulang kode.' };
  }
  const used = await env.LIMIT_KV.get(`capused_${parsed.nonce}`);
  if (used) {
    return { ok: false, error: 'Kode CAPTCHA sudah dipakai. Muat ulang kode baru.' };
  }
  const expectedHash = await hmacSha256Hex(secret, `${parsed.nonce}:${captchaAnswer}`);
  if (!timingSafeEqualStr(expectedHash, parsed.hash)) {
    return { ok: false, error: 'Kode CAPTCHA tidak sesuai. Silakan coba lagi.' };
  }
  await kvPutSafe(env.LIMIT_KV, `capused_${parsed.nonce}`, '1', { expirationTtl: 600 });
  return { ok: true };
}

async function getUser(kv, id) {
  const raw = await kv.get(`usr_${id}`).catch(() => null);
  if (raw) {
    const parsed = safeJsonParse(raw, null);
    if (parsed && typeof parsed === 'object' && parsed.id) return parsed;
  }
  const meta = TEAM_META[id];
  if (meta) {
    const teamUser = {
      id,
      username: meta.name,
      usernameLower: meta.name.toLowerCase(),
      displayName: meta.name,
      role: meta.role,
      provider: 'team',
      createdAt: Date.now(),
      lastLoginAt: 0,
    };
    await kvPutSafe(kv, `usr_${id}`, JSON.stringify(teamUser));
    await kvPutSafe(kv, `uname_${meta.name.toLowerCase()}`, id);
    return teamUser;
  }
  return null;
}

async function serializeUser(kv, u) {
  const today = todayKey();
  const limit = ROLE_LIMITS[u.role] ?? 30;
  const unlimited = u.role === 'OWNER' || limit === -1;
  const used = parseInt((await kv.get(`quota_usr_${u.id}_${today}`)) || '0', 10);
  const banned = isUserBanned(u);
  return {
    id: u.id,
    name: u.displayName || u.name || u.username,
    email: u.email,
    picture: u.picture,
    avatarFrame: resolveEffectiveAvatarFrame(u.role, u.avatarFrame),
    role: u.role,
    roleLabel: ROLE_LABELS[u.role] || 'Member',
    dailyLimit: unlimited ? -1 : limit,
    usedToday: used,
    remainingToday: unlimited ? -1 : Math.max(0, limit - used),
    isUnlimited: unlimited,
    provider: u.provider || 'local',
    blockedIds: Array.isArray(u.blockedIds) ? u.blockedIds : [],
    banUntil: banned ? u.banUntil : null,
    banReason: banned ? u.banReason : undefined,
    bannedAt: banned ? (u.bannedAt ?? null) : null,
  };
}

async function getUserGroupIds(kv, userId) {
  const raw = await kv.get(`ugrps_${userId}`).catch(() => null);
  const parsed = safeJsonParse(raw, []);
  return Array.isArray(parsed) ? parsed : [];
}

async function addGroupToUser(kv, userId, groupId) {
  const ids = await getUserGroupIds(kv, userId);
  if (!ids.includes(groupId)) {
    ids.push(groupId);
    await kvPutSafe(kv, `ugrps_${userId}`, JSON.stringify(ids));
  }
}

async function removeGroupFromUser(kv, userId, groupId) {
  const ids = await getUserGroupIds(kv, userId);
  const next = ids.filter((id) => id !== groupId);
  await kvPutSafe(kv, `ugrps_${userId}`, JSON.stringify(next));
}

let memOfficialGrpWriteAt = 0;

async function ensureOfficialGroupKv(kv, enrollUserId = '') {
  const raw = await kv.get(`grp_${OFFICIAL_GROUP_ID}`).catch(() => null);
  let changed = false;
  let grp = safeJsonParse(raw, null);
  if (!grp || typeof grp !== 'object') {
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
    changed = true;
  } else {
    if (!Array.isArray(grp.admins)) { grp.admins = ['1', '2', '3']; changed = true; }
    if (!Array.isArray(grp.members)) { grp.members = ['1', '2', '3']; changed = true; }
    if (!Array.isArray(grp.mutedIds)) { grp.mutedIds = []; changed = true; }
    if (!Array.isArray(grp.allowedIds)) { grp.allowedIds = []; changed = true; }
    if (!grp.isOfficial) { grp.isOfficial = true; changed = true; }
    if (!grp.onlyAdminChat) { grp.onlyAdminChat = true; changed = true; }
    if (grp.name !== OFFICIAL_GROUP_NAME) { grp.name = OFFICIAL_GROUP_NAME; changed = true; }
    for (const tid of ['1', '2', '3']) {
      if (!grp.admins.includes(tid)) { grp.admins.push(tid); changed = true; }
      if (!grp.members.includes(tid)) { grp.members.push(tid); changed = true; }
    }
  }
  if (enrollUserId && enrollUserId !== SYSTEM_BOT_ID && isValidUserId(enrollUserId)) {
    if (!grp.members.includes(enrollUserId)) {
      grp.members.push(enrollUserId);
      changed = true;
    }
    await addGroupToUser(kv, enrollUserId, OFFICIAL_GROUP_ID);
  }
  if (changed) {
    const now = Date.now();
    // Avoid hammering grp_xz_official on every sync poll when KV 1-write/sec/key is busy
    if (now - memOfficialGrpWriteAt >= 15_000) {
      memOfficialGrpWriteAt = now;
      const ok = await kvPutSafe(kv, `grp_${OFFICIAL_GROUP_ID}`, JSON.stringify(grp));
      if (!ok) {
        // Keep retry window short-throttled (still far under 1,000 writes/day)
        memOfficialGrpWriteAt = now - 5_000;
      }
    }
  }
  return grp;
}

async function getGroupsForUser(kv, userId) {
  await ensureOfficialGroupKv(kv, userId);
  const ids = await getUserGroupIds(kv, userId);
  const groups = [];
  for (const gid of ids) {
    const raw = await kv.get(`grp_${gid}`).catch(() => null);
    if (!raw) continue;
    const grp = safeJsonParse(raw, null);
    if (grp && Array.isArray(grp.members) && grp.members.includes(userId)) {
      groups.push(grp);
    }
  }
  groups.sort((a, b) => (a.isOfficial ? -1 : b.isOfficial ? 1 : (b.createdAt || 0) - (a.createdAt || 0)));
  return groups;
}

function pushMemQueue(map, recipientId, event, maxItems = 120) {
  let list = map.get(recipientId);
  if (!list) {
    list = [];
    map.set(recipientId, list);
  }
  const idKey = event?.msgId;
  if (!idKey || !list.some((x) => x && x.msgId === idKey)) {
    list.push(event);
    if (list.length > maxItems) list.splice(0, list.length - maxItems);
  }
  if (map.size > 2000) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
}

function takeMemQueue(map, recipientId) {
  const list = map.get(recipientId);
  if (!list || list.length === 0) return [];
  map.delete(recipientId);
  return list;
}

async function writeRelayEventKv(kv, recipientId, event) {
  const now = event.at || Date.now();
  const normalized = { ...event, at: now };
  // 1. Hot in-isolate queue guarantees 0ms instant delivery on the same Worker PoP.
  pushMemQueue(memRelayMap, recipientId, normalized, 150);

  // 2. Direct single-key mailbox (uses kv.get, NOT kv.list — 100k free reads/day, no list() lag!).
  const boxKey = `relay_m_${recipientId}`;
  const existingParsed = safeJsonParse(await kv.get(boxKey).catch(() => null), []);
  const queue = Array.isArray(existingParsed) ? [...existingParsed] : [];
  // Merge any pending hot items for this recipient so bursts stay consolidated
  const hotItems = memRelayMap.get(recipientId) || [];
  for (const h of hotItems) {
    if (h && (!h.msgId || !queue.some((q) => q && q.msgId === h.msgId))) {
      queue.push(h);
    }
  }
  if (!normalized.msgId || !queue.some((q) => q && q.msgId === normalized.msgId)) {
    queue.push(normalized);
  }
  const trimmed = queue.slice(-80);
  const savedBox = await kvPutSafe(kv, boxKey, JSON.stringify(trimmed), { expirationTtl: 7 * 86400 });

  // 3. Only if direct mailbox hit KV 1-write/sec/key 429, spill to a unique atomic overflow key.
  if (!savedBox) {
    const ts = String(now).padStart(14, '0');
    const rand = bytesToHex(crypto.getRandomValues(new Uint8Array(4)));
    await kv.put(`msgov_${recipientId}_${ts}_${rand}`, JSON.stringify(normalized), { expirationTtl: 7 * 86400 });
    memRelayOverflowAt.set(recipientId, now + 120_000);
  }
}

async function drainRelayEventsKv(kv, userId) {
  const now = Date.now();
  const hot = takeMemQueue(memRelayMap, userId);

  // Always check direct single-key mailbox (fast kv.get, zero list() quota burn!).
  const [rawBox, rawLegacy] = await Promise.all([
    kv.get(`relay_m_${userId}`).catch(() => null),
    kv.get(`relay_${userId}`).catch(() => null),
  ]);

  const entries = [...hot];
  if (rawBox) {
    const parsedBox = safeJsonParse(rawBox, []);
    if (Array.isArray(parsedBox)) {
      for (const item of parsedBox) {
        if (item) entries.push(item);
      }
    }
    await kvDeleteSafe(kv, `relay_m_${userId}`);
  }
  if (rawLegacy) {
    const parsedLegacy = safeJsonParse(rawLegacy, []);
    if (Array.isArray(parsedLegacy)) {
      for (const item of parsedLegacy) {
        if (item) entries.push(item);
      }
    }
    await kvDeleteSafe(kv, `relay_${userId}`);
  }

  // Only call kv.list() when an overflow was flagged OR as a gentle 25s cross-isolate sweep
  // (reduces Cloudflare KV list() usage by >95% so free tier never hits 1,000 list()/day!).
  const hasOverflowFlag = (memRelayOverflowAt.get(userId) || 0) > now;
  const lastSweep = memRelayLastSweepAt.get(userId) || 0;
  if (hasOverflowFlag || now - lastSweep >= 25_000) {
    memRelayLastSweepAt.set(userId, now);
    const [ovListed, legListed] = await Promise.all([
      kv.list({ prefix: `msgov_${userId}_`, limit: 100 }).catch(() => ({ keys: [] })),
      kv.list({ prefix: `msg_${userId}_`, limit: 100 }).catch(() => ({ keys: [] })),
    ]);
    const extraKeys = [
      ...(ovListed.keys || []).map((k) => k.name),
      ...(legListed.keys || []).map((k) => k.name),
    ].sort();
    if (extraKeys.length > 0) {
      const fetched = await Promise.all(
        extraKeys.map(async (k) => {
          const raw = await kv.get(k).catch(() => null);
          return raw ? safeJsonParse(raw, null) : null;
        })
      );
      for (const item of fetched) {
        if (item) entries.push(item);
      }
      await Promise.all(extraKeys.map((k) => kvDeleteSafe(kv, k)));
    }
    if (hasOverflowFlag && (ovListed.keys || []).length === 0) {
      memRelayOverflowAt.delete(userId);
    }
  }

  // Deduplicate by msgId and sort chronologically
  const seen = new Set();
  const deduped = [];
  for (const e of entries) {
    if (!e || typeof e !== 'object') continue;
    const key = e.msgId ? `${e.p2pType || 'new'}:${e.msgId}` : '';
    if (key) {
      if (seen.has(key)) continue;
      seen.add(key);
    }
    deduped.push(e);
  }
  deduped.sort((a, b) => (a.at || 0) - (b.at || 0));
  return deduped;
}

async function broadcastToGroup(kv, grp, event, excludeId = '') {
  const enriched = {
    ...event,
    isGroup: true,
    groupId: grp.groupId,
    groupName: grp.name,
    groupMeta: grp,
  };
  await Promise.all(
    (Array.isArray(grp.members) ? grp.members : [])
      .filter((memberId) => memberId !== event.fromId && (!excludeId || memberId !== excludeId))
      .map((memberId) => writeRelayEventKv(kv, memberId, enriched))
  );
}

async function allocateMemberId(kv) {
  for (let i = 0; i < 30; i++) {
    const rand = crypto.getRandomValues(new Uint32Array(1))[0];
    const id = String(100000 + (rand % 900000));
    if (!(await kv.get(`usr_${id}`))) return id;
  }
  throw new Error('Gagal membuat ID unik.');
}

async function checkKvRateLimit(_kv, key, maxPerMin) {
  // Enforce strictly in-memory per Worker isolate to avoid Cloudflare KV's
  // 1-write/sec/key 429 hard limit and daily free-tier write quota exhaustion.
  return checkMemRateLimit(key, maxPerMin);
}

function corsHeadersFor(request, env, requestOrigin) {
  const origin = request.headers.get('Origin') || '';
  const allowed = String(env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  let allowOrigin = '';
  if (origin) {
    if (requestOrigin && origin === requestOrigin) {
      allowOrigin = origin;
    } else if (allowed.includes(origin)) {
      allowOrigin = origin;
    }
  }

  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With, X-App-Token',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  if (allowOrigin) {
    headers['Access-Control-Allow-Origin'] = allowOrigin;
    headers['Access-Control-Allow-Credentials'] = 'true';
  }
  return headers;
}

function jsonRes(payload, status, cors, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...cors,
      ...extraHeaders,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, private',
      Pragma: 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=(self), payment=(), usb=()',
      'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'X-Permitted-Cross-Domain-Policies': 'none',
      'X-Download-Options': 'noopen',
    },
  });
}

const CALL_ID_PATTERN = /^[A-Za-z0-9_-]{4,64}$/;

async function getMaintenanceInfo(kv) {
  let parsed = null;
  try {
    const raw = await kv.get('sys_maintenance');
    if (raw) parsed = JSON.parse(raw);
  } catch {
    parsed = null;
  }
  const enabled = Boolean(parsed?.enabled);
  const message =
    typeof parsed?.message === 'string' && parsed.message.trim()
      ? parsed.message.trim()
      : 'System sedang maintenance. Tunggu info di saluran WhatsApp resmi.';
  return {
    enabled,
    message,
    updatedAt: typeof parsed?.updatedAt === 'number' ? parsed.updatedAt : null,
    whatsappChannelUrl: WHATSAPP_CHANNEL_URL,
  };
}

function buildIceServersFromEnv(env) {
  const rawUrls = String(env.TURN_URLS || env.VITE_TURN_URLS || '').trim();
  if (!rawUrls) return [];
  const urls = rawUrls
    .split(',')
    .map((u) => u.trim())
    .filter((u) => /^(stun|stuns|turn|turns):/i.test(u));
  if (urls.length === 0) return [];
  const username = String(env.TURN_USERNAME || '').trim();
  const credential = String(env.TURN_CREDENTIAL || '').trim();
  return [
    {
      urls,
      ...(username ? { username } : {}),
      ...(credential ? { credential } : {}),
    },
  ];
}

const CALL_SIG_ORDER = { offer: 0, ringing: 1, answer: 2, ice: 3, reject: 4, hangup: 5 };

async function writeCallSignalKv(kv, recipientId, event) {
  const now = event.at || Date.now();
  const normalized = { ...event, at: now };
  const sigType = normalized?.callSignal?.signalType;
  const serialized = JSON.stringify(normalized);

  // 1. Hot in-isolate queue guarantees 0ms instant delivery for offer/ringing/answer/ice/hangup!
  pushMemQueue(memCallMap, recipientId, normalized, 120);

  // 2. Direct single-key KV mailboxes for ALL signal types (zero kv.list() required for calls!).
  let boxOk = false;
  if (sigType === 'offer') {
    boxOk = await kvPutSafe(kv, `calloffer_box_${recipientId}`, serialized, { expirationTtl: 65 });
  } else if (sigType === 'ringing') {
    boxOk = await kvPutSafe(kv, `callring_box_${recipientId}`, serialized, { expirationTtl: 65 });
    void kvDeleteSafe(kv, `calloffer_box_${normalized.fromId}`);
  } else if (sigType === 'answer') {
    boxOk = await kvPutSafe(kv, `callans_box_${recipientId}`, serialized, { expirationTtl: 65 });
    void kvDeleteSafe(kv, `calloffer_box_${normalized.fromId}`);
  } else if (sigType === 'ice') {
    const iceKey = `callice_box_${recipientId}`;
    const existing = safeJsonParse(await kv.get(iceKey).catch(() => null), []);
    const list = Array.isArray(existing) ? existing.slice(-15) : [];
    list.push(normalized);
    boxOk = await kvPutSafe(kv, iceKey, JSON.stringify(list), { expirationTtl: 65 });
  } else if (sigType === 'hangup' || sigType === 'reject') {
    const [endOk] = await Promise.all([
      kvPutSafe(kv, `callend_box_${recipientId}`, serialized, { expirationTtl: 65 }),
      kvDeleteSafe(kv, `calloffer_box_${recipientId}`),
      kvDeleteSafe(kv, `callans_box_${recipientId}`),
      kvDeleteSafe(kv, `callring_box_${recipientId}`),
      kvDeleteSafe(kv, `callice_box_${recipientId}`),
    ]);
    boxOk = endOk;
  }

  // 3. Only write to overflow atomic callsig_ key if direct mailbox hit KV 1-write/sec/key 429
  if (!boxOk) {
    const ts = String(now).padStart(14, '0');
    const rand = bytesToHex(crypto.getRandomValues(new Uint8Array(4)));
    await kv.put(`callsig_${recipientId}_${ts}_${rand}`, serialized, { expirationTtl: 120 });
    memCallOverflowAt.set(recipientId, now + 90_000);
  }
}

async function drainCallSignalsKv(kv, userId, inCall = false) {
  const now = Date.now();
  const cutoff = now - 90_000;
  const hot = takeMemQueue(memCallMap, userId);

  // Direct single-key mailbox reads (uses kv.get, NOT kv.list — instant & 100k free reads/day!)
  const [offerBoxRaw, ringBoxRaw, ansBoxRaw, iceBoxRaw, endBoxRaw] = await Promise.all([
    kv.get(`calloffer_box_${userId}`).catch(() => null),
    kv.get(`callring_box_${userId}`).catch(() => null),
    kv.get(`callans_box_${userId}`).catch(() => null),
    kv.get(`callice_box_${userId}`).catch(() => null),
    kv.get(`callend_box_${userId}`).catch(() => null),
  ]);

  const entries = [...hot];
  const boxDeletes = [];

  if (offerBoxRaw) {
    const p = safeJsonParse(offerBoxRaw, null);
    if (p && p.callSignal) entries.push(p);
    boxDeletes.push(kvDeleteSafe(kv, `calloffer_box_${userId}`));
  }
  if (ringBoxRaw) {
    const p = safeJsonParse(ringBoxRaw, null);
    if (p && p.callSignal) entries.push(p);
    boxDeletes.push(kvDeleteSafe(kv, `callring_box_${userId}`));
  }
  if (ansBoxRaw) {
    const p = safeJsonParse(ansBoxRaw, null);
    if (p && p.callSignal) entries.push(p);
    boxDeletes.push(kvDeleteSafe(kv, `callans_box_${userId}`));
  }
  if (iceBoxRaw) {
    const arr = safeJsonParse(iceBoxRaw, []);
    if (Array.isArray(arr)) {
      for (const p of arr) {
        if (p && p.callSignal) entries.push(p);
      }
    }
    boxDeletes.push(kvDeleteSafe(kv, `callice_box_${userId}`));
  }
  if (endBoxRaw) {
    const p = safeJsonParse(endBoxRaw, null);
    if (p && p.callSignal) entries.push(p);
    boxDeletes.push(kvDeleteSafe(kv, `callend_box_${userId}`));
  }

  // Only sweep callsig_ prefix via kv.list() if overflow happened, during an active call (every 2.5s),
  // or as a gentle 25s idle safety check.
  const hasOverflowFlag = (memCallOverflowAt.get(userId) || 0) > now;
  const lastSweep = memCallLastSweepAt.get(userId) || 0;
  const sweepIntervalMs = inCall ? 2_500 : 25_000;
  if (hasOverflowFlag || now - lastSweep >= sweepIntervalMs) {
    memCallLastSweepAt.set(userId, now);
    const listed = await kv.list({ prefix: `callsig_${userId}_`, limit: 100 }).catch(() => ({ keys: [] }));
    const keys = (listed.keys || []).map((k) => k.name).sort();
    if (keys.length > 0) {
      const listedEntries = await Promise.all(
        keys.map(async (k) => {
          const raw = await kv.get(k).catch(() => null);
          return raw ? safeJsonParse(raw, null) : null;
        })
      );
      for (const item of listedEntries) {
        if (item) entries.push(item);
      }
      await Promise.all(keys.map((k) => kvDeleteSafe(kv, k)));
    }
    if (hasOverflowFlag && keys.length === 0) {
      memCallOverflowAt.delete(userId);
    }
  }

  if (boxDeletes.length > 0) await Promise.all(boxDeletes);

  // Deduplicate by msgId, drop stale >90s signals, and deliver offer -> ringing -> answer -> ice -> reject -> hangup
  const seen = new Set();
  const deduped = [];
  for (const e of entries) {
    if (!e || !e.callSignal) continue;
    if (typeof e.at === 'number' && e.at < cutoff) continue;
    const key = e.msgId || `${e.fromId}_${e.callSignal?.callId}_${e.callSignal?.signalType}_${e.at}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(e);
  }
  deduped.sort((a, b) => {
    const oa = CALL_SIG_ORDER[a.callSignal?.signalType] ?? 9;
    const ob = CALL_SIG_ORDER[b.callSignal?.signalType] ?? 9;
    if (oa !== ob) return oa - ob;
    return (a.at || 0) - (b.at || 0);
  });
  return deduped;
}

async function allowCallOfferKv(_kv, senderId, targetId) {
  // Enforce strictly in-memory per isolate to avoid KV 1-write/sec/key 429 on rapid retries.
  return checkMemRateLimit(`calloffer_${senderId}_${targetId}`, 12);
}

function extractToken(request) {
  const auth = request.headers.get('Authorization') || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  const cookie = request.headers.get('Cookie') || '';
  for (const part of cookie.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === 'xz_session') {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return '';
}

function sessionCookieHeader(token, maxAgeSec) {
  return `xz_session=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${maxAgeSec}`;
}

async function issueSessionToken(secret, user) {
  const jti = bytesToHex(crypto.getRandomValues(new Uint8Array(12)));
  const exp = Date.now() + SESSION_TTL_MS;
  return signToken(secret, { uid: user.id, role: user.role, jti, exp });
}

async function getSessionUser(request, env, secret) {
  const token = extractToken(request);
  if (!token) return null;
  const payload = await verifyToken(secret, token);
  if (!payload || payload.exp < Date.now()) return null;
  if (await env.LIMIT_KV.get(`rev_${payload.jti}`)) return null;
  const user = await getUser(env.LIMIT_KV, payload.uid);
  return user ? { user, payload } : null;
}

async function callGeminiWithFailover(env, userMessage, lang, history, image, preferredModel) {
  const keys = [env.GEMINI_API_KEY, env.GEMINI_API_KEY_2]
    .map((k) => String(k || '').trim())
    .filter(Boolean);
  if (keys.length === 0) {
    return {
      ok: false,
      status: 503,
      error:
        lang === 'en'
          ? 'GEMINI_API_KEY is not configured in Cloudflare Worker Secrets.'
          : 'GEMINI_API_KEY belum dikonfigurasi di Secrets Cloudflare Worker.',
    };
  }
  if (keys.length > 1 && Math.random() < 0.5) keys.reverse();

  const candidates = Array.from(
    new Set([
      typeof preferredModel === 'string' && /^[a-z0-9.-]+$/i.test(preferredModel) ? preferredModel : '',
      'gemini-2.5-flash',
      'gemini-2.5-flash-lite',
      'gemini-3.5-flash-lite',
      'gemini-helium',
    ].filter(Boolean))
  );

  const sysText =
    lang === 'en'
      ? 'You are XZURE AI Pro — a deeply analytical, accurate senior AI assistant inside XZChat. Think step-by-step, verify logic and calculations, structure complex answers clearly, and never expose secrets.'
      : 'Kamu adalah XZURE AI Pro — asisten AI senior yang tajam, analitis, akurat, dan solutif di XZChat. Berpikir runtut langkah demi langkah, periksa ulang akurasi, format rapi untuk topik kompleks, dan jaga kerahasiaan data.';

  const contents = Array.isArray(history)
    ? history
        .slice(-20)
        .filter((h) => h && typeof h.text === 'string' && h.text.trim())
        .map((h) => ({
          role: h.role === 'user' ? 'user' : 'model',
          parts: [{ text: String(h.text).slice(0, 1200) }],
        }))
    : [];

  const userParts = [];
  if (image?.data && typeof image.data === 'string') {
    const base64Img = image.data.includes(',') ? image.data.split(',')[1] : image.data;
    const mimeType =
      typeof image.mimeType === 'string' && image.mimeType.startsWith('image/')
        ? image.mimeType
        : 'image/jpeg';
    if (base64Img) userParts.push({ inlineData: { mimeType, data: base64Img } });
  }
  userParts.push({ text: userMessage || (lang === 'en' ? 'Analyze this image clearly.' : 'Analisis gambar ini secara jelas.') });
  contents.push({ role: 'user', parts: userParts });

  const bodyStr = JSON.stringify({
    systemInstruction: { parts: [{ text: sysText }] },
    contents,
    generationConfig: { maxOutputTokens: 2048 },
  });

  let lastStatus = 502;
  outer: for (const key of keys) {
    for (const modelName of candidates) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent`;
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
          body: bodyStr,
        });
        lastStatus = res.status;
        if (res.status === 401 || res.status === 403) {
          continue outer;
        }
        if (!res.ok) {
          // Retry next model candidate on 404/400/500/503/429
          continue;
        }
        const data = await res.json();
        const reply =
          data?.candidates?.[0]?.content?.parts
            ?.map((p) => p.text || '')
            .join('')
            .trim() || '';
        if (reply) return { ok: true, reply };
      } catch {
        continue;
      }
    }
  }
  if (lastStatus === 401 || lastStatus === 403) {
    return {
      ok: false,
      status: lastStatus,
      error:
        lang === 'en'
          ? 'GEMINI_API_KEY is invalid or unauthorized. Update it in Cloudflare Worker Secrets.'
          : 'GEMINI_API_KEY tidak valid atau ditolak. Perbarui di Secrets Cloudflare Worker.',
    };
  }
  return {
    ok: false,
    status: lastStatus === 429 ? 429 : 502,
    error:
      lastStatus === 429
        ? lang === 'en'
          ? 'AI rate limit reached. Try again shortly.'
          : 'Kuota layanan AI sedang padat. Coba sebentar lagi.'
        : lang === 'en'
          ? 'Could not reach XZURE AI. Please try again.'
          : 'Gagal mendapatkan balasan dari XZURE AI. Silakan coba lagi.',
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    // Block internal reference uploads from ever being served publicly
    if (path.startsWith('/assets/aistudio/')) {
      return applySecurityHeaders(new Response('Not found', { status: 404 }));
    }

    // Serve frontend static assets & SPA fallback with full security headers
    if (!path.startsWith('/api/') && env.ASSETS) {
      const assetRes = await env.ASSETS.fetch(request);
      return applySecurityHeaders(assetRes);
    }

    const cors = corsHeadersFor(request, env, url.origin);
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    // Health check works even before KV is bound
    if (path === '/api/health' && request.method === 'GET') {
      return jsonRes(
        {
          ok: true,
          service: 'xzchat-worker',
          kvBound: Boolean(env.LIMIT_KV && typeof env.LIMIT_KV.get === 'function'),
        },
        200,
        cors
      );
    }

    if (!env.LIMIT_KV || typeof env.LIMIT_KV.get !== 'function' || typeof env.LIMIT_KV.put !== 'function') {
      return jsonRes(
        { error: 'KV Binding LIMIT_KV belum terhubung di Cloudflare Worker (Settings → Bindings → Add KV namespace).' },
        500,
        cors
      );
    }

    const ip = request.headers.get('CF-Connecting-IP') || '0.0.0.0';

    try {
      const secret = await getSigningSecret(env);

      if (path === '/api/config' && request.method === 'GET') {
        const storedPortalHash = await env.LIMIT_KV.get('sys_portal_hash');
        const iceServers = buildIceServersFromEnv(env);
        const maintenance = await getMaintenanceInfo(env.LIMIT_KV);
        return jsonRes(
          {
            googleClientId: String(env.VITE_GOOGLE_CLIENT_ID || env.GOOGLE_CLIENT_ID || '').trim(),
            turnstileSiteKey: String(env.VITE_TURNSTILE_SITE_KEY || '').trim(),
            whatsappChannelUrl: WHATSAPP_CHANNEL_URL,
            aiModels: AI_MODELS,
            portalConfigured: Boolean(getPortalPasscode(env)) || Boolean(storedPortalHash),
            maintenance,
            ...(iceServers.length > 0 ? { iceServers } : {}),
            teamClaimAvailable: { owner: false, kanan: false, kiri: false },
          },
          200,
          cors
        );
      }

      if (path === '/api/maintenance/status' && request.method === 'GET') {
        const maintenance = await getMaintenanceInfo(env.LIMIT_KV);
        return jsonRes(maintenance, 200, cors);
      }

      // CAPTCHA challenge
      if (path === '/api/captcha/challenge' && request.method === 'GET') {
        const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        const rand = crypto.getRandomValues(new Uint8Array(5));
        let code = '';
        for (let i = 0; i < 5; i++) code += alphabet[rand[i] % alphabet.length];
        const nonce = bytesToHex(crypto.getRandomValues(new Uint8Array(10)));
        const exp = Date.now() + 5 * 60 * 1000;
        const hash = await hmacSha256Hex(secret, `${nonce}:${code}`);
        const token = await signToken(secret, { nonce, hash, exp });
        return jsonRes({ id: nonce, svg: generateCaptchaSvg(code), token, expiresAt: exp }, 200, cors);
      }

      // Session check
      if (path === '/api/auth/session' && request.method === 'GET') {
        const maintenance = await getMaintenanceInfo(env.LIMIT_KV);
        const sess = await getSessionUser(request, env, secret);
        if (!sess) {
          return jsonRes(
            {
              authenticated: false,
              ...(maintenance.enabled ? { maintenance: true, maintenanceInfo: maintenance } : {}),
              user: null,
            },
            200,
            cors
          );
        }
        if (isUserBanned(sess.user)) {
          return jsonRes(
            { authenticated: false, banned: true, ban: buildBanInfo(sess.user), user: null },
            200,
            cors
          );
        }
        if (maintenance.enabled && sess.user.role === 'MEMBER') {
          return jsonRes(
            { authenticated: false, maintenance: true, maintenanceInfo: maintenance, user: null },
            200,
            cors
          );
        }
        return jsonRes(
          { authenticated: true, user: await serializeUser(env.LIMIT_KV, sess.user) },
          200,
          cors
        );
      }

      // Register member
      if (path === '/api/auth/register' && request.method === 'POST') {
        const maintenance = await getMaintenanceInfo(env.LIMIT_KV);
        if (maintenance.enabled) {
          return jsonRes({ error: maintenance.message, maintenance: true, maintenanceInfo: maintenance }, 503, cors);
        }
        if (!(await checkKvRateLimit(env.LIMIT_KV, `reg_${ip}`, 15))) {
          return jsonRes({ error: 'Terlalu banyak percobaan. Tunggu sebentar.' }, 429, cors);
        }
        const body = await request.json();
        const cap = await verifyCaptchaPayload(request, env, secret, body);
        if (!cap.ok) return jsonRes({ error: cap.error }, 400, cors);
        const username = cleanText(body.username, 24);
        const password = typeof body.password === 'string' ? body.password : '';
        const confirmPassword = typeof body.confirmPassword === 'string' ? body.confirmPassword : '';
        if (username.length < 2) return jsonRes({ error: 'Nama pengguna minimal 2 karakter.' }, 400, cors);
        if (password.length < 6) return jsonRes({ error: 'Kata sandi minimal 6 karakter.' }, 400, cors);
        if (confirmPassword && password !== confirmPassword) {
          return jsonRes({ error: 'Konfirmasi kata sandi tidak cocok.' }, 400, cors);
        }
        const lower = username.toLowerCase();
        if (
          lower === 'test' ||
          lower === 'xzure_ai' ||
          lower === 'bot' ||
          Object.values(getTeamLoginNames(env)).some((n) => n.toLowerCase() === lower) ||
          (await env.LIMIT_KV.get(`uname_${lower}`))
        ) {
          return jsonRes({ error: 'Username sudah digunakan.' }, 409, cors);
        }
        const id = await allocateMemberId(env.LIMIT_KV);
        const { hash, salt } = await hashPassword(password);
        const user = {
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
        await env.LIMIT_KV.put(`usr_${id}`, JSON.stringify(user));
        await env.LIMIT_KV.put(`uname_${lower}`, id);
        await ensureOfficialGroupKv(env.LIMIT_KV, id);
        const token = await issueSessionToken(secret, user);
        return jsonRes(
          { token, user: await serializeUser(env.LIMIT_KV, user) },
          201,
          cors,
          { 'Set-Cookie': sessionCookieHeader(token, Math.floor(SESSION_TTL_MS / 1000)) }
        );
      }

      // Login member
      if (path === '/api/auth/login' && request.method === 'POST') {
        if (!(await checkKvRateLimit(env.LIMIT_KV, `login_${ip}`, 20))) {
          return jsonRes({ error: 'Terlalu banyak percobaan login. Tunggu sebentar.' }, 429, cors);
        }
        const body = await request.json();
        const cap = await verifyCaptchaPayload(request, env, secret, body);
        if (!cap.ok) return jsonRes({ error: cap.error }, 400, cors);
        const username = cleanText(body.username, 24);
        const password = typeof body.password === 'string' ? body.password : '';
        const uid = await env.LIMIT_KV.get(`uname_${username.toLowerCase()}`);
        const user = uid ? await getUser(env.LIMIT_KV, uid) : null;
        if (!user || user.role !== 'MEMBER' || !(await verifyPassword(password, user.passwordHash, user.passwordSalt))) {
          return jsonRes({ error: 'Nama pengguna atau kata sandi salah.' }, 401, cors);
        }
        if (isUserBanned(user)) {
          return jsonRes(
            { error: formatBanError(user), banned: true, ban: buildBanInfo(user) },
            403,
            cors
          );
        }
        const maintenance = await getMaintenanceInfo(env.LIMIT_KV);
        if (maintenance.enabled) {
          return jsonRes({ error: maintenance.message, maintenance: true, maintenanceInfo: maintenance }, 503, cors);
        }
        user.lastLoginAt = Date.now();
        await kvPutSafe(env.LIMIT_KV, `usr_${user.id}`, JSON.stringify(user));
        const token = await issueSessionToken(secret, user);
        return jsonRes(
          { token, user: await serializeUser(env.LIMIT_KV, user) },
          200,
          cors,
          { 'Set-Cookie': sessionCookieHeader(token, Math.floor(SESSION_TTL_MS / 1000)) }
        );
      }

      // One-time Portal Access Password bootstrap (locked permanently once configured)
      if (path === '/api/auth/portal-setup' && request.method === 'POST') {
        if (!(await checkKvRateLimit(env.LIMIT_KV, `portal_${ip}`, 10))) {
          return jsonRes({ error: 'Terlalu banyak percobaan. Tunggu sebentar.' }, 429, cors);
        }
        const existingHash = await env.LIMIT_KV.get('sys_portal_hash');
        if (getPortalPasscode(env) || existingHash) {
          return jsonRes({ error: 'Kata sandi Portal Tim sudah dikunci dan tidak dapat ditimpa.' }, 409, cors);
        }
        const body = await request.json();
        const passcode = typeof body.passcode === 'string' ? body.passcode.trim() : '';
        if (passcode.length < 6) {
          return jsonRes({ error: 'Kata sandi Portal minimal 6 karakter.' }, 400, cors);
        }
        const { hash, salt } = await hashPassword(passcode);
        await env.LIMIT_KV.put('sys_portal_hash', hash);
        await env.LIMIT_KV.put('sys_portal_salt', salt);
        const portalToken = await signToken(secret, {
          purpose: 'team_portal',
          exp: Date.now() + 10 * 60 * 1000,
        });
        return jsonRes({ ok: true, portalToken }, 201, cors);
      }

      // Step 1: Portal Access Password Gate (env PORTAL_PASSCODE always overrides KV hash)
      if (path === '/api/auth/portal-verify' && request.method === 'POST') {
        if (!(await checkKvRateLimit(env.LIMIT_KV, `portal_${ip}`, 10)) || (await isKvAuthLockedOut(env.LIMIT_KV, 'portal', ip))) {
          return jsonRes({ error: 'Terlalu banyak percobaan salah. Coba lagi dalam 5 menit.' }, 429, cors);
        }
        const portalPass = getPortalPasscode(env);
        const storedHash = await env.LIMIT_KV.get('sys_portal_hash');
        const storedSalt = await env.LIMIT_KV.get('sys_portal_salt');
        if (!portalPass && (!storedHash || !storedSalt)) {
          return jsonRes({ error: 'Akses Portal Tim belum diaktifkan oleh administrator.' }, 503, cors);
        }
        const body = await request.json();
        const passcode = typeof body.passcode === 'string' ? body.passcode : '';
        const valid = portalPass
          ? Boolean(passcode && (await timingSafeEqualSecret(secret, passcode, portalPass)))
          : Boolean(passcode && (await verifyPassword(passcode, storedHash, storedSalt)));
        if (!valid) {
          await recordKvAuthFailure(env.LIMIT_KV, 'portal', ip);
          return jsonRes({ error: 'Kata sandi akses Portal Tim salah.' }, 401, cors);
        }
        await clearKvAuthFailures(env.LIMIT_KV, 'portal', ip);
        const portalToken = await signToken(secret, {
          purpose: 'team_portal',
          exp: Date.now() + 10 * 60 * 1000,
        });
        return jsonRes({ ok: true, portalToken }, 200, cors);
      }

      // Step 2: Dedicated Team Portal login (strict generic errors — no leaked usernames/secrets)
      if (path === '/api/auth/team-login' && request.method === 'POST') {
        if (!(await checkKvRateLimit(env.LIMIT_KV, `team_${ip}`, 10)) || (await isKvAuthLockedOut(env.LIMIT_KV, 'team', ip))) {
          return jsonRes({ error: 'Terlalu banyak percobaan salah. Coba lagi dalam 5 menit.' }, 429, cors);
        }
        const body = await request.json();
        const storedHash = await env.LIMIT_KV.get('sys_portal_hash');
        if (!getPortalPasscode(env) && !storedHash) {
          return jsonRes(
            {
              error: 'Akses Portal Tim belum diaktifkan oleh administrator.',
              needsPortal: true,
            },
            503,
            cors
          );
        }
        const portalToken = typeof body.portalToken === 'string' ? body.portalToken.trim() : '';
        const parsedPortal = await verifyToken(secret, portalToken);
        if (!parsedPortal || parsedPortal.purpose !== 'team_portal' || parsedPortal.exp < Date.now()) {
          return jsonRes(
            {
              error: 'Sesi akses Portal Tim tidak valid atau berakhir. Masukkan sandi Portal kembali.',
              needsPortal: true,
            },
            403,
            cors
          );
        }
        const cap = await verifyCaptchaPayload(request, env, secret, body);
        if (!cap.ok) return jsonRes({ error: cap.error }, 400, cors);
        const username = cleanText(body.username, 24).toUpperCase();
        const password = typeof body.password === 'string' ? body.password : '';
        if (!username || !password) {
          return jsonRes({ error: 'Isi username dan kata sandi Tim.' }, 400, cors);
        }
        const teamLoginNames = getTeamLoginNames(env);
        const entry = Object.entries(teamLoginNames).find(([, name]) => name === username);
        if (!entry) {
          await recordKvAuthFailure(env.LIMIT_KV, 'team', ip);
          return jsonRes({ error: 'Username atau kata sandi Tim salah.' }, 401, cors);
        }
        const [teamId] = entry;
        const user = await getUser(env.LIMIT_KV, teamId);
        const envPass = getTeamEnvPasscode(env, teamId);
        if (envPass) {
          if (!(await timingSafeEqualSecret(secret, password, envPass))) {
            await recordKvAuthFailure(env.LIMIT_KV, 'team', ip);
            return jsonRes({ error: 'Username atau kata sandi Tim salah.' }, 401, cors);
          }
        } else if (user.passwordHash && user.passwordSalt) {
          if (!(await verifyPassword(password, user.passwordHash, user.passwordSalt))) {
            await recordKvAuthFailure(env.LIMIT_KV, 'team', ip);
            return jsonRes({ error: 'Username atau kata sandi Tim salah.' }, 401, cors);
          }
        } else {
          await recordKvAuthFailure(env.LIMIT_KV, 'team', ip);
          return jsonRes({ error: 'Username atau kata sandi Tim salah.' }, 401, cors);
        }
        await clearKvAuthFailures(env.LIMIT_KV, 'team', ip);
        if (isUserBanned(user)) {
          return jsonRes(
            { error: formatBanError(user), banned: true, ban: buildBanInfo(user) },
            403,
            cors
          );
        }
        user.lastLoginAt = Date.now();
        await kvPutSafe(env.LIMIT_KV, `usr_${user.id}`, JSON.stringify(user));
        const token = await issueSessionToken(secret, user);
        return jsonRes(
          { token, user: await serializeUser(env.LIMIT_KV, user) },
          200,
          cors,
          { 'Set-Cookie': sessionCookieHeader(token, Math.floor(SESSION_TTL_MS / 1000)) }
        );
      }

      // Google Sign-In
      if (path === '/api/auth/google' && request.method === 'POST') {
        const clientId = String(env.GOOGLE_CLIENT_ID || env.VITE_GOOGLE_CLIENT_ID || '').trim();
        if (!clientId) {
          return jsonRes({ error: 'Login Google belum tersedia. Gunakan Masuk / Daftar dengan akun XZChat.' }, 503, cors);
        }
        const body = await request.json();
        const idToken = String(body.credential || body.idToken || '').trim();
        if (!idToken) return jsonRes({ error: 'Token Google kosong.' }, 400, cors);
        const verifyRes = await fetch(
          `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`
        );
        let info = null;
        try {
          info = await verifyRes.json();
        } catch {
          return jsonRes({ error: 'Respons verifikasi Google tidak valid.' }, 502, cors);
        }
        const verified = info?.email_verified === true || info?.email_verified === 'true';
        if (!verifyRes.ok || !info?.sub || !info?.email || !verified || info?.aud !== clientId) {
          return jsonRes({ error: 'Token Login Google tidak valid.' }, 401, cors);
        }
        const email = String(info.email).toLowerCase().trim();
        const roleMatch = roleForGoogleEmail(env, email);
        let user;
        if (roleMatch.fixedId) {
          user = await getUser(env.LIMIT_KV, roleMatch.fixedId);
          if (!user) return jsonRes({ error: 'Gagal memuat akun Tim.' }, 500, cors);
          user.email = email;
          user.picture = info.picture;
          user.role = roleMatch.role;
          user.lastLoginAt = Date.now();
        } else {
          const existingId = await env.LIMIT_KV.get(`email_${email}`);
          if (existingId) {
            user = await getUser(env.LIMIT_KV, existingId);
          }
          if (user) {
            user.picture = info.picture || user.picture;
            user.lastLoginAt = Date.now();
          } else {
            const id = await allocateMemberId(env.LIMIT_KV);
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
            await env.LIMIT_KV.put(`email_${email}`, id);
          }
        }
        const maintenance = await getMaintenanceInfo(env.LIMIT_KV);
        if (maintenance.enabled && user.role === 'MEMBER') {
          return jsonRes({ error: maintenance.message, maintenance: true, maintenanceInfo: maintenance }, 503, cors);
        }
        if (roleMatch.fixedId) {
          await kvPutSafe(env.LIMIT_KV, `usr_${user.id}`, JSON.stringify(user));
        } else {
          await env.LIMIT_KV.put(`usr_${user.id}`, JSON.stringify(user));
        }
        await ensureOfficialGroupKv(env.LIMIT_KV, user.id);
        const token = await issueSessionToken(secret, user);
        return jsonRes(
          { token, user: await serializeUser(env.LIMIT_KV, user) },
          200,
          cors,
          { 'Set-Cookie': sessionCookieHeader(token, Math.floor(SESSION_TTL_MS / 1000)) }
        );
      }

      // Logout
      if (path === '/api/auth/logout' && request.method === 'POST') {
        const sess = await getSessionUser(request, env, secret);
        if (sess?.payload?.jti) {
          const ttl = Math.max(60, Math.floor((sess.payload.exp - Date.now()) / 1000));
          await env.LIMIT_KV.put(`rev_${sess.payload.jti}`, '1', { expirationTtl: ttl });
        }
        return jsonRes({ ok: true }, 200, cors, { 'Set-Cookie': sessionCookieHeader('', 0) });
      }

      // Authenticated routes
      const sess = await getSessionUser(request, env, secret);
      if (!sess) {
        return jsonRes({ error: 'Sesi berakhir. Silakan masuk kembali.' }, 401, cors);
      }
      if (isUserBanned(sess.user)) {
        return jsonRes(
          { error: formatBanError(sess.user), banned: true, ban: buildBanInfo(sess.user) },
          403,
          cors
        );
      }
      const maintenanceState = await getMaintenanceInfo(env.LIMIT_KV);
      if (maintenanceState.enabled && sess.user.role === 'MEMBER') {
        return jsonRes(
          { error: maintenanceState.message, maintenance: true, maintenanceInfo: maintenanceState },
          503,
          cors
        );
      }
      // Strict CSRF guard on cookie-authenticated mutations
      const usedBearer = (request.headers.get('Authorization') || '').startsWith('Bearer ');
      if (!usedBearer && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) {
        const xReq = request.headers.get('X-Requested-With');
        const origin = request.headers.get('Origin') || '';
        const allowed = String(env.ALLOWED_ORIGINS || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        let exactSameOrigin = false;
        if (origin) {
          try {
            const parsedOrigin = new URL(origin).origin;
            exactSameOrigin = parsedOrigin === url.origin || allowed.includes(parsedOrigin);
          } catch {
            exactSameOrigin = false;
          }
        }
        if (!xReq && !exactSameOrigin) {
          return jsonRes({ error: 'Permintaan tidak sah.' }, 403, cors);
        }
      }
      const user = sess.user;

      if (path === '/api/owner/maintenance' && request.method === 'POST') {
        if (user.role !== 'OWNER') {
          return jsonRes({ error: 'Fitur Maintenance hanya untuk Owner.' }, 403, cors);
        }
        const body = await request.json();
        const enabled = Boolean(body.enabled);
        const rawMsg = typeof body.message === 'string' ? cleanText(body.message, 220) : '';
        const prev = await getMaintenanceInfo(env.LIMIT_KV);
        const nextState = {
          enabled,
          message: rawMsg || (enabled && prev.message ? prev.message : ''),
          updatedAt: Date.now(),
          updatedBy: user.id,
        };
        await env.LIMIT_KV.put('sys_maintenance', JSON.stringify(nextState));
        return jsonRes({ ok: true, maintenance: await getMaintenanceInfo(env.LIMIT_KV) }, 200, cors);
      }

      if (path === '/api/auth/me' && request.method === 'GET') {
        return jsonRes({ user: await serializeUser(env.LIMIT_KV, user) }, 200, cors);
      }

      if (path === '/api/auth/profile' && request.method === 'PATCH') {
        const body = await request.json();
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
          if (!Object.prototype.hasOwnProperty.call(AVATAR_FRAME_RULES, requestedFrame)) {
            return jsonRes({ error: 'Bingkai avatar tidak valid.' }, 400, cors);
          }
          if (!canUseAvatarFrame(user.role, requestedFrame)) {
            return jsonRes({ error: 'Bingkai avatar ini khusus Owner atau Tim resmi.' }, 403, cors);
          }
          user.avatarFrame = requestedFrame;
          dirty = true;
        }
        if (dirty) {
          await env.LIMIT_KV.put(`usr_${user.id}`, JSON.stringify(user));
        }
        return jsonRes({ user: await serializeUser(env.LIMIT_KV, user) }, 200, cors);
      }

      // Search user by numeric ID ONLY
      if (path === '/api/users/search' && request.method === 'GET') {
        if (!(await checkKvRateLimit(env.LIMIT_KV, `search_${user.id}`, 35))) {
          return jsonRes({ error: 'Terlalu banyak pencarian. Tunggu sebentar.' }, 429, cors);
        }
        const check = validateContactSearchId(url.searchParams.get('id'), user.id);
        if (!check.ok) return jsonRes({ error: check.error }, 400, cors);
        const target = await getUser(env.LIMIT_KV, check.targetId);
        if (!target || (user.role === 'MEMBER' && isHiddenTeamId(target.id))) {
          return jsonRes({ error: `ID ${check.targetId} belum terdaftar di XZChat.` }, 404, cors);
        }
        const isTeam = Boolean(TEAM_META[target.id]);
        return jsonRes(
          {
            id: target.id,
            isTeam,
            role: target.role,
            roleLabel: ROLE_LABELS[target.role] || 'Member',
            avatarFrame: resolveEffectiveAvatarFrame(target.role, target.avatarFrame),
            displayLabel: isTeam ? target.displayName : `ID ${target.id}`,
          },
          200,
          cors
        );
      }

      // Contacts GET / POST / DELETE
      if (path === '/api/contacts' && request.method === 'GET') {
        const key = `contacts_${user.id}`;
        const parsedMap = safeJsonParse(await env.LIMIT_KV.get(key).catch(() => null), {});
        const map = parsedMap && typeof parsedMap === 'object' && !Array.isArray(parsedMap) ? parsedMap : {};
        if (TEAM_META[user.id]) {
          let changed = false;
          for (const [peerId, meta] of Object.entries(TEAM_META)) {
            if (peerId === user.id || map[peerId]) continue;
            map[peerId] = { contactId: peerId, alias: meta.name, fav: true, savedAt: Date.now() };
            changed = true;
          }
          if (changed) await kvPutSafe(env.LIMIT_KV, key, JSON.stringify(map));
        }
        const list = await Promise.all(
          Object.values(map).map(async (c) => {
            if (!c || typeof c !== 'object' || !c.contactId) return null;
            const meta = TEAM_META[c.contactId];
            const u = await getUser(env.LIMIT_KV, c.contactId);
            return {
              ...c,
              isTeam: Boolean(meta),
              role: meta ? meta.role : 'MEMBER',
              roleLabel: meta ? meta.roleLabel : 'Member',
              avatarFrame: u ? resolveEffectiveAvatarFrame(u.role, u.avatarFrame) : 'none',
            };
          })
        );
        return jsonRes({ contacts: list.filter(Boolean) }, 200, cors);
      }

      if (path === '/api/contacts' && request.method === 'POST') {
        const body = await request.json();
        const check = validateContactSearchId(body.contactId, user.id);
        if (!check.ok) return jsonRes({ error: check.error }, 400, cors);
        const target = await getUser(env.LIMIT_KV, check.targetId);
        if (!target) return jsonRes({ error: `ID ${check.targetId} tidak ditemukan.` }, 404, cors);
        const key = `contacts_${user.id}`;
        const parsedMap = safeJsonParse(await env.LIMIT_KV.get(key).catch(() => null), {});
        const map = parsedMap && typeof parsedMap === 'object' && !Array.isArray(parsedMap) ? parsedMap : {};
        const prev = map[check.targetId];
        const record = {
          contactId: check.targetId,
          alias: cleanText(body.alias, 24) || prev?.alias || '',
          fav: body.fav !== undefined ? Boolean(body.fav) : prev?.fav || false,
          savedAt: prev?.savedAt || Date.now(),
        };
        map[check.targetId] = record;
        await env.LIMIT_KV.put(key, JSON.stringify(map));
        const meta = TEAM_META[check.targetId];
        return jsonRes(
          {
            contact: {
              ...record,
              isTeam: Boolean(meta),
              role: meta ? meta.role : 'MEMBER',
              roleLabel: meta ? meta.roleLabel : 'Member',
              avatarFrame: resolveEffectiveAvatarFrame(target.role, target.avatarFrame),
            },
          },
          200,
          cors
        );
      }

      if (path.startsWith('/api/contacts/') && request.method === 'DELETE') {
        const contactId = decodeURIComponent(path.replace('/api/contacts/', '')).trim();
        const key = `contacts_${user.id}`;
        const parsedMap = safeJsonParse(await env.LIMIT_KV.get(key).catch(() => null), {});
        const map = parsedMap && typeof parsedMap === 'object' && !Array.isArray(parsedMap) ? parsedMap : {};
        delete map[contactId];
        await env.LIMIT_KV.put(key, JSON.stringify(map));
        return jsonRes({ ok: true, deletedId: contactId }, 200, cors);
      }

      // Direct messaging relay
      if (path === '/api/messages/send' && request.method === 'POST') {
        if (!(await checkKvRateLimit(env.LIMIT_KV, `msg_${user.id}`, 180))) {
          return jsonRes({ error: 'Terlalu banyak pesan. Tunggu sebentar.' }, 429, cors);
        }
        const body = await request.json();
        const check = validateContactSearchId(body.targetId || body.toId, user.id);
        if (!check.ok) return jsonRes({ error: check.error }, 400, cors);
        const targetUser = await getUser(env.LIMIT_KV, check.targetId);
        if (!targetUser) {
          return jsonRes({ error: `ID ${check.targetId} belum terdaftar.` }, 404, cors);
        }
        if (Array.isArray(targetUser.blockedIds) && targetUser.blockedIds.includes(user.id)) {
          return jsonRes({ error: 'Tidak dapat mengirim pesan karena Anda diblokir oleh pengguna ini.' }, 403, cors);
        }
        const p2pType = sanitizeP2pType(body.p2pType);
        const msgId = cleanText(body.msgId, 48);
        const kind = sanitizeMessageKind(body.kind);
        const enc = sanitizeRelayEnvelope(body.enc);
        const text = cleanText(body.text, 4000);
        if (!msgId) return jsonRes({ error: 'ID pesan tidak valid.' }, 400, cors);
        if ((p2pType === 'edit' || (p2pType === 'new' && kind === 'text')) && !text && !enc) {
          return jsonRes({ error: 'Pesan tidak boleh kosong.' }, 400, cors);
        }
        const rawMediaId = typeof body.mediaId === 'string' ? body.mediaId.trim() : '';
        const validMediaId = MEDIA_ID_PATTERN.test(rawMediaId) ? rawMediaId : undefined;
        const mediaMetaRaw = validMediaId ? await env.LIMIT_KV.get(`med_${validMediaId}_meta`).catch(() => null) : null;
        const mediaMeta = mediaMetaRaw ? safeJsonParse(mediaMetaRaw, null) : null;
        if (validMediaId && mediaMeta && mediaMeta.ownerId !== user.id) {
          return jsonRes({ error: 'Anda tidak memiliki izin menggunakan media ini.' }, 403, cors);
        }

        const recipientBanned = isUserBanned(targetUser);
        if (!recipientBanned) {
          await writeRelayEventKv(env.LIMIT_KV, check.targetId, {
            fromId: user.id,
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
            mediaSize: mediaMeta ? mediaMeta.size : typeof body.mediaSize === 'number' && body.mediaSize >= 0 ? Math.min(body.mediaSize, MAX_MEDIA_RELAY_BYTES) : undefined,
            stickerMeta: sanitizeStickerMeta(body.stickerMeta),
            poll: sanitizePollPayload(body.poll),
            at: Date.now(),
          });
        }
        return jsonRes(
          { ok: true, msgId, ...(recipientBanned ? { recipientBanned: true, deliveryStatus: 'single' } : {}) },
          200,
          cors
        );
      }

      // X Panel: Team-only member directory & direct creation
      if (path === '/api/team/members' && request.method === 'GET') {
        if (user.role === 'MEMBER') {
          return jsonRes({ error: 'Khusus Owner, Tangan Kanan, dan Tangan Kiri.' }, 403, cors);
        }
        const list = await env.LIMIT_KV.list({ prefix: 'usr_' }).catch(() => ({ keys: [] }));
        const members = [];
        for (const k of (list.keys || []).slice(0, 200)) {
          const rawU = await env.LIMIT_KV.get(k.name).catch(() => null);
          if (!rawU) continue;
          const u = safeJsonParse(rawU, null);
          if (!u || !u.id || u.id === SYSTEM_BOT_ID) continue;
          members.push({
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
          });
        }
        members.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        return jsonRes({ ok: true, total: members.length, members }, 200, cors);
      }

      // Owner-Only Ban / Unban System
      if (path === '/api/owner/bans' && request.method === 'GET') {
        if (user.role !== 'OWNER') return jsonRes({ error: 'Fitur Ban/Unban khusus Owner.' }, 403, cors);
        const list = await env.LIMIT_KV.list({ prefix: 'usr_' }).catch(() => ({ keys: [] }));
        const bans = [];
        for (const k of (list.keys || []).slice(0, 200)) {
          const rawU = await env.LIMIT_KV.get(k.name).catch(() => null);
          if (!rawU) continue;
          const u = safeJsonParse(rawU, null);
          if (u && u.id && isUserBanned(u)) {
            bans.push({
              id: u.id,
              username: u.username,
              displayName: u.displayName,
              role: u.role,
              roleLabel: ROLE_LABELS[u.role] || 'Member',
              banUntil: u.banUntil,
              banReason: u.banReason || '',
              bannedBy: u.bannedBy || user.id,
            });
          }
        }
        return jsonRes({ ok: true, bans }, 200, cors);
      }

      if (path === '/api/owner/ban' && request.method === 'POST') {
        if (user.role !== 'OWNER') return jsonRes({ error: 'Fitur Ban khusus Owner.' }, 403, cors);
        const body = await request.json();
        const targetId = String(body.targetId || '').replace(/\s+/g, '');
        const target = await getUser(env.LIMIT_KV, targetId);
        if (!target || targetId === SYSTEM_BOT_ID) {
          return jsonRes({ error: `ID ${targetId || '?'} tidak ditemukan.` }, 404, cors);
        }
        if (targetId === user.id || target.role === 'OWNER') {
          return jsonRes({ error: 'Owner tidak dapat memban dirinya sendiri.' }, 400, cors);
        }
        const unit = String(body.durationUnit || 'day');
        const rawVal = Number(body.durationValue || 1);
        const val = Number.isFinite(rawVal) && rawVal > 0 ? Math.min(Math.floor(rawVal), 3650) : 1;
        let banUntil;
        if (unit === 'permanent') banUntil = -1;
        else if (unit === 'month') banUntil = Date.now() + val * 30 * 86_400_000;
        else if (unit === 'week') banUntil = Date.now() + val * 7 * 86_400_000;
        else banUntil = Date.now() + val * 86_400_000;

        target.banUntil = banUntil;
        target.banReason = cleanText(body.reason, 160) || 'Melanggar Ketentuan Layanan XZChat.';
        target.bannedBy = user.id;
        target.bannedAt = Date.now();
        await env.LIMIT_KV.put(`usr_${target.id}`, JSON.stringify(target));
        return jsonRes(
          {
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
          },
          200,
          cors
        );
      }

      if (path === '/api/owner/unban' && request.method === 'POST') {
        if (user.role !== 'OWNER') return jsonRes({ error: 'Fitur Unban khusus Owner.' }, 403, cors);
        const body = await request.json();
        const rawTarget = body.target;
        const unbannedIds = [];
        if (typeof rawTarget === 'string' && rawTarget.trim().toUpperCase() === 'ALL') {
          const list = await env.LIMIT_KV.list({ prefix: 'usr_' }).catch(() => ({ keys: [] }));
          for (const k of (list.keys || []).slice(0, 200)) {
            const rawU = await env.LIMIT_KV.get(k.name).catch(() => null);
            if (!rawU) continue;
            const u = safeJsonParse(rawU, null);
            if (u && u.id && isUserBanned(u)) {
              u.banUntil = null;
              delete u.banReason;
              delete u.bannedBy;
              delete u.bannedAt;
              await env.LIMIT_KV.put(k.name, JSON.stringify(u));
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
            return jsonRes({ error: 'Masukkan ID target atau ketik ALL untuk unban semua.' }, 400, cors);
          }
          for (const id of rawList) {
            const u = await getUser(env.LIMIT_KV, id);
            if (u && isUserBanned(u)) {
              u.banUntil = null;
              delete u.banReason;
              delete u.bannedBy;
              delete u.bannedAt;
              await env.LIMIT_KV.put(`usr_${u.id}`, JSON.stringify(u));
              unbannedIds.push(u.id);
            }
          }
        }
        return jsonRes({ ok: true, count: unbannedIds.length, unbannedIds }, 200, cors);
      }

      // Block / Unblock Contact (All Roles)
      if (path === '/api/contacts/blocked' && request.method === 'GET') {
        return jsonRes({ ok: true, blockedIds: Array.isArray(user.blockedIds) ? user.blockedIds : [] }, 200, cors);
      }
      if (path === '/api/contacts/block' && request.method === 'POST') {
        const body = await request.json();
        const targetId = String(body.targetId || '').trim();
        if (!targetId || targetId === user.id || targetId === SYSTEM_BOT_ID) {
          return jsonRes({ error: 'Target blokir tidak valid.' }, 400, cors);
        }
        if (!Array.isArray(user.blockedIds)) user.blockedIds = [];
        if (!user.blockedIds.includes(targetId)) {
          user.blockedIds.push(targetId);
          await env.LIMIT_KV.put(`usr_${user.id}`, JSON.stringify(user));
        }
        return jsonRes({ ok: true, blockedIds: user.blockedIds }, 200, cors);
      }
      if (path === '/api/contacts/unblock' && request.method === 'POST') {
        const body = await request.json();
        const targetId = String(body.targetId || '').trim();
        user.blockedIds = (Array.isArray(user.blockedIds) ? user.blockedIds : []).filter((id) => id !== targetId);
        await env.LIMIT_KV.put(`usr_${user.id}`, JSON.stringify(user));
        return jsonRes({ ok: true, blockedIds: user.blockedIds }, 200, cors);
      }

      // 24H Stories (Photo / Video + 12 Filters + Music)
      if (path === '/api/stories' && request.method === 'GET') {
        const now = Date.now();
        const parsedStories = safeJsonParse(await env.LIMIT_KV.get('stories_all').catch(() => null), []);
        const all = (Array.isArray(parsedStories) ? parsedStories : []).filter((s) => s && s.expiresAt > now);
        const myBlocked = new Set(user.blockedIds || []);
        const visible = [];
        for (const s of all) {
          if (myBlocked.has(s.authorId)) continue;
          const author = await getUser(env.LIMIT_KV, s.authorId);
          if (author && Array.isArray(author.blockedIds) && author.blockedIds.includes(user.id)) continue;
          visible.push(s);
        }
        return jsonRes({ ok: true, stories: visible }, 200, cors);
      }
      if (path === '/api/stories' && request.method === 'POST') {
        const body = await request.json();
        const rawMediaId = typeof body.mediaId === 'string' ? body.mediaId.trim() : '';
        if (!MEDIA_ID_PATTERN.test(rawMediaId)) {
          return jsonRes({ error: 'Media story tidak valid.' }, 400, cors);
        }
        const metaRaw = await env.LIMIT_KV.get(`med_${rawMediaId}_meta`).catch(() => null);
        const meta = metaRaw ? safeJsonParse(metaRaw, null) : null;
        if (!meta) {
          return jsonRes({ error: 'Media story tidak ditemukan di server. Unggah ulang lalu coba lagi.' }, 404, cors);
        }
        if (meta.ownerId !== user.id) {
          return jsonRes({ error: 'Anda tidak memiliki izin menggunakan media ini.' }, 403, cors);
        }
        const musicMediaIdRaw = typeof body.musicMediaId === 'string' ? body.musicMediaId.trim() : '';
        const musicMediaId = MEDIA_ID_PATTERN.test(musicMediaIdRaw) ? musicMediaIdRaw : undefined;
        let musicMime;
        if (musicMediaId) {
          const mmRaw = await env.LIMIT_KV.get(`med_${musicMediaId}_meta`).catch(() => null);
          const mm = mmRaw ? safeJsonParse(mmRaw, null) : null;
          if (!mm) {
            return jsonRes({ error: 'Berkas audio story tidak ditemukan di server.' }, 404, cors);
          }
          if (mm.ownerId !== user.id) {
            return jsonRes({ error: 'Anda tidak memiliki izin menggunakan audio ini.' }, 403, cors);
          }
          musicMime = mm.mime || 'audio/mpeg';
        }
        const now = Date.now();
        const story = {
          id: `sty_${now.toString(36)}_${bytesToHex(crypto.getRandomValues(new Uint8Array(4)))}`,
          authorId: user.id,
          authorName: user.displayName || user.username,
          authorRole: user.role,
          authorFrame: resolveEffectiveAvatarFrame(user.role, user.avatarFrame),
          mediaType: body.mediaType === 'video' ? 'video' : 'image',
          mediaId: rawMediaId,
          mime: meta?.mime || sanitizeMediaMime(body.mime || 'image/jpeg'),
          caption: cleanText(body.caption, 220) || undefined,
          filterId: cleanText(body.filterId, 24) || 'normal',
          musicId: cleanText(body.musicId, 32) || 'none',
          musicTitle: cleanText(body.musicTitle, 64) || undefined,
          musicMediaId,
          musicMime,
          replaceVideoAudio: Boolean(body.replaceVideoAudio),
          createdAt: now,
          expiresAt: now + 24 * 60 * 60 * 1000,
          viewedBy: [user.id],
        };
        const parsedStories = safeJsonParse(await env.LIMIT_KV.get('stories_all').catch(() => null), []);
        const all = (Array.isArray(parsedStories) ? parsedStories : []).filter((s) => s && s.expiresAt > now);
        all.unshift(story);
        await env.LIMIT_KV.put('stories_all', JSON.stringify(all.slice(0, 120)));
        return jsonRes({ ok: true, story }, 201, cors);
      }
      if (path.startsWith('/api/stories/') && path.endsWith('/view') && request.method === 'POST') {
        const storyId = decodeURIComponent(path.replace('/api/stories/', '').replace('/view', '')).trim();
        const parsedStories = safeJsonParse(await env.LIMIT_KV.get('stories_all').catch(() => null), []);
        const all = Array.isArray(parsedStories) ? parsedStories : [];
        const st = all.find((s) => s && s.id === storyId);
        if (!st) return jsonRes({ error: 'Story tidak ditemukan.' }, 404, cors);
        if (!Array.isArray(st.viewedBy)) st.viewedBy = [];
        if (!st.viewedBy.includes(user.id)) {
          st.viewedBy.push(user.id);
          await kvPutSafe(env.LIMIT_KV, 'stories_all', JSON.stringify(all));
        }
        return jsonRes({ ok: true }, 200, cors);
      }
      if (path.startsWith('/api/stories/') && request.method === 'DELETE') {
        const storyId = decodeURIComponent(path.replace('/api/stories/', '')).trim();
        const parsedStories = safeJsonParse(await env.LIMIT_KV.get('stories_all').catch(() => null), []);
        const all = Array.isArray(parsedStories) ? parsedStories : [];
        const idx = all.findIndex((s) => s && s.id === storyId);
        if (idx === -1) return jsonRes({ error: 'Story tidak ditemukan.' }, 404, cors);
        if (all[idx].authorId !== user.id && user.role !== 'OWNER') {
          return jsonRes({ error: 'Tidak memiliki izin menghapus story ini.' }, 403, cors);
        }
        all.splice(idx, 1);
        await env.LIMIT_KV.put('stories_all', JSON.stringify(all));
        return jsonRes({ ok: true, deletedId: storyId }, 200, cors);
      }

      if (path === '/api/team/create-member' && request.method === 'POST') {
        if (user.role === 'MEMBER') {
          return jsonRes({ error: 'Akses X Panel khusus Owner, Tangan Kanan, dan Tangan Kiri.' }, 403, cors);
        }
        if (!(await checkKvRateLimit(env.LIMIT_KV, `teamcreate_${user.id}`, 20))) {
          return jsonRes({ error: 'Terlalu banyak pembuatan akun. Tunggu sebentar.' }, 429, cors);
        }
        const body = await request.json();
        const username = cleanText(body.username, 24);
        const displayName = cleanText(body.displayName, 32) || username;
        const password = typeof body.password === 'string' ? body.password : '';
        if (username.length < 2) {
          return jsonRes({ error: 'Username wajib diisi (minimal 2 karakter).' }, 400, cors);
        }
        if (password.length < 6) {
          return jsonRes({ error: 'Kata sandi wajib diisi (minimal 6 karakter).' }, 400, cors);
        }
        const lower = username.toLowerCase();
        if (
          lower === 'test' ||
          lower === 'xzure_ai' ||
          lower === 'bot' ||
          Object.values(getTeamLoginNames(env)).some((n) => n.toLowerCase() === lower) ||
          Object.values(TEAM_META).some((m) => m.name.toLowerCase() === lower) ||
          (await env.LIMIT_KV.get(`uname_${lower}`))
        ) {
          return jsonRes({ error: 'Username sudah digunakan atau dicadangkan.' }, 409, cors);
        }
        const id = await allocateMemberId(env.LIMIT_KV);
        const { hash, salt } = await hashPassword(password);
        const now = Date.now();
        const newUser = {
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
        await env.LIMIT_KV.put(`usr_${id}`, JSON.stringify(newUser));
        await env.LIMIT_KV.put(`uname_${lower}`, id);
        await ensureOfficialGroupKv(env.LIMIT_KV, id);
        return jsonRes(
          {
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
          },
          201,
          cors
        );
      }

      // Helper to validate media recipient/group permissions & block rules
      async function validateWorkerMediaDest(recipientId, groupId) {
        if (groupId) {
          const rawGrp = await env.LIMIT_KV.get(`grp_${groupId}`).catch(() => null);
          if (!rawGrp) return { ok: false, status: 404, error: 'Grup tidak ditemukan.' };
          const grp = safeJsonParse(rawGrp, null);
          if (!grp || !Array.isArray(grp.members) || !grp.members.includes(user.id)) return { ok: false, status: 403, error: 'Bukan anggota grup.' };
          const sendCheck = canSendInGroup({ userId: user.id, userRole: user.role, group: grp });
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
          const rec = await getUser(env.LIMIT_KV, recipientId);
          if (!rec) return { ok: false, status: 404, error: `ID ${recipientId} tidak ditemukan.` };
          if (Array.isArray(rec.blockedIds) && rec.blockedIds.includes(user.id)) {
            return { ok: false, status: 403, error: 'Tidak dapat mengirim media ke pengguna ini.' };
          }
        }
        return { ok: true };
      }

      // Authenticated Chunked Binary Media Relay (supports up to 300 MB; R2 preferred, raw KV binary fallback)
      if (path === '/api/media/init' && request.method === 'POST') {
        if (!(await checkKvRateLimit(env.LIMIT_KV, `media_${user.id}`, 300))) {
          return jsonRes({ error: 'Terlalu banyak unggahan media. Tunggu sebentar.' }, 429, cors);
        }
        const body = await request.json();
        const totalSize = Number(body.totalSize);
        if (!Number.isInteger(totalSize) || totalSize <= 0 || totalSize > MAX_MEDIA_RELAY_BYTES) {
          return jsonRes({ error: 'Ukuran berkas harus antara 1 byte hingga 300 MB.' }, 413, cors);
        }
        const reqChunk = Number(body.chunkSize || MEDIA_CHUNK_BYTES);
        const chunkSize =
          Number.isInteger(reqChunk) && reqChunk >= MIN_MEDIA_CHUNK_BYTES && reqChunk <= MAX_MEDIA_CHUNK_BYTES
            ? reqChunk
            : MEDIA_CHUNK_BYTES;
        const recipientId = typeof body.recipientId === 'string' && body.recipientId.trim() ? body.recipientId.trim() : undefined;
        const groupId = typeof body.groupId === 'string' && body.groupId.trim() ? body.groupId.trim() : undefined;
        const destCheck = await validateWorkerMediaDest(recipientId, groupId);
        if (!destCheck.ok) return jsonRes({ error: destCheck.error }, destCheck.status, cors);

        const mediaId = `md_${Date.now().toString(36)}${bytesToHex(crypto.getRandomValues(new Uint8Array(8)))}`;
        const totalChunks = Math.ceil(totalSize / chunkSize);
        const pending = {
          mediaId,
          ownerId: user.id,
          recipientId: groupId ? undefined : recipientId,
          groupId,
          declaredMime: sanitizeMediaMime(body.mime),
          verifiedMime: 'application/octet-stream',
          name: cleanText(body.name, 120) || 'media',
          totalSize,
          chunkSize,
          totalChunks,
          received: [],
          storage: env.MEDIA_BUCKET ? 'r2' : 'kv-bin',
          createdAt: Date.now(),
        };
        await env.LIMIT_KV.put(`med_${mediaId}_pending`, JSON.stringify(pending), { expirationTtl: 1800 });
        return jsonRes({ ok: true, mediaId, chunkSize, totalChunks }, 201, cors);
      }

      const chunkMatch = /^\/api\/media\/([A-Za-z0-9_-]{8,64})\/chunk\/(\d+)$/.exec(path);
      if (chunkMatch && request.method === 'PUT') {
        if (!(await checkKvRateLimit(env.LIMIT_KV, `media_${user.id}`, 300))) {
          return jsonRes({ error: 'Terlalu banyak unggahan bagian media. Tunggu sebentar.' }, 429, cors);
        }
        const mediaId = chunkMatch[1];
        const index = Number(chunkMatch[2]);
        const pendRaw = await env.LIMIT_KV.get(`med_${mediaId}_pending`);
        if (!pendRaw) {
          return jsonRes({ error: 'Sesi unggahan tidak ditemukan atau sudah kedaluwarsa.' }, 404, cors);
        }
        const pending = safeJsonParse(pendRaw, null);
        if (!pending || !Array.isArray(pending.received)) {
          return jsonRes({ error: 'Sesi unggahan tidak valid. Ulangi unggahan.' }, 400, cors);
        }
        if (pending.ownerId !== user.id) {
          return jsonRes({ error: 'Tidak memiliki izin mengunggah bagian berkas ini.' }, 403, cors);
        }
        if (!Number.isInteger(index) || index < 0 || index >= pending.totalChunks) {
          return jsonRes({ error: 'Indeks bagian unggahan di luar batas.' }, 400, cors);
        }
        const buf = await request.arrayBuffer();
        const expectedLen = Math.min(pending.chunkSize, pending.totalSize - index * pending.chunkSize);
        if (buf.byteLength !== expectedLen || buf.byteLength === 0) {
          return jsonRes({ error: 'Ukuran bagian berkas tidak sesuai.' }, 400, cors);
        }
        if (index === 0) {
          pending.verifiedMime = verifySafeMediaMimeBytes(new Uint8Array(buf.slice(0, 128)), pending.declaredMime);
        }
        if (pending.storage === 'r2' && env.MEDIA_BUCKET) {
          await env.MEDIA_BUCKET.put(`media/${mediaId}/c_${index}`, buf, {
            httpMetadata: { contentType: pending.verifiedMime },
          });
        } else {
          await env.LIMIT_KV.put(`med_${mediaId}_b_${index}`, buf, { expirationTtl: MEDIA_TTL_SEC });
        }
        if (!pending.received.includes(index)) pending.received.push(index);
        await env.LIMIT_KV.put(`med_${mediaId}_pending`, JSON.stringify(pending), { expirationTtl: 1800 });
        return jsonRes({ ok: true, index, receivedCount: pending.received.length, totalChunks: pending.totalChunks }, 200, cors);
      }

      const completeMatch = /^\/api\/media\/([A-Za-z0-9_-]{8,64})\/complete$/.exec(path);
      if (completeMatch && request.method === 'POST') {
        const mediaId = completeMatch[1];
        const pendRaw = await env.LIMIT_KV.get(`med_${mediaId}_pending`);
        if (!pendRaw) {
          return jsonRes({ error: 'Sesi unggahan tidak ditemukan atau sudah selesai.' }, 404, cors);
        }
        const pending = safeJsonParse(pendRaw, null);
        if (!pending) {
          return jsonRes({ error: 'Sesi unggahan tidak valid.' }, 400, cors);
        }
        if (pending.ownerId !== user.id) {
          return jsonRes({ error: 'Tidak memiliki izin menyelesaikan unggahan ini.' }, 403, cors);
        }
        if (!Array.isArray(pending.received) || pending.received.length !== pending.totalChunks) {
          return jsonRes({ error: 'Sebagian berkas belum selesai diunggah.' }, 400, cors);
        }
        const meta = {
          mediaId,
          ownerId: pending.ownerId,
          recipientId: pending.recipientId,
          groupId: pending.groupId,
          mime: pending.verifiedMime,
          name: pending.name,
          size: pending.totalSize,
          chunks: pending.totalChunks,
          storage: pending.storage,
          createdAt: Date.now(),
        };
        await env.LIMIT_KV.put(`med_${mediaId}_meta`, JSON.stringify(meta), { expirationTtl: MEDIA_TTL_SEC });
        await env.LIMIT_KV.delete(`med_${mediaId}_pending`);
        return jsonRes({ ok: true, mediaId, mime: meta.mime, name: meta.name, size: meta.size }, 201, cors);
      }

      // Legacy single-request base64 upload (kept for backwards compatibility)
      if (path === '/api/media/upload' && request.method === 'POST') {
        if (!(await checkKvRateLimit(env.LIMIT_KV, `media_${user.id}`, 300))) {
          return jsonRes({ error: 'Terlalu banyak unggahan media. Tunggu sebentar.' }, 429, cors);
        }
        const body = await request.json();
        const mediaId = `md_${Date.now().toString(36)}${bytesToHex(crypto.getRandomValues(new Uint8Array(8)))}`;
        const rawData = typeof body.dataBase64 === 'string' ? body.dataBase64 : '';
        const b64 = rawData.includes(',') ? rawData.split(',')[1] : rawData;
        if (!b64) return jsonRes({ error: 'Data media kosong.' }, 400, cors);

        const recipientId = typeof body.recipientId === 'string' && body.recipientId.trim() ? body.recipientId.trim() : undefined;
        const groupId = typeof body.groupId === 'string' && body.groupId.trim() ? body.groupId.trim() : undefined;
        const destCheck = await validateWorkerMediaDest(recipientId, groupId);
        if (!destCheck.ok) return jsonRes({ error: destCheck.error }, destCheck.status, cors);

        const approxBytes = Math.floor((b64.length * 3) / 4);
        if (approxBytes === 0 || approxBytes > MAX_MEDIA_RELAY_BYTES) {
          return jsonRes({ error: 'Ukuran berkas melebihi batas maksimal 300 MB.' }, 413, cors);
        }
        let headBytes;
        try {
          headBytes = base64ToBytes(b64.slice(0, 256));
        } catch {
          return jsonRes({ error: 'Format base64 media tidak valid.' }, 400, cors);
        }
        const chunks = Math.ceil(b64.length / MEDIA_CHUNK_CHARS);
        for (let i = 0; i < chunks; i++) {
          await env.LIMIT_KV.put(
            `med_${mediaId}_c_${i}`,
            b64.slice(i * MEDIA_CHUNK_CHARS, (i + 1) * MEDIA_CHUNK_CHARS),
            { expirationTtl: MEDIA_TTL_SEC }
          );
        }
        const mime = verifySafeMediaMimeBytes(headBytes, sanitizeMediaMime(body.mime));
        const name = cleanText(body.name, 120) || 'media';
        const meta = {
          mediaId,
          ownerId: user.id,
          recipientId: groupId ? undefined : recipientId,
          groupId,
          mime,
          name,
          size: approxBytes,
          chunks,
          storage: 'kv-b64',
          createdAt: Date.now(),
        };
        await env.LIMIT_KV.put(`med_${mediaId}_meta`, JSON.stringify(meta), { expirationTtl: MEDIA_TTL_SEC });
        return jsonRes({ ok: true, mediaId, mime, name, size: approxBytes }, 201, cors);
      }

      if (path.startsWith('/api/media/') && request.method === 'GET') {
        const mediaId = decodeURIComponent(path.slice('/api/media/'.length)).trim();
        if (!MEDIA_ID_PATTERN.test(mediaId)) {
          return jsonRes({ error: 'ID media tidak valid.' }, 400, cors);
        }
        const metaRaw = await env.LIMIT_KV.get(`med_${mediaId}_meta`);
        if (!metaRaw) {
          return jsonRes({ error: 'Berkas media tidak ditemukan atau telah kedaluwarsa.' }, 404, cors);
        }
        const meta = safeJsonParse(metaRaw, null);
        if (!meta) {
          return jsonRes({ error: 'Metadata media tidak valid.' }, 404, cors);
        }
        let allowed = meta.ownerId === user.id || meta.recipientId === user.id;
        if (!allowed && meta.groupId) {
          const rawGrp = await env.LIMIT_KV.get(`grp_${meta.groupId}`).catch(() => null);
          const grpObj = rawGrp ? safeJsonParse(rawGrp, null) : null;
          if (grpObj && Array.isArray(grpObj.members) && grpObj.members.includes(user.id)) allowed = true;
        }
        if (!allowed) {
          const now = Date.now();
          const parsedStories = safeJsonParse(await env.LIMIT_KV.get('stories_all').catch(() => null), []);
          const allStories = Array.isArray(parsedStories) ? parsedStories : [];
          const matchedStory = allStories.find(
            (s) => s && s.expiresAt > now && (s.mediaId === mediaId || s.musicMediaId === mediaId)
          );
          if (matchedStory) {
            const myBlocked = new Set(user.blockedIds || []);
            if (!myBlocked.has(matchedStory.authorId)) {
              const author = await getUser(env.LIMIT_KV, matchedStory.authorId);
              if (!author || !Array.isArray(author.blockedIds) || !author.blockedIds.includes(user.id)) {
                allowed = true;
              }
            }
          }
        }
        if (!allowed) {
          return jsonRes({ error: 'Anda tidak memiliki izin mengakses berkas ini.' }, 403, cors);
        }
        const isInlineSafe = SAFE_INLINE_MIME_PREFIXES.some((p) => meta.mime.startsWith(p));
        const headers = {
          ...cors,
          'Content-Type': meta.mime,
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'none'; sandbox",
          'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
          'Cross-Origin-Resource-Policy': 'same-origin',
          'X-Permitted-Cross-Domain-Policies': 'none',
          'Cache-Control': 'private, max-age=86400',
        };
        if (!isInlineSafe) {
          headers['Content-Disposition'] = `attachment; filename="${String(meta.name || 'file').replace(/["\\\r\n]/g, '_')}"`;
        }
        if (meta.storage === 'r2' && env.MEDIA_BUCKET) {
          const totalChunks = Number(meta.chunks || 0);
          headers['Content-Length'] = String(meta.size || 0);
          const stream = new ReadableStream({
            async start(controller) {
              for (let i = 0; i < totalChunks; i++) {
                const obj = await env.MEDIA_BUCKET.get(`media/${mediaId}/c_${i}`);
                if (!obj) {
                  controller.error(new Error('Chunk missing'));
                  return;
                }
                const arr = await obj.arrayBuffer();
                controller.enqueue(new Uint8Array(arr));
              }
              controller.close();
            },
          });
          return new Response(stream, { status: 200, headers });
        }
        if (meta.storage === 'kv-bin') {
          const totalChunks = Number(meta.chunks || 0);
          headers['Content-Length'] = String(meta.size || 0);
          const stream = new ReadableStream({
            async start(controller) {
              for (let i = 0; i < totalChunks; i++) {
                const arr = await env.LIMIT_KV.get(`med_${mediaId}_b_${i}`, 'arrayBuffer');
                if (!arr) {
                  controller.error(new Error('Chunk missing'));
                  return;
                }
                controller.enqueue(new Uint8Array(arr));
              }
              controller.close();
            },
          });
          return new Response(stream, { status: 200, headers });
        }
        // Legacy base64 KV fallback
        let fullB64 = '';
        for (let i = 0; i < (meta.chunks || 0); i++) {
          const chunk = await env.LIMIT_KV.get(`med_${mediaId}_c_${i}`);
          if (!chunk) return jsonRes({ error: 'Berkas media tidak lengkap atau kedaluwarsa.' }, 404, cors);
          fullB64 += chunk;
        }
        const bytes = base64ToBytes(fullB64);
        headers['Content-Length'] = String(bytes.byteLength);
        return new Response(bytes, { status: 200, headers });
      }

      if (path === '/api/messages/typing' && request.method === 'POST') {
        const body = await request.json();
        const targetId = String(body.targetId || '').trim();
        if (targetId) {
          const now = Date.now();
          pruneMapIfLarge(memTypingMap, 2000, now);
          const tk = `typing_${targetId}_${user.id}`;
          const last = memTypingMap.get(tk) || 0;
          if (now - last >= 1800) {
            memTypingMap.set(tk, now);
            await kvPutSafe(env.LIMIT_KV, tk, '1', { expirationTtl: 60 });
          }
        }
        return jsonRes({ ok: true }, 200, cors);
      }

      // Encrypted WebRTC P2P & Group Call Signaling (atomic per-signal KV keys — zero race overwrites!)
      if (path === '/api/calls/signal' && request.method === 'POST') {
        if (!(await checkKvRateLimit(env.LIMIT_KV, `call_${user.id}`, 300))) {
          return jsonRes({ error: 'Terlalu banyak sinyal panggilan.' }, 429, cors);
        }
        const body = await request.json();
        const callId = typeof body.callId === 'string' ? body.callId.trim() : '';
        const kind = body.kind === 'video' ? 'video' : 'voice';
        const signalType = String(body.signalType || '');
        const groupId = typeof body.groupId === 'string' && body.groupId.trim().startsWith('grp_') ? body.groupId.trim() : '';
        if (!CALL_ID_PATTERN.test(callId) || !['offer', 'answer', 'ice', 'ringing', 'reject', 'hangup'].includes(signalType)) {
          return jsonRes({ error: 'Sinyal panggilan tidak valid.' }, 400, cors);
        }
        const callSignal = { callId, kind, signalType, ...(groupId ? { groupId } : {}) };
        if (signalType === 'offer' || signalType === 'answer') {
          if (typeof body.sdp !== 'string' || body.sdp.length > 24_000 || !body.sdp.trimStart().startsWith('v=0')) {
            return jsonRes({ error: 'Payload SDP panggilan tidak valid.' }, 400, cors);
          }
          callSignal.sdp = body.sdp;
        }
        if (signalType === 'ice' && body.candidate && typeof body.candidate === 'object') {
          const c = body.candidate;
          if (typeof c.candidate === 'string' && c.candidate.length <= 2048 && c.candidate.startsWith('candidate:')) {
            callSignal.candidate = {
              candidate: c.candidate,
              sdpMid: typeof c.sdpMid === 'string' ? c.sdpMid.slice(0, 32) : null,
              sdpMLineIndex: typeof c.sdpMLineIndex === 'number' && Number.isInteger(c.sdpMLineIndex) && c.sdpMLineIndex >= 0 ? c.sdpMLineIndex : null,
            };
          } else {
            return jsonRes({ error: 'Kandidat ICE tidak valid.' }, 400, cors);
          }
        }
        const randSuffix = bytesToHex(crypto.getRandomValues(new Uint8Array(4)));
        if (groupId) {
          const rawGrp = await env.LIMIT_KV.get(`grp_${groupId}`).catch(() => null);
          if (!rawGrp) return jsonRes({ error: 'Grup tidak ditemukan.' }, 404, cors);
          const grp = safeJsonParse(rawGrp, null);
          if (!grp || !Array.isArray(grp.members) || !grp.members.includes(user.id)) {
            return jsonRes({ error: 'Anda bukan anggota grup ini.' }, 403, cors);
          }
          const rawTarget = typeof body.targetId === 'string' ? body.targetId.trim() : '';
          const recipients =
            rawTarget && rawTarget !== groupId && rawTarget !== user.id && grp.members.includes(rawTarget)
              ? [rawTarget]
              : grp.members.filter((mid) => mid !== user.id && mid !== SYSTEM_BOT_ID);
          if (signalType === 'offer' && !(await allowCallOfferKv(env.LIMIT_KV, user.id, groupId))) {
            return jsonRes({ error: 'Terlalu sering memulai panggilan. Tunggu sebentar.' }, 429, cors);
          }
          const now = Date.now();
          let delivered = 0;
          for (const rid of recipients) {
            const targetUser = await getUser(env.LIMIT_KV, rid);
            if (!targetUser || isUserBanned(targetUser)) continue;
            if (Array.isArray(targetUser.blockedIds) && targetUser.blockedIds.includes(user.id)) continue;
            await writeCallSignalKv(env.LIMIT_KV, rid, {
              fromId: user.id,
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
          return jsonRes({ ok: true, groupId, recipients: delivered }, 200, cors);
        }
        const check = validateContactSearchId(body.targetId, user.id);
        if (!check.ok) return jsonRes({ error: check.error }, 400, cors);
        const targetUser = check.targetId === SYSTEM_BOT_ID ? null : await getUser(env.LIMIT_KV, check.targetId);
        if (!targetUser) {
          return jsonRes({ error: 'Pengguna tidak ditemukan.' }, 404, cors);
        }
        if (Array.isArray(targetUser.blockedIds) && targetUser.blockedIds.includes(user.id)) {
          return jsonRes({ error: 'Panggilan tidak dapat terhubung karena Anda diblokir.' }, 403, cors);
        }
        if (isUserBanned(targetUser)) {
          return jsonRes({ error: 'Pengguna sedang tidak dapat menerima panggilan.' }, 403, cors);
        }
        if (signalType === 'offer' && !(await allowCallOfferKv(env.LIMIT_KV, user.id, check.targetId))) {
          return jsonRes({ error: 'Terlalu sering memanggil pengguna ini. Tunggu sebentar.' }, 429, cors);
        }
        const now = Date.now();
        await writeCallSignalKv(env.LIMIT_KV, check.targetId, {
          fromId: user.id,
          msgId: `call_${callId}_${now.toString(36)}_${randSuffix}`,
          p2pType: 'call_signal',
          callSignal,
          at: now,
        });
        return jsonRes({ ok: true }, 200, cors);
      }

      // Groups GET / POST
      if (path === '/api/groups' && request.method === 'GET') {
        return jsonRes({ groups: await getGroupsForUser(env.LIMIT_KV, user.id) }, 200, cors);
      }

      if (path === '/api/groups' && request.method === 'POST') {
        const body = await request.json();
        const name = cleanText(body.name, 40) || 'Grup Baru';
        const rawMembers = Array.isArray(body.members) ? body.members : [];
        const validMembers = [];
        for (const m of rawMembers) {
          const id = typeof m === 'string' ? m.replace(/\D/g, '') : '';
          if (isValidUserId(id) && (await getUser(env.LIMIT_KV, id))) validMembers.push(id);
        }
        const members = Array.from(new Set([user.id, ...validMembers])).slice(0, 100);
        const groupId = `grp_${Date.now().toString(36)}${bytesToHex(crypto.getRandomValues(new Uint8Array(3)))}`;
        const grp = {
          groupId,
          name,
          ownerId: user.id,
          admins: [user.id],
          members,
          botEnabled: true,
          antiKudeta: true,
          botAllowAll: false,
          onlyAdminChat: false,
          mutedIds: [],
          allowedIds: [],
          createdAt: Date.now(),
        };
        await env.LIMIT_KV.put(`grp_${groupId}`, JSON.stringify(grp));
        await Promise.all(members.map((mid) => addGroupToUser(env.LIMIT_KV, mid, groupId)));
        const welcomeText =
          `🛡️ [BOT GRUP AKTIF]\nGrup "${name}" berhasil dibuat.\n` +
          `Selamat datang: ${members.map((id) => `ID ${id}`).join(', ')}! Proteksi Anti-Kudeta otomatis aktif.`;
        const botMsgId = `bot_${Date.now().toString(36)}${bytesToHex(crypto.getRandomValues(new Uint8Array(2)))}`;
        await broadcastToGroup(
          env.LIMIT_KV,
          grp,
          { fromId: SYSTEM_BOT_ID, msgId: botMsgId, p2pType: 'new', kind: 'text', text: welcomeText, at: Date.now() },
          user.id
        );
        return jsonRes({ ok: true, group: grp, welcomeText, botMsgId }, 201, cors);
      }

      // Group actions
      if (path.startsWith('/api/groups/') && path.endsWith('/action') && request.method === 'POST') {
        const groupId = decodeURIComponent(path.replace('/api/groups/', '').replace('/action', '')).trim();
        const rawGrp = await env.LIMIT_KV.get(`grp_${groupId}`).catch(() => null);
        if (!rawGrp) return jsonRes({ error: 'Grup tidak ditemukan.' }, 404, cors);
        const grp = safeJsonParse(rawGrp, null);
        if (!grp || !Array.isArray(grp.members) || !grp.members.includes(user.id)) return jsonRes({ error: 'Bukan anggota grup.' }, 403, cors);
        const body = await request.json();
        const subAction = String(body.subAction || '');
        const targetId = String(body.targetId || '').replace(/\D/g, '');
        const isOwner = user.id === grp.ownerId || user.role === 'OWNER';
        const isAdmin = isOwner || (grp.admins || []).includes(user.id);

        if (subAction === 'leave') {
          if (grp.isOfficial || groupId === OFFICIAL_GROUP_ID) {
            return jsonRes({ error: 'Anda tidak dapat keluar dari grup pengumuman resmi XZ OFFICIAL.' }, 403, cors);
          }
          if (user.id === grp.ownerId && grp.members.length > 1) {
            return jsonRes({ error: 'Owner tidak dapat keluar selama masih ada anggota lain.' }, 400, cors);
          }
          grp.members = grp.members.filter((id) => id !== user.id);
          grp.admins = grp.admins.filter((id) => id !== user.id);
          await removeGroupFromUser(env.LIMIT_KV, user.id, groupId);
          if (grp.members.length === 0) {
            await env.LIMIT_KV.delete(`grp_${groupId}`);
          } else {
            await env.LIMIT_KV.put(`grp_${groupId}`, JSON.stringify(grp));
            if (grp.botEnabled) {
              await broadcastToGroup(env.LIMIT_KV, grp, {
                fromId: SYSTEM_BOT_ID,
                msgId: `bot_${Date.now().toString(36)}`,
                p2pType: 'new',
                kind: 'text',
                text: `👋 ID ${user.id} telah keluar dari grup.`,
                at: Date.now(),
              });
            }
          }
          return jsonRes({ ok: true, left: true, group: grp.members.length ? grp : null }, 200, cors);
        }

        if (!isAdmin) return jsonRes({ error: 'Hanya Admin atau Owner yang dapat mengatur grup.' }, 403, cors);
        let botAnnouncement = '';
        let coupTriggered = false;

        if (subAction === 'rename') {
          const nextName = cleanText(body.name, 40);
          if (!nextName) return jsonRes({ error: 'Nama grup tidak boleh kosong.' }, 400, cors);
          grp.name = nextName;
          if (grp.botEnabled) botAnnouncement = `✏️ Nama grup diubah menjadi "${nextName}" oleh ID ${user.id}.`;
        } else if (subAction === 'add_member') {
          if (!isValidUserId(targetId) || !(await getUser(env.LIMIT_KV, targetId))) {
            return jsonRes({ error: `ID ${targetId || '?'} belum terdaftar.` }, 404, cors);
          }
          if (!grp.members.includes(targetId)) {
            grp.members.push(targetId);
            await addGroupToUser(env.LIMIT_KV, targetId, groupId);
            if (grp.botEnabled) botAnnouncement = `👋 Selamat datang ID ${targetId} di grup "${grp.name}"!`;
          }
        } else if (subAction === 'promote') {
          if (!grp.members.includes(targetId)) return jsonRes({ error: 'Pengguna tidak berada di grup.' }, 404, cors);
          if (!grp.admins.includes(targetId)) {
            grp.admins.push(targetId);
            grp.mutedIds = (grp.mutedIds || []).filter((id) => id !== targetId);
            if (grp.botEnabled) botAnnouncement = `⬆️ ID ${targetId} sekarang telah diangkat menjadi Admin grup.`;
          }
        } else if (subAction === 'demote' || subAction === 'kick') {
          const evalResult = evaluateAntiCoup({
            action: subAction,
            actorId: user.id,
            actorGlobalRole: user.role,
            targetId,
            ownerId: grp.ownerId,
            admins: grp.admins,
            members: grp.members,
            botEnabled: grp.botEnabled,
            antiKudeta: grp.antiKudeta,
          });
          if (evalResult.outcome === 'forbidden') return jsonRes({ error: 'Tidak memiliki izin.' }, 403, cors);
          grp.admins = evalResult.nextAdmins;
          grp.members = evalResult.nextMembers;
          if (subAction === 'kick' && evalResult.outcome !== 'coup_blocked') {
            grp.mutedIds = (grp.mutedIds || []).filter((id) => id !== targetId);
            grp.allowedIds = (grp.allowedIds || []).filter((id) => id !== targetId);
            await removeGroupFromUser(env.LIMIT_KV, targetId, groupId);
          }
          if (evalResult.outcome === 'coup_blocked') {
            coupTriggered = true;
            botAnnouncement = `🚨 [ANTI-KUDETA TERDETEKSI!]\nID ${user.id} mencoba ${subAction} Admin ID ${targetId}! Otomatis ID ${user.id} diturunkan menjadi MEMBER!`;
          } else if (subAction === 'demote' && grp.botEnabled) {
            botAnnouncement = `⬇️ Owner menurunkan jabatan ID ${targetId} menjadi Member.`;
          } else if (subAction === 'kick' && grp.botEnabled) {
            botAnnouncement = `🚪 ID ${targetId} telah dikeluarkan dari grup.`;
          }
        } else if (subAction === 'toggle_bot') {
          if (!isOwner) return jsonRes({ error: 'Hanya Owner yang dapat mengatur Bot.' }, 403, cors);
          grp.botEnabled = Boolean(body.value);
          botAnnouncement = grp.botEnabled
            ? '🤖 Bot Penjaga Grup & Anti-Kudeta DIAKTIFKAN oleh Owner.'
            : '⏸️ Bot Penjaga Grup DINONAKTIFKAN oleh Owner.';
        } else if (subAction === 'toggle_bot_all') {
          if (!isOwner) return jsonRes({ error: 'Hanya Owner yang dapat mengubah izin ini.' }, 403, cors);
          grp.botAllowAll = Boolean(body.value);
          botAnnouncement = grp.botAllowAll
            ? '🔓 Owner mengizinkan SEMUA anggota memakai perintah bot (.MENU, .BRAT, .DARKTP).'
            : '🔒 Owner mengunci perintah bot hanya untuk OWNER & ADMIN.';
        } else if (subAction === 'toggle_ooa') {
          grp.onlyAdminChat = Boolean(body.value);
          grp.allowedIds = [];
          if (!grp.onlyAdminChat) grp.mutedIds = [];
          botAnnouncement = grp.onlyAdminChat
            ? '🔒 Mode .OOA ALL aktif! Hanya Owner & Admin yang dapat chat.'
            : '🔓 Mode .UOOA ALL aktif! Semua anggota dapat chat kembali.';
        } else if (subAction === 'unmute_member') {
          grp.mutedIds = (grp.mutedIds || []).filter((id) => id !== targetId);
          if (grp.onlyAdminChat && !(grp.allowedIds || []).includes(targetId)) {
            grp.allowedIds = [...(grp.allowedIds || []), targetId];
          }
          botAnnouncement = `🔊 ID ${targetId} diizinkan chat kembali oleh Bot.`;
        } else if (subAction === 'pin') {
          const msgId = cleanText(body.msgId, 48);
          const text = cleanText(body.text, 1500);
          if (!msgId || !text) return jsonRes({ error: 'Pesan pin tidak valid.' }, 400, cors);
          grp.pinnedMsg = { id: msgId, text, byId: user.id, at: Date.now() };
        } else if (subAction === 'unpin') {
          delete grp.pinnedMsg;
        } else {
          return jsonRes({ error: 'Aksi grup tidak dikenal.' }, 400, cors);
        }

        await env.LIMIT_KV.put(`grp_${groupId}`, JSON.stringify(grp));
        let botMsgId = '';
        if (botAnnouncement) {
          botMsgId = `bot_${Date.now().toString(36)}${bytesToHex(crypto.getRandomValues(new Uint8Array(2)))}`;
          await broadcastToGroup(
            env.LIMIT_KV,
            grp,
            { fromId: SYSTEM_BOT_ID, msgId: botMsgId, p2pType: 'new', kind: 'text', text: botAnnouncement, at: Date.now() },
            user.id
          );
        }
        return jsonRes({ ok: true, coupTriggered, botAnnouncement: botAnnouncement || undefined, botMsgId: botMsgId || undefined, group: grp }, 200, cors);
      }

      // Group Bot Command Runner (all 9 commands)
      if (path.startsWith('/api/groups/') && path.endsWith('/bot-command') && request.method === 'POST') {
        const groupId = decodeURIComponent(path.replace('/api/groups/', '').replace('/bot-command', '')).trim();
        const rawGrp = await env.LIMIT_KV.get(`grp_${groupId}`).catch(() => null);
        if (!rawGrp) return jsonRes({ error: 'Grup tidak ditemukan.' }, 404, cors);
        const grp = safeJsonParse(rawGrp, null);
        if (!grp || !Array.isArray(grp.members) || !grp.members.includes(user.id)) return jsonRes({ error: 'Bukan anggota grup.' }, 403, cors);
        if (!grp.botEnabled) return jsonRes({ error: 'Bot grup sedang dinonaktifkan oleh Owner.' }, 403, cors);

        const body = await request.json();
        const lang = body.lang === 'en' ? 'en' : 'id';
        const parsed = parseGroupBotCommand(body.text);
        if (!parsed) return jsonRes({ error: 'Perintah bot tidak dikenali. Ketik .MENU.' }, 400, cors);

        const isOwner = user.id === grp.ownerId || user.role === 'OWNER';
        const isAdmin = isOwner || (grp.admins || []).includes(user.id);
        const canPublic = isAdmin || Boolean(grp.botAllowAll);

        if (parsed.cmd === 'menu' || parsed.cmd === 'brat' || parsed.cmd === 'darktp') {
          if (!canPublic) return jsonRes({ error: 'Perintah bot saat ini hanya untuk Owner & Admin.' }, 403, cors);
          if (!isAdmin && (parsed.cmd === 'brat' || parsed.cmd === 'darktp')) {
            const check = canSendInGroup({ userId: user.id, userRole: user.role, group: grp });
            if (!check.allowed) {
              return jsonRes(
                {
                  error:
                    check.reason === 'muted'
                      ? 'Anda sedang dibisukan sementara.'
                      : 'Mode Owner & Admin saja (.OOA ALL).',
                },
                403,
                cors
              );
            }
          }
        } else if (!isAdmin) {
          return jsonRes({ error: 'Hanya Owner & Admin yang dapat menjalankan perintah ini.' }, 403, cors);
        }

        // Intentional 2-second thinking delay on all Group Guard Bot commands (including .RGB GB)
        await sleepMs(2000);

        const now = Date.now();
        const botMsgId = `bot_${now.toString(36)}${bytesToHex(crypto.getRandomValues(new Uint8Array(2)))}`;

        if (parsed.cmd === 'menu') {
          const replyText = buildBotMenuText(lang, Boolean(grp.botAllowAll));
          await broadcastToGroup(env.LIMIT_KV, grp, { fromId: SYSTEM_BOT_ID, msgId: botMsgId, p2pType: 'new', kind: 'text', text: replyText, at: now }, user.id);
          return jsonRes({ ok: true, cmd: 'menu', botMsgId, replyText, group: grp }, 200, cors);
        }
        if (parsed.cmd === 'brat') {
          const stkMsgId = `brat_${now.toString(36)}${bytesToHex(crypto.getRandomValues(new Uint8Array(2)))}`;
          await broadcastToGroup(env.LIMIT_KV, grp, { fromId: SYSTEM_BOT_ID, msgId: stkMsgId, p2pType: 'new', kind: 'sticker', text: parsed.text, bratText: parsed.text, at: now }, user.id);
          return jsonRes({ ok: true, cmd: 'brat', stkMsgId, bratText: parsed.text, group: grp }, 200, cors);
        }
        if (parsed.cmd === 'darktp') {
          const pinText = parsed.text.slice(0, 240);
          const replyText = lang === 'en' ? `📢 [PINNED ANNOUNCEMENT]\n${pinText}` : `📢 [PENGUMUMAN — DI-PIN]\n${pinText}`;
          grp.pinnedMsg = { id: botMsgId, text: pinText, byId: user.id, at: now };
          await env.LIMIT_KV.put(`grp_${groupId}`, JSON.stringify(grp));
          await broadcastToGroup(env.LIMIT_KV, grp, { fromId: SYSTEM_BOT_ID, msgId: botMsgId, p2pType: 'new', kind: 'text', text: replyText, at: now }, user.id);
          return jsonRes({ ok: true, cmd: 'darktp', botMsgId, replyText, group: grp }, 200, cors);
        }
        if (parsed.cmd === 'rgb') {
          if (grp.isOfficial || groupId === OFFICIAL_GROUP_ID) {
            return jsonRes({ error: 'Grup resmi XZ OFFICIAL tidak dapat dihapus.' }, 403, cors);
          }
          if (!isOwner) return jsonRes({ error: 'Hanya Owner grup yang dapat menghapus grup (.RGB GB).' }, 403, cors);
          await broadcastToGroup(env.LIMIT_KV, grp, { fromId: SYSTEM_BOT_ID, msgId: botMsgId, p2pType: 'group_deleted', kind: 'text', text: `🗑️ Grup "${grp.name}" telah dihapus permanen oleh Owner.`, at: now }, user.id);
          await Promise.all(grp.members.map((mid) => removeGroupFromUser(env.LIMIT_KV, mid, groupId)));
          await env.LIMIT_KV.delete(`grp_${groupId}`);
          return jsonRes({ ok: true, cmd: 'rgb', deletedGroupId: groupId, botMsgId }, 200, cors);
        }
        if (parsed.cmd === 'rac') {
          const replyText =
            lang === 'en'
              ? `🧹 All messages in "${grp.name}" have been permanently cleared for everyone by ID ${user.id}.`
              : `🧹 Seluruh pesan di grup "${grp.name}" telah dihapus permanen untuk semua anggota oleh ID ${user.id}.`;
          await broadcastToGroup(
            env.LIMIT_KV,
            grp,
            { fromId: SYSTEM_BOT_ID, msgId: botMsgId, p2pType: 'group_cleared', kind: 'text', text: replyText, at: now },
            user.id
          );
          return jsonRes({ ok: true, cmd: 'rac', clearedGroupId: groupId, botMsgId, replyText, group: grp }, 200, cors);
        }
        if (parsed.cmd === 'ad') {
          let candidateIds = parsed.target;
          if (parsed.target === 'all') {
            const parsedCMap = safeJsonParse(await env.LIMIT_KV.get(`contacts_${user.id}`).catch(() => null), {});
            const cMap = parsedCMap && typeof parsedCMap === 'object' && !Array.isArray(parsedCMap) ? parsedCMap : {};
            candidateIds = Object.keys(cMap).filter((id) => id !== SYSTEM_BOT_ID && isValidUserId(id));
          }
          const added = [];
          const already = [];
          const missing = [];
          for (const targetId of candidateIds) {
            if (targetId === SYSTEM_BOT_ID || !isValidUserId(targetId) || !(await getUser(env.LIMIT_KV, targetId))) {
              missing.push(targetId);
              continue;
            }
            if (grp.members.includes(targetId)) {
              already.push(targetId);
              continue;
            }
            grp.members.push(targetId);
            await addGroupToUser(env.LIMIT_KV, targetId, groupId);
            added.push(targetId);
          }
          if (added.length === 0 && parsed.target === 'all') {
            return jsonRes({ ok: true, cmd: 'ad', botMsgId, replyText: 'ℹ️ Semua kontak tersimpanmu sudah ada di grup ini.', group: grp }, 200, cors);
          }
          if (added.length === 0) {
            if (missing.length === candidateIds.length) {
              return jsonRes({ error: `ID tidak ditemukan: ${missing.map((i) => `ID ${i}`).join(', ')}.` }, 404, cors);
            }
            return jsonRes({ ok: true, cmd: 'ad', botMsgId, replyText: `ℹ️ Sudah di grup: ${already.map((i) => `ID ${i}`).join(', ')}.`, group: grp }, 200, cors);
          }
          await env.LIMIT_KV.put(`grp_${groupId}`, JSON.stringify(grp));
          const replyText =
            `✅ Berhasil ditambahkan ke "${grp.name}": ${added.map((i) => `ID ${i}`).join(', ')}` +
            (missing.length ? `\nTidak ditemukan: ${missing.map((i) => `ID ${i}`).join(', ')}` : '');
          await broadcastToGroup(env.LIMIT_KV, grp, { fromId: SYSTEM_BOT_ID, msgId: botMsgId, p2pType: 'new', kind: 'text', text: replyText, at: now }, user.id);
          return jsonRes({ ok: true, cmd: 'ad', botMsgId, replyText, group: grp }, 200, cors);
        }
        if (parsed.cmd === 'adm') {
          const candidateIds = parsed.target === 'all'
            ? grp.members.filter((id) => id !== SYSTEM_BOT_ID && id !== grp.ownerId && !grp.admins.includes(id))
            : parsed.target;
          const promoted = [];
          const skipped = [];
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
            return jsonRes({ ok: true, cmd: 'adm', botMsgId, replyText: parsed.target === 'all' ? 'ℹ️ Semua anggota sudah menjadi Admin.' : `ℹ️ Tidak ada anggota baru yang diangkat.`, group: grp }, 200, cors);
          }
          await env.LIMIT_KV.put(`grp_${groupId}`, JSON.stringify(grp));
          const replyText =
            `⬆️ Diangkat menjadi Admin via .ADM: ${promoted.map((i) => `ID ${i}`).join(', ')}` +
            (skipped.length ? `\nTidak ada di grup: ${skipped.map((i) => `ID ${i}`).join(', ')}` : '');
          await broadcastToGroup(env.LIMIT_KV, grp, { fromId: SYSTEM_BOT_ID, msgId: botMsgId, p2pType: 'new', kind: 'text', text: replyText, at: now }, user.id);
          return jsonRes({ ok: true, cmd: 'adm', botMsgId, replyText, group: grp }, 200, cors);
        }
        if (parsed.cmd === 'radm') {
          const candidateIds = parsed.target === 'all'
            ? grp.admins.filter((id) => id !== grp.ownerId && id !== SYSTEM_BOT_ID)
            : parsed.target;
          if (candidateIds.length === 0 && parsed.target === 'all') {
            return jsonRes({ ok: true, cmd: 'radm', botMsgId, replyText: 'ℹ️ Tidak ada Admin lain yang dapat dicabut.', group: grp }, 200, cors);
          }
          const demoted = [];
          const missing = [];
          let coupTriggered = false;
          let coupTarget = '';
          for (const targetId of candidateIds) {
            if (targetId === SYSTEM_BOT_ID || !grp.members.includes(targetId)) {
              missing.push(targetId);
              continue;
            }
            const ev = evaluateAntiCoup({ action: 'demote', actorId: user.id, actorGlobalRole: user.role, targetId, ownerId: grp.ownerId, admins: grp.admins, members: grp.members, botEnabled: grp.botEnabled, antiKudeta: grp.antiKudeta });
            if (ev.outcome === 'coup_blocked') {
              grp.admins = ev.nextAdmins;
              coupTriggered = true;
              coupTarget = targetId;
              break;
            }
            if (ev.outcome === 'forbidden') return jsonRes({ error: 'Hanya Owner grup yang dapat mencabut Admin.' }, 403, cors);
            if (grp.admins.includes(targetId)) demoted.push(targetId);
            grp.admins = ev.nextAdmins;
          }
          const replyText = coupTriggered
            ? `🚨 [ANTI-KUDETA TERDETEKSI!]\nID ${user.id} mencoba mencabut Admin ID ${coupTarget} via .RADM! ID ${user.id} diturunkan menjadi MEMBER!`
            : demoted.length
              ? `⬇️ Jabatan Admin dicabut via .RADM: ${demoted.map((i) => `ID ${i}`).join(', ')}` +
                (missing.length ? `\nTidak ada di grup: ${missing.map((i) => `ID ${i}`).join(', ')}` : '')
              : 'ℹ️ Tidak ada jabatan Admin yang berubah.';
          if (coupTriggered || demoted.length) {
            await env.LIMIT_KV.put(`grp_${groupId}`, JSON.stringify(grp));
            await broadcastToGroup(env.LIMIT_KV, grp, { fromId: SYSTEM_BOT_ID, msgId: botMsgId, p2pType: 'new', kind: 'text', text: replyText, at: now }, user.id);
          }
          return jsonRes({ ok: true, cmd: 'radm', coupTriggered, botMsgId, replyText, group: grp }, 200, cors);
        }
        if (parsed.cmd === 'ooa') {
          if (parsed.target === 'all') {
            grp.onlyAdminChat = true;
            grp.allowedIds = [];
            await env.LIMIT_KV.put(`grp_${groupId}`, JSON.stringify(grp));
            const replyText = '🔒 [CHAT DIKUNCI — .OOA ALL]\nHanya Owner & Admin yang dapat chat. Anggota tetap bisa melihat semua aktivitas.';
            await broadcastToGroup(env.LIMIT_KV, grp, { fromId: SYSTEM_BOT_ID, msgId: botMsgId, p2pType: 'new', kind: 'text', text: replyText, at: now }, user.id);
            return jsonRes({ ok: true, cmd: 'ooa', botMsgId, replyText, group: grp }, 200, cors);
          }
          const muted = [];
          const protectedIds = [];
          const missing = [];
          grp.mutedIds = grp.mutedIds || [];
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
            return jsonRes({ error: protectedIds.length ? 'Owner, Admin & Bot tidak dapat dibisukan dengan .OOA.' : `ID tidak ada di grup: ${missing.map((i) => `ID ${i}`).join(', ')}.` }, protectedIds.length ? 403 : 404, cors);
          }
          await env.LIMIT_KV.put(`grp_${groupId}`, JSON.stringify(grp));
          const replyText = `🔇 Dibisukan via .OOA: ${muted.map((i) => `ID ${i}`).join(', ')}`;
          await broadcastToGroup(env.LIMIT_KV, grp, { fromId: SYSTEM_BOT_ID, msgId: botMsgId, p2pType: 'new', kind: 'text', text: replyText, at: now }, user.id);
          return jsonRes({ ok: true, cmd: 'ooa', botMsgId, replyText, group: grp }, 200, cors);
        }
        if (parsed.cmd === 'uooa') {
          if (parsed.target === 'all') {
            grp.onlyAdminChat = false;
            grp.mutedIds = [];
            grp.allowedIds = [];
            await env.LIMIT_KV.put(`grp_${groupId}`, JSON.stringify(grp));
            const replyText = '🔓 [CHAT DIBUKA — .UOOA ALL]\nSemua anggota sekarang dapat mengirim pesan kembali!';
            await broadcastToGroup(env.LIMIT_KV, grp, { fromId: SYSTEM_BOT_ID, msgId: botMsgId, p2pType: 'new', kind: 'text', text: replyText, at: now }, user.id);
            return jsonRes({ ok: true, cmd: 'uooa', botMsgId, replyText, group: grp }, 200, cors);
          }
          const unmuted = [];
          const missing = [];
          for (const targetId of parsed.target) {
            if (targetId === SYSTEM_BOT_ID || !grp.members.includes(targetId)) {
              missing.push(targetId);
              continue;
            }
            grp.mutedIds = (grp.mutedIds || []).filter((id) => id !== targetId);
            if (grp.onlyAdminChat) grp.allowedIds = Array.from(new Set([...(grp.allowedIds || []), targetId]));
            unmuted.push(targetId);
          }
          if (unmuted.length === 0) return jsonRes({ error: `ID tidak ada di grup: ${missing.map((i) => `ID ${i}`).join(', ')}.` }, 404, cors);
          await env.LIMIT_KV.put(`grp_${groupId}`, JSON.stringify(grp));
          const replyText = grp.onlyAdminChat
            ? `🔊 Diizinkan chat via .UOOA: ${unmuted.map((i) => `ID ${i}`).join(', ')}`
            : `🔊 Sudah tidak dibisukan via .UOOA: ${unmuted.map((i) => `ID ${i}`).join(', ')}`;
          await broadcastToGroup(env.LIMIT_KV, grp, { fromId: SYSTEM_BOT_ID, msgId: botMsgId, p2pType: 'new', kind: 'text', text: replyText, at: now }, user.id);
          return jsonRes({ ok: true, cmd: 'uooa', botMsgId, replyText, group: grp }, 200, cors);
        }
        // .HO kick (single ID, stacked IDs, or ALL)
        const hoCandidates = parsed.target === 'all'
          ? isOwner
            ? grp.members.filter((id) => id !== grp.ownerId && id !== user.id && id !== SYSTEM_BOT_ID)
            : grp.members.filter((id) => id !== grp.ownerId && id !== user.id && id !== SYSTEM_BOT_ID && !grp.admins.includes(id))
          : parsed.target;
        if (hoCandidates.length === 0 && parsed.target === 'all') {
          return jsonRes({ ok: true, cmd: 'ho', botMsgId, replyText: 'ℹ️ Tidak ada anggota yang dapat dikeluarkan dari grup ini.', group: grp }, 200, cors);
        }
        const kicked = [];
        const missingHo = [];
        let coupTriggered = false;
        let coupTarget = '';
        for (const targetId of hoCandidates) {
          if (targetId === SYSTEM_BOT_ID || !grp.members.includes(targetId)) {
            missingHo.push(targetId);
            continue;
          }
          const ev = evaluateAntiCoup({ action: 'kick', actorId: user.id, actorGlobalRole: user.role, targetId, ownerId: grp.ownerId, admins: grp.admins, members: grp.members, botEnabled: grp.botEnabled, antiKudeta: grp.antiKudeta });
          if (ev.outcome === 'coup_blocked') {
            grp.admins = ev.nextAdmins;
            coupTriggered = true;
            coupTarget = targetId;
            break;
          }
          if (ev.outcome === 'forbidden') return jsonRes({ error: 'Tidak memiliki izin mengeluarkan Owner.' }, 403, cors);
          grp.admins = ev.nextAdmins;
          grp.members = ev.nextMembers;
          grp.mutedIds = (grp.mutedIds || []).filter((id) => id !== targetId);
          grp.allowedIds = (grp.allowedIds || []).filter((id) => id !== targetId);
          await removeGroupFromUser(env.LIMIT_KV, targetId, groupId);
          kicked.push(targetId);
        }
        if (!coupTriggered && kicked.length === 0) {
          return jsonRes({ error: `ID tidak ada di grup: ${missingHo.map((i) => `ID ${i}`).join(', ')}.` }, 404, cors);
        }
        await env.LIMIT_KV.put(`grp_${groupId}`, JSON.stringify(grp));
        const replyText = coupTriggered
          ? `🚨 [ANTI-KUDETA TERDETEKSI!]\nID ${user.id} mencoba mengeluarkan Admin ID ${coupTarget} via .HO! ID ${user.id} diturunkan menjadi MEMBER!`
          : `🚪 Dihapus & dikeluarkan dari "${grp.name}": ${kicked.map((i) => `ID ${i}`).join(', ')}` +
            (missingHo.length ? `\nTidak ada di grup: ${missingHo.map((i) => `ID ${i}`).join(', ')}` : '');
        await broadcastToGroup(env.LIMIT_KV, grp, { fromId: SYSTEM_BOT_ID, msgId: botMsgId, p2pType: 'new', kind: 'text', text: replyText, at: now }, user.id);
        return jsonRes({ ok: true, cmd: 'ho', coupTriggered, botMsgId, replyText, group: grp }, 200, cors);
      }

      // Group send (enforces .OOA / mute)
      if (path.startsWith('/api/groups/') && path.endsWith('/send') && request.method === 'POST') {
        const groupId = decodeURIComponent(path.replace('/api/groups/', '').replace('/send', '')).trim();
        const rawGrp = await env.LIMIT_KV.get(`grp_${groupId}`).catch(() => null);
        if (!rawGrp) return jsonRes({ error: 'Grup tidak ditemukan.' }, 404, cors);
        const grp = safeJsonParse(rawGrp, null);
        if (!grp || !Array.isArray(grp.members) || !grp.members.includes(user.id)) return jsonRes({ error: 'Bukan anggota grup.' }, 403, cors);
        const body = await request.json();
        const p2pType = sanitizeP2pType(body.p2pType);
        if (p2pType === 'new' || p2pType === 'edit') {
          const check = canSendInGroup({ userId: user.id, userRole: user.role, group: grp });
          if (!check.allowed) {
            return jsonRes(
              {
                error:
                  check.reason === 'official_only'
                    ? 'Hanya Owner, Tangan Kanan, dan Tangan Kiri yang dapat mengirim pesan di XZ OFFICIAL.'
                    : check.reason === 'muted'
                      ? 'Anda sedang dibisukan sementara di grup ini oleh Owner/Admin.'
                      : 'Mode Owner & Admin saja (.OOA ALL). Anda tetap dapat melihat semua aktivitas grup.',
              },
              403,
              cors
            );
          }
        }
        const kind = sanitizeMessageKind(body.kind);
        const enc = sanitizeRelayEnvelope(body.enc);
        const text = cleanText(body.text, 4000);
        if ((p2pType === 'edit' || (p2pType === 'new' && kind === 'text')) && !text && !enc) {
          return jsonRes({ error: 'Pesan tidak boleh kosong.' }, 400, cors);
        }
        const rawMediaId = typeof body.mediaId === 'string' ? body.mediaId.trim() : '';
        const validMediaId = MEDIA_ID_PATTERN.test(rawMediaId) ? rawMediaId : undefined;
        const mediaMetaRaw = validMediaId ? await env.LIMIT_KV.get(`med_${validMediaId}_meta`).catch(() => null) : null;
        const mediaMeta = mediaMetaRaw ? safeJsonParse(mediaMetaRaw, null) : null;
        if (validMediaId && mediaMeta && mediaMeta.ownerId !== user.id) {
          return jsonRes({ error: 'Anda tidak memiliki izin menggunakan media ini.' }, 403, cors);
        }
        const msgId = cleanText(body.msgId, 48) || crypto.randomUUID();
        await broadcastToGroup(env.LIMIT_KV, grp, {
          fromId: user.id,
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
          mediaSize: mediaMeta ? mediaMeta.size : typeof body.mediaSize === 'number' && body.mediaSize >= 0 ? Math.min(body.mediaSize, MAX_MEDIA_RELAY_BYTES) : undefined,
          stickerMeta: sanitizeStickerMeta(body.stickerMeta),
          poll: sanitizePollPayload(body.poll),
          at: Date.now(),
        });
        return jsonRes({ ok: true, msgId }, 200, cors);
      }

      // Sync queue + atomic call signals + atomic relay messages + groups + typing + fresh user quota
      if (path === '/api/messages/sync' && request.method === 'GET') {
        const inCall = url.searchParams.get('inCall') === '1';
        const [callIncoming, relayIncoming] = await Promise.all([
          drainCallSignalsKv(env.LIMIT_KV, user.id, inCall),
          drainRelayEventsKv(env.LIMIT_KV, user.id),
        ]);
        const incoming = callIncoming.length > 0 ? [...callIncoming, ...relayIncoming] : relayIncoming;
        const activeChatWith = String(url.searchParams.get('activeChatWith') || '').trim();
        let isPartnerTyping = false;
        const typingPeers = [];
        if (activeChatWith && activeChatWith !== 'XZURE_AI' && !isGroupId(activeChatWith)) {
          if (await env.LIMIT_KV.get(`typing_${user.id}_${activeChatWith}`)) {
            isPartnerTyping = true;
            typingPeers.push(activeChatWith);
          }
        }
        return jsonRes(
          {
            incoming,
            isPartnerTyping,
            typingPeers,
            groupTyping: {},
            groups: await getGroupsForUser(env.LIMIT_KV, user.id),
            user: await serializeUser(env.LIMIT_KV, user),
          },
          200,
          cors
        );
      }

      // XZURE AI chat with failover + vision + daily quotas
      if (path === '/api/ai/chat' && request.method === 'POST') {
        if (!(await checkKvRateLimit(env.LIMIT_KV, `ai_${user.id}`, 30))) {
          return jsonRes({ error: 'Terlalu banyak permintaan AI. Tunggu sebentar.' }, 429, cors);
        }
        const body = await request.json();
        const maxLen = user.role === 'MEMBER' ? 1200 : 3000;
        const message = cleanText(body.message, maxLen);
        const today = todayKey();
        const quotaKey = `quota_usr_${user.id}_${today}`;
        const limit = ROLE_LIMITS[user.role] ?? 30;
        const unlimited = user.role === 'OWNER' || limit === -1;
        const used = parseInt((await env.LIMIT_KV.get(quotaKey)) || '0', 10);

        if (message === '/status' && user.role !== 'MEMBER') {
          const keyCount = [env.GEMINI_API_KEY, env.GEMINI_API_KEY_2].filter(Boolean).length;
          return jsonRes(
            {
              reply: `[PANEL TIM — ${ROLE_LABELS[user.role]}]\n• ID Akun: ${user.id}\n• Kuota Hari Ini: ${unlimited ? '∞ (Tanpa Batas)' : `${used}/${limit}`}\n• API Key Aktif: ${keyCount}`,
              remainingToday: unlimited ? -1 : Math.max(0, limit - used),
              dailyLimit: unlimited ? -1 : limit,
              isUnlimited: unlimited,
            },
            200,
            cors
          );
        }

        if (!message && !body.image?.data) {
          return jsonRes({ error: 'Pesan tidak boleh kosong.' }, 400, cors);
        }
        if (!unlimited && used >= limit) {
          return jsonRes({ error: `Kuota AI harianmu habis (${limit}/${limit}). Reset otomatis besok!`, remainingToday: 0, dailyLimit: limit }, 429, cors);
        }

        const lang = body.lang === 'en' ? 'en' : 'id';
        const ai = await callGeminiWithFailover(env, message, lang, body.history, body.image, body.model);
        if (!ai.ok) {
          return jsonRes({ error: ai.error, remainingToday: unlimited ? -1 : Math.max(0, limit - used), dailyLimit: unlimited ? -1 : limit, isUnlimited: unlimited }, ai.status, cors);
        }

        const nextUsed = used + 1;
        await env.LIMIT_KV.put(quotaKey, String(nextUsed), { expirationTtl: 86400 });
        return jsonRes(
          {
            reply: ai.reply,
            remainingToday: unlimited ? -1 : Math.max(0, limit - nextUsed),
            dailyLimit: unlimited ? -1 : limit,
            isUnlimited: unlimited,
          },
          200,
          cors
        );
      }

      return jsonRes({ error: 'Endpoint tidak ditemukan.' }, 404, cors);
    } catch (err) {
      const errName = String(err?.name || '');
      const errMsg = String(err?.message || err || '');
      console.error('[XZWorker]', path, errName, errMsg);
      if (err instanceof SyntaxError || errName === 'SyntaxError') {
        return jsonRes({ error: 'Format data permintaan tidak valid.' }, 400, cors);
      }
      if (isKvLimitError(err)) {
        return jsonRes(
          {
            error: 'Batas tulis Cloudflare KV sementara tercapai. Tunggu 1-2 detik lalu coba lagi.',
            code: 'ERR_KV_LIMIT',
          },
          429,
          cors
        );
      }
      let code = 'ERR_UNKNOWN';
      if (errName === 'TypeError') code = 'ERR_TYPE';
      else if (errName === 'ReferenceError') code = 'ERR_REF';
      else if (/kv/i.test(errMsg)) code = 'ERR_KV';
      else if (/fetch|network/i.test(errMsg)) code = 'ERR_NET';
      return jsonRes({ error: `Terjadi kesalahan internal server. [${code}]`, code }, 500, cors);
    }
  },
};
