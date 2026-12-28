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
  MEMBER: 150,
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

const WHATSAPP_CHANNEL_URL = 'https://whatsapp.com/channel/0029VbB67e9D8SDp7sB8iC2Y';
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
const ALLOWED_P2P_TYPES = new Set(['new', 'edit', 'delete', 'vote', 'group_deleted']);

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
  const key = `lock_${scope}_${ip}_${ident.toLowerCase()}`;
  const raw = await kv.get(key);
  return parseInt(raw || '0', 10) >= 5;
}

async function recordKvAuthFailure(kv, scope, ip, ident = '') {
  const key = `lock_${scope}_${ip}_${ident.toLowerCase()}`;
  const current = parseInt((await kv.get(key)) || '0', 10);
  await kv.put(key, String(current + 1), { expirationTtl: 300 });
}

async function clearKvAuthFailures(kv, scope, ip, ident = '') {
  const key = `lock_${scope}_${ip}_${ident.toLowerCase()}`;
  await kv.delete(key);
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
  const existing = await env.LIMIT_KV.get('sys_session_secret');
  if (existing && existing.length >= 32) return existing;
  const fresh = bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
  await env.LIMIT_KV.put('sys_session_secret', fresh);
  return fresh;
}

function todayKey() {
  return new Date().toISOString().slice(0, 10);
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
      `9. .UOOA ALL / .UOOA ID <id...> (Owner/Admin)\n   Unlock chat for everyone or allow/unmute ID(s).\n   Example: .UOOA ALL · .UOOA ID 3 ID 2`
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
    `9. .UOOA ALL / .UOOA ID <id...> (Owner/Admin)\n   Buka kunci chat semua orang atau izinkan ID.\n   Contoh: .UOOA ALL · .UOOA ID 3 ID 2`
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
  await env.LIMIT_KV.put(`capused_${parsed.nonce}`, '1', { expirationTtl: 600 });
  return { ok: true };
}

async function getUser(kv, id) {
  const raw = await kv.get(`usr_${id}`);
  if (raw) return JSON.parse(raw);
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
    await kv.put(`usr_${id}`, JSON.stringify(teamUser));
    await kv.put(`uname_${meta.name.toLowerCase()}`, id);
    return teamUser;
  }
  return null;
}

async function serializeUser(kv, u) {
  const today = todayKey();
  const limit = ROLE_LIMITS[u.role] ?? 150;
  const unlimited = u.role === 'OWNER' || limit === -1;
  const used = parseInt((await kv.get(`quota_usr_${u.id}_${today}`)) || '0', 10);
  return {
    id: u.id,
    name: u.displayName || u.name || u.username,
    email: u.email,
    picture: u.picture,
    role: u.role,
    roleLabel: ROLE_LABELS[u.role] || 'Member',
    dailyLimit: unlimited ? -1 : limit,
    usedToday: used,
    remainingToday: unlimited ? -1 : Math.max(0, limit - used),
    isUnlimited: unlimited,
    provider: u.provider || 'local',
  };
}

async function getUserGroupIds(kv, userId) {
  return JSON.parse((await kv.get(`ugrps_${userId}`)) || '[]');
}

async function addGroupToUser(kv, userId, groupId) {
  const ids = await getUserGroupIds(kv, userId);
  if (!ids.includes(groupId)) {
    ids.push(groupId);
    await kv.put(`ugrps_${userId}`, JSON.stringify(ids));
  }
}

async function removeGroupFromUser(kv, userId, groupId) {
  const ids = await getUserGroupIds(kv, userId);
  const next = ids.filter((id) => id !== groupId);
  await kv.put(`ugrps_${userId}`, JSON.stringify(next));
}

