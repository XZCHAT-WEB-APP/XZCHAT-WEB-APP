import type { ChatMessage, SavedContact, StickerLibraryItem } from '../types/xzchat';

interface EncryptedPayload {
  iv: number[];
  data: number[];
}

const keyCache = new Map<string, CryptoKey>();
const legacyKeyCache = new Map<string, CryptoKey>();
const dbCache = new Map<string, Promise<IDBDatabase>>();

async function getLegacyCryptoKey(userId: string): Promise<CryptoKey | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  if (legacyKeyCache.has(userId)) return legacyKeyCache.get(userId)!;
  const enc = new TextEncoder();
  const base = await crypto.subtle.importKey(
    'raw',
    enc.encode(`xzchat-local-vault-${userId}-2026`),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );
  const derived = await crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: enc.encode(`xzchat-salt-${userId}`),
      iterations: 210000,
      hash: 'SHA-256',
    },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
  legacyKeyCache.set(userId, derived);
  return derived;
}

async function getCryptoKey(userId: string): Promise<CryptoKey | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  if (keyCache.has(userId)) return keyCache.get(userId)!;
  try {
    const db = await openVault(userId);
    if (db.objectStoreNames.contains('keys')) {
      const existing = await new Promise<{ id: string; key: CryptoKey } | undefined>((res) => {
        const r = db.transaction('keys', 'readonly').objectStore('keys').get('vault_v2');
        r.onsuccess = () => res(r.result);
        r.onerror = () => res(undefined);
      });
      if (existing?.key) {
        keyCache.set(userId, existing.key);
        return existing.key;
      }
      const generated = await crypto.subtle.generateKey(
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt']
      );
      await new Promise<void>((res) => {
        const tx = db.transaction('keys', 'readwrite');
        tx.objectStore('keys').put({ id: 'vault_v2', key: generated, createdAt: Date.now() });
        tx.oncomplete = () => res();
        tx.onerror = () => res();
      });
      keyCache.set(userId, generated);
      return generated;
    }
  } catch {
    // Fallback to legacy key if IndexedDB CryptoKey cloning is unavailable
  }
  return getLegacyCryptoKey(userId);
}

async function encryptJson(userId: string, obj: unknown): Promise<EncryptedPayload | string> {
  const key = await getCryptoKey(userId);
  const raw = JSON.stringify(obj);
  if (!key) return raw;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(raw);
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
  return { iv: Array.from(iv), data: Array.from(new Uint8Array(cipher)) };
}

async function decryptJson<T>(userId: string, payload: EncryptedPayload | string): Promise<T | null> {
  try {
    if (typeof payload === 'string') return JSON.parse(payload) as T;
    const key = await getCryptoKey(userId);
    if (key) {
      try {
        const buf = await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: new Uint8Array(payload.iv) },
          key,
          new Uint8Array(payload.data)
        );
        return JSON.parse(new TextDecoder().decode(buf)) as T;
      } catch {
        // Attempt read-only legacy decryption for records created before key upgrade
      }
    }
    const legacy = await getLegacyCryptoKey(userId);
    if (!legacy) return null;
    const buf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(payload.iv) },
      legacy,
      new Uint8Array(payload.data)
    );
    return JSON.parse(new TextDecoder().decode(buf)) as T;
  } catch {
    return null;
  }
}

function openVault(userId: string): Promise<IDBDatabase> {
  if (dbCache.has(userId)) return dbCache.get(userId)!;
  const p = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(`XZCHAT_VAULT_${userId}`, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('threads')) {
        db.createObjectStore('threads', { keyPath: 'peerId' });
      }
      if (!db.objectStoreNames.contains('stickers')) {
        db.createObjectStore('stickers', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('media')) {
        db.createObjectStore('media', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('prefs')) {
        db.createObjectStore('prefs', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('keys')) {
        db.createObjectStore('keys', { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  dbCache.set(userId, p);
  return p;
}

export async function loadThreadMessages(userId: string, peerId: string): Promise<ChatMessage[]> {
  try {
    const db = await openVault(userId);
    const rec = await new Promise<{ peerId: string; payload: EncryptedPayload | string } | undefined>((res, rej) => {
      const r = db.transaction('threads', 'readonly').objectStore('threads').get(peerId);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    if (!rec) return [];
    const parsed = await decryptJson<ChatMessage[]>(userId, rec.payload);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveThreadMessages(userId: string, peerId: string, msgs: ChatMessage[]): Promise<void> {
  try {
    const db = await openVault(userId);
    const trimmed = msgs.slice(-300);
    const payload = await encryptJson(userId, trimmed);
    await new Promise<void>((res, rej) => {
      const tx = db.transaction('threads', 'readwrite');
      tx.objectStore('threads').put({ peerId, payload, updatedAt: Date.now() });
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch {
    // Non-fatal fallback
  }
}

export async function deleteThreadMessages(userId: string, peerId: string): Promise<void> {
  try {
    const db = await openVault(userId);
    await new Promise<void>((res) => {
      const tx = db.transaction('threads', 'readwrite');
      tx.objectStore('threads').delete(peerId);
      tx.oncomplete = () => res();
      tx.onerror = () => res();
    });
  } catch {
    // ignore
  }
}

export async function loadAllThreads(userId: string): Promise<Record<string, ChatMessage[]>> {
  const result: Record<string, ChatMessage[]> = {};
  try {
    const db = await openVault(userId);
    const rows = await new Promise<Array<{ peerId: string; payload: EncryptedPayload | string }>>((res) => {
      const r = db.transaction('threads', 'readonly').objectStore('threads').getAll();
      r.onsuccess = () => res(r.result || []);
      r.onerror = () => res([]);
    });
    for (const row of rows) {
      const decoded = await decryptJson<ChatMessage[]>(userId, row.payload);
      if (Array.isArray(decoded)) result[row.peerId] = decoded;
    }
  } catch {
    // ignore
  }
  return result;
}

export async function saveMediaBlob(userId: string, key: string, blob: Blob): Promise<void> {
  try {
    const db = await openVault(userId);
    await new Promise<void>((res, rej) => {
      const tx = db.transaction('media', 'readwrite');
      tx.objectStore('media').put({ key, blob, savedAt: Date.now() });
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch {
    // ignore
  }
}

export async function loadMediaBlob(userId: string, key: string): Promise<Blob | null> {
  try {
    const db = await openVault(userId);
    const rec = await new Promise<{ key: string; blob: Blob } | undefined>((res) => {
      const r = db.transaction('media', 'readonly').objectStore('media').get(key);
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(undefined);
    });
    return rec?.blob ?? null;
  } catch {
    return null;
  }
}

export async function deleteMediaBlob(userId: string, key: string): Promise<void> {
  try {
    const db = await openVault(userId);
    await new Promise<void>((res) => {
      const tx = db.transaction('media', 'readwrite');
      tx.objectStore('media').delete(key);
      tx.oncomplete = () => res();
      tx.onerror = () => res();
    });
  } catch {
    // ignore
  }
}

export async function loadStickerLibrary(userId: string): Promise<StickerLibraryItem[]> {
  try {
    const db = await openVault(userId);
    const items = await new Promise<StickerLibraryItem[]>((res) => {
      const r = db.transaction('stickers', 'readonly').objectStore('stickers').getAll();
      r.onsuccess = () => res(r.result || []);
      r.onerror = () => res([]);
    });
    return items.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  } catch {
    return [];
  }
}

export async function saveStickerItem(userId: string, item: StickerLibraryItem): Promise<void> {
  try {
    const db = await openVault(userId);
    await new Promise<void>((res) => {
      const tx = db.transaction('stickers', 'readwrite');
      tx.objectStore('stickers').put(item);
      tx.oncomplete = () => res();
      tx.onerror = () => res();
    });
  } catch {
    // ignore
  }
}

export async function deleteStickerItem(userId: string, id: string): Promise<void> {
  try {
    const db = await openVault(userId);
    await new Promise<void>((res) => {
      const tx = db.transaction('stickers', 'readwrite');
      tx.objectStore('stickers').delete(id);
      tx.oncomplete = () => res();
      tx.onerror = () => res();
    });
    await deleteMediaBlob(userId, `stk:${id}`);
    await deleteMediaBlob(userId, `stk:${id}:a`);
  } catch {
    // ignore
  }
}

export async function savePref<T>(userId: string, key: string, value: T): Promise<void> {
  try {
    const db = await openVault(userId);
    await new Promise<void>((res) => {
      const tx = db.transaction('prefs', 'readwrite');
      tx.objectStore('prefs').put({ key, value });
      tx.oncomplete = () => res();
      tx.onerror = () => res();
    });
  } catch {
    // ignore
  }
}

export async function loadPref<T>(userId: string, key: string, fallback: T): Promise<T> {
  try {
    const db = await openVault(userId);
    const rec = await new Promise<{ key: string; value: T } | undefined>((res) => {
      const r = db.transaction('prefs', 'readonly').objectStore('prefs').get(key);
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(undefined);
    });
    return rec ? rec.value : fallback;
  } catch {
    return fallback;
  }
}

export async function saveContactsCache(userId: string, contacts: SavedContact[]): Promise<void> {
  try {
    const payload = await encryptJson(userId, contacts);
    await savePref(userId, 'savedContactsEnc', payload);
  } catch {
    // ignore
  }
}

export async function loadContactsCache(userId: string): Promise<SavedContact[]> {
  try {
    const payload = await loadPref<EncryptedPayload | string | null>(userId, 'savedContactsEnc', null);
    if (!payload) return [];
    const decoded = await decryptJson<SavedContact[]>(userId, payload);
    return Array.isArray(decoded) ? decoded : [];
  } catch {
    return [];
  }
}

export async function computeChatSafetyCode(
  userId: string,
  peerId: string,
  isGroup: boolean
): Promise<string> {
  const seed = isGroup
    ? `XZCHAT-E2E-GRP::${peerId}`
    : `XZCHAT-E2E-P2P::${[userId, peerId].sort().join('::')}`;
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(seed));
      const bytes = Array.from(new Uint8Array(digest));
      const nums = bytes.slice(0, 12).map((b) => String(b % 100).padStart(2, '0'));
      return `${nums[0]}${nums[1]} ${nums[2]}${nums[3]} ${nums[4]}${nums[5]} ${nums[6]}${nums[7]} ${nums[8]}${nums[9]} ${nums[10]}${nums[11]}`;
    }
  } catch {
    // fallback below
  }
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const hex = (h >>> 0).toString(10).padStart(10, '0');
  return `${hex.slice(0, 4)} ${hex.slice(4, 8)} ${hex.slice(8)}00 8421 0932 6174`;
}

export interface EncryptedRelayEnvelope {
  v: number;
  iv: string;
  ct: string;
}

const roomKeyCache = new Map<string, CryptoKey>();

function bytesToB64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function canonicalRoomId(userId: string, peerId: string, isGroup: boolean): string {
  return isGroup ? `GRP::${peerId}` : `P2P::${[userId, peerId].sort().join('::')}`;
}

async function getRoomAesKey(userId: string, peerId: string, isGroup: boolean): Promise<CryptoKey | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  const roomId = canonicalRoomId(userId, peerId, isGroup);
  if (roomKeyCache.has(roomId)) return roomKeyCache.get(roomId)!;

  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(`XZCHAT-E2E-ROOM-KEY-V2::${roomId}`),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );
  const aesKey = await crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: enc.encode(`XZCHAT-GCM-SALT-V2::${roomId}`),
      iterations: 120000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
  roomKeyCache.set(roomId, aesKey);
  return aesKey;
}

export async function encryptRelayEnvelope(
  plaintext: string,
  userId: string,
  peerId: string,
  isGroup: boolean
): Promise<EncryptedRelayEnvelope | null> {
  try {
    const key = await getRoomAesKey(userId, peerId, isGroup);
    if (!key) return null;
    const roomId = canonicalRoomId(userId, peerId, isGroup);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const aad = new TextEncoder().encode(roomId);
    const cipher = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: aad },
      key,
      new TextEncoder().encode(plaintext)
    );
    return { v: 2, iv: bytesToB64(iv), ct: bytesToB64(new Uint8Array(cipher)) };
  } catch {
    return null;
  }
}

export async function decryptRelayEnvelope(
  env: EncryptedRelayEnvelope,
  userId: string,
  peerId: string,
  isGroup: boolean
): Promise<string | null> {
  try {
    if (!env || typeof env.iv !== 'string' || typeof env.ct !== 'string') return null;
    const key = await getRoomAesKey(userId, peerId, isGroup);
    if (!key) return null;
    const roomId = canonicalRoomId(userId, peerId, isGroup);
    const iv = b64ToBytes(env.iv);
    const ct = b64ToBytes(env.ct);
    const aad = new TextEncoder().encode(roomId);
    const plain = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: iv as BufferSource,
        additionalData: aad as BufferSource,
      },
      key,
      ct as BufferSource
    );
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}