async function getGroupsForUser(kv, userId) {
  const ids = await getUserGroupIds(kv, userId);
  const groups = [];
  for (const gid of ids) {
    const raw = await kv.get(`grp_${gid}`);
    if (!raw) continue;
    const grp = JSON.parse(raw);
    if (Array.isArray(grp.members) && grp.members.includes(userId)) {
      groups.push(grp);
    }
  }
  return groups;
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
    (grp.members || [])
      .filter((memberId) => memberId !== event.fromId && (!excludeId || memberId !== excludeId))
      .map(async (memberId) => {
        const qKey = `relay_${memberId}`;
        const queue = JSON.parse((await kv.get(qKey)) || '[]');
        queue.push(enriched);
        await kv.put(qKey, JSON.stringify(queue.slice(-200)), { expirationTtl: 7 * 86400 });
      })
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

async function checkKvRateLimit(kv, key, maxPerMin) {
  const bucket = Math.floor(Date.now() / 60000);
  const rlKey = `rl_${key}_${bucket}`;
  const current = parseInt((await kv.get(rlKey)) || '0', 10);
  if (current >= maxPerMin) return false;
  await kv.put(rlKey, String(current + 1), { expirationTtl: 120 });
  return true;
}

function corsHeadersFor(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowed = String(env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const allowOrigin =
    allowed.length === 0 ? origin || '*' : allowed.includes(origin) ? origin : allowed[0];

  const headers = {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With, X-App-Token',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  if (allowOrigin !== '*') {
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
    },
  });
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
  return `xz_session=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=None; Max-Age=${maxAgeSec}`;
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

async function callGeminiWithFailover(env, userMessage, lang, history, image) {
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

  const endpoint =
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent';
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
    generationConfig: { maxOutputTokens: 2048, temperature: 0.65 },
  });

  let lastStatus = 502;
  for (const key of keys) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: bodyStr,
      });
      lastStatus = res.status;
      if (!res.ok) continue;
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

    // Serve frontend static assets & SPA fallback when deployed as a unified Worker
    if (!path.startsWith('/api/') && env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    const cors = corsHeadersFor(request, env);
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }
    if (!env.LIMIT_KV) {
      return jsonRes({ error: 'KV Binding LIMIT_KV belum terhubung di Cloudflare Worker (Settings → Bindings → Add KV namespace).' }, 500, cors);
    }

    const ip = request.headers.get('CF-Connecting-IP') || '0.0.0.0';
    const secret = await getSigningSecret(env);

    try {
      // Health & public client config
      if (path === '/api/health' && request.method === 'GET') {
        return jsonRes({ ok: true, service: 'xzchat-worker' }, 200, cors);
      }

      if (path === '/api/config' && request.method === 'GET') {
        const storedPortalHash = await env.LIMIT_KV.get('sys_portal_hash');
        return jsonRes(
          {
            googleClientId: String(env.VITE_GOOGLE_CLIENT_ID || env.GOOGLE_CLIENT_ID || '').trim(),
            turnstileSiteKey: String(env.VITE_TURNSTILE_SITE_KEY || '').trim(),
            whatsappChannelUrl: WHATSAPP_CHANNEL_URL,
            aiModels: AI_MODELS,
            portalConfigured: Boolean(getPortalPasscode(env)) || Boolean(storedPortalHash),
            teamClaimAvailable: { owner: false, kanan: false, kiri: false },
          },
          200,
          cors
        );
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
        const sess = await getSessionUser(request, env, secret);
        if (!sess) {
          return jsonRes({ authenticated: false, user: null }, 200, cors);
        }
        return jsonRes(
          { authenticated: true, user: await serializeUser(env.LIMIT_KV, sess.user) },
          200,
          cors
        );
      }

      // Register member
      if (path === '/api/auth/register' && request.method === 'POST') {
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
        if (lower === 'test' || lower === 'xzure_ai' || (await env.LIMIT_KV.get(`uname_${lower}`))) {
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
        user.lastLoginAt = Date.now();
        await env.LIMIT_KV.put(`usr_${user.id}`, JSON.stringify(user));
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
        if (getPortalPasscode(env) || storedHash) {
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
        }
        const cap = await verifyCaptchaPayload(request, env, secret, body);
        if (!cap.ok) return jsonRes({ error: cap.error }, 400, cors);
        const username = cleanText(body.username, 24).toUpperCase();
        const password = typeof body.password === 'string' ? body.password : '';
        if (!username || !password) {
          return jsonRes({ error: 'Isi username dan kata sandi Tim.' }, 400, cors);
        }
        const entry = Object.entries(TEAM_META).find(([, m]) => m.name === username);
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
        user.lastLoginAt = Date.now();
        await env.LIMIT_KV.put(`usr_${user.id}`, JSON.stringify(user));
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
        const info = await verifyRes.json();
        const verified = info.email_verified === true || info.email_verified === 'true';
        if (!verifyRes.ok || !info.sub || !info.email || !verified || info.aud !== clientId) {
          return jsonRes({ error: 'Token Login Google tidak valid.' }, 401, cors);
        }
        const email = String(info.email).toLowerCase().trim();
        const roleMatch = roleForGoogleEmail(env, email);
        let user;
        if (roleMatch.fixedId) {
          user = await getUser(env.LIMIT_KV, roleMatch.fixedId);
          user.email = email;
          user.picture = info.picture;
          user.role = roleMatch.role;
          user.lastLoginAt = Date.now();
        } else {
          const existingId = await env.LIMIT_KV.get(`email_${email}`);
          if (existingId) {
            user = await getUser(env.LIMIT_KV, existingId);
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
        await env.LIMIT_KV.put(`usr_${user.id}`, JSON.stringify(user));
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
      const user = sess.user;

      if (path === '/api/auth/me' && request.method === 'GET') {
        return jsonRes({ user: await serializeUser(env.LIMIT_KV, user) }, 200, cors);
      }

      if (path === '/api/auth/profile' && request.method === 'PATCH') {
        if (user.role === 'MEMBER') {
          const body = await request.json();
          const newName = cleanText(body.name, 24);
          if (newName) {
            user.displayName = newName;
            await env.LIMIT_KV.put(`usr_${user.id}`, JSON.stringify(user));
          }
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
        if (!target) {
          return jsonRes({ error: `ID ${check.targetId} belum terdaftar di XZChat.` }, 404, cors);
        }
        const isTeam = Boolean(TEAM_META[target.id]);
        return jsonRes(
          {
            id: target.id,
            isTeam,
            role: target.role,
            roleLabel: ROLE_LABELS[target.role] || 'Member',
            displayLabel: isTeam ? target.displayName : `ID ${target.id}`,
          },
          200,
          cors
        );
      }

      // Contacts GET / POST / DELETE
      if (path === '/api/contacts' && request.method === 'GET') {
        const key = `contacts_${user.id}`;
        const map = JSON.parse((await env.LIMIT_KV.get(key)) || '{}');
        if (TEAM_META[user.id]) {
          let changed = false;
          for (const [peerId, meta] of Object.entries(TEAM_META)) {
            if (peerId === user.id || map[peerId]) continue;
            map[peerId] = { contactId: peerId, alias: meta.name, fav: true, savedAt: Date.now() };
            changed = true;
          }
          if (changed) await env.LIMIT_KV.put(key, JSON.stringify(map));
        }
        const list = Object.values(map).map((c) => {
          const meta = TEAM_META[c.contactId];
          return {
            ...c,
            isTeam: Boolean(meta),
            role: meta ? meta.role : 'MEMBER',
            roleLabel: meta ? meta.roleLabel : 'Member',
          };
        });
        return jsonRes({ contacts: list }, 200, cors);
      }

      if (path === '/api/contacts' && request.method === 'POST') {
        const body = await request.json();
        const check = validateContactSearchId(body.contactId, user.id);
        if (!check.ok) return jsonRes({ error: check.error }, 400, cors);
        const target = await getUser(env.LIMIT_KV, check.targetId);
        if (!target) return jsonRes({ error: `ID ${check.targetId} tidak ditemukan.` }, 404, cors);
        const key = `contacts_${user.id}`;
        const map = JSON.parse((await env.LIMIT_KV.get(key)) || '{}');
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
            },
          },
          200,
          cors
        );
      }

      if (path.startsWith('/api/contacts/') && request.method === 'DELETE') {
        const contactId = decodeURIComponent(path.replace('/api/contacts/', '')).trim();
        const key = `contacts_${user.id}`;
        const map = JSON.parse((await env.LIMIT_KV.get(key)) || '{}');
        delete map[contactId];
        await env.LIMIT_KV.put(key, JSON.stringify(map));
        return jsonRes({ ok: true, deletedId: contactId }, 200, cors);
      }

      // Direct messaging relay
      if (path === '/api/messages/send' && request.method === 'POST') {
        const body = await request.json();
        const check = validateContactSearchId(body.targetId || body.toId, user.id);
        if (!check.ok) return jsonRes({ error: check.error }, 400, cors);
        if (!(await getUser(env.LIMIT_KV, check.targetId))) {
          return jsonRes({ error: `ID ${check.targetId} belum terdaftar.` }, 404, cors);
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
        const qKey = `relay_${check.targetId}`;
        const queue = JSON.parse((await env.LIMIT_KV.get(qKey)) || '[]');
        queue.push({
          fromId: user.id,
          msgId,
          p2pType,
          kind,
          text: enc ? undefined : text || undefined,
          enc,
          lat: typeof body.lat === 'number' && Math.abs(body.lat) <= 90 ? body.lat : undefined,
          lon: typeof body.lon === 'number' && Math.abs(body.lon) <= 180 ? body.lon : undefined,
          cid: typeof body.cid === 'string' ? cleanText(body.cid, 8) : undefined,
          poll: body.poll && typeof body.poll === 'object' ? body.poll : undefined,
          at: Date.now(),
        });
        await env.LIMIT_KV.put(qKey, JSON.stringify(queue.slice(-200)), { expirationTtl: 7 * 86400 });
        return jsonRes({ ok: true, msgId }, 200, cors);
      }

      if (path === '/api/messages/typing' && request.method === 'POST') {
        const body = await request.json();
        const targetId = String(body.targetId || '').trim();
        if (targetId) {
          await env.LIMIT_KV.put(`typing_${targetId}_${user.id}`, '1', { expirationTtl: 60 });
        }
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
        const rawGrp = await env.LIMIT_KV.get(`grp_${groupId}`);
        if (!rawGrp) return jsonRes({ error: 'Grup tidak ditemukan.' }, 404, cors);
        const grp = JSON.parse(rawGrp);
        if (!grp.members.includes(user.id)) return jsonRes({ error: 'Bukan anggota grup.' }, 403, cors);
        const body = await request.json();
        const subAction = String(body.subAction || '');
        const targetId = String(body.targetId || '').replace(/\D/g, '');
        const isOwner = user.id === grp.ownerId || user.role === 'OWNER';
        const isAdmin = isOwner || (grp.admins || []).includes(user.id);

        if (subAction === 'leave') {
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
          const text = cleanText(body.text, 240);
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
        const rawGrp = await env.LIMIT_KV.get(`grp_${groupId}`);
        if (!rawGrp) return jsonRes({ error: 'Grup tidak ditemukan.' }, 404, cors);
        const grp = JSON.parse(rawGrp);
        if (!grp.members.includes(user.id)) return jsonRes({ error: 'Bukan anggota grup.' }, 403, cors);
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
          if (!isOwner) return jsonRes({ error: 'Hanya Owner grup yang dapat menghapus grup (.RGB GB).' }, 403, cors);
          await broadcastToGroup(env.LIMIT_KV, grp, { fromId: SYSTEM_BOT_ID, msgId: botMsgId, p2pType: 'group_deleted', kind: 'text', text: `🗑️ Grup "${grp.name}" telah dihapus permanen oleh Owner.`, at: now }, user.id);
          await Promise.all(grp.members.map((mid) => removeGroupFromUser(env.LIMIT_KV, mid, groupId)));
          await env.LIMIT_KV.delete(`grp_${groupId}`);
          return jsonRes({ ok: true, cmd: 'rgb', deletedGroupId: groupId, botMsgId }, 200, cors);
        }
        if (parsed.cmd === 'ad') {
          let candidateIds = parsed.target;
          if (parsed.target === 'all') {
            const cMap = JSON.parse((await env.LIMIT_KV.get(`contacts_${user.id}`)) || '{}');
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
        const rawGrp = await env.LIMIT_KV.get(`grp_${groupId}`);
        if (!rawGrp) return jsonRes({ error: 'Grup tidak ditemukan.' }, 404, cors);
        const grp = JSON.parse(rawGrp);
        if (!grp.members.includes(user.id)) return jsonRes({ error: 'Bukan anggota grup.' }, 403, cors);
        const body = await request.json();
        const p2pType = sanitizeP2pType(body.p2pType);
        if (p2pType === 'new' || p2pType === 'edit') {
          const check = canSendInGroup({ userId: user.id, userRole: user.role, group: grp });
          if (!check.allowed) {
            return jsonRes(
              {
                error:
                  check.reason === 'muted'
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
          poll: body.poll && typeof body.poll === 'object' ? body.poll : undefined,
          at: Date.now(),
        });
        return jsonRes({ ok: true, msgId }, 200, cors);
      }

      // Sync queue + groups + typing + fresh user quota
      if (path === '/api/messages/sync' && request.method === 'GET') {
        const qKey = `relay_${user.id}`;
        const incoming = JSON.parse((await env.LIMIT_KV.get(qKey)) || '[]');
        if (incoming.length > 0) await env.LIMIT_KV.delete(qKey);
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
        const body = await request.json();
        const maxLen = user.role === 'MEMBER' ? 1200 : 3000;
        const message = cleanText(body.message, maxLen);
        const today = todayKey();
        const quotaKey = `quota_usr_${user.id}_${today}`;
        const limit = ROLE_LIMITS[user.role] ?? 150;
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
        const ai = await callGeminiWithFailover(env, message, lang, body.history, body.image);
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
    } catch {
      return jsonRes({ error: 'Terjadi kesalahan internal server.' }, 500, cors);
    }
  },
};
