import type { BanInfo, MaintenanceInfo } from '../types/xzchat';

// In-memory Bearer token store (avoids localStorage token storage).
let memoryToken = '';
let onUnauthorizedCb: (() => void) | null = null;
let onBannedCb: ((ban: BanInfo) => void) | null = null;
let onMaintenanceCb: ((info: MaintenanceInfo) => void) | null = null;
let unauthorizedFired = false;

export function setAuthToken(token: string): void {
  memoryToken = token;
  if (token) unauthorizedFired = false;
}

export function getAuthToken(): string {
  return memoryToken;
}

export function clearAuthToken(): void {
  memoryToken = '';
}

export function setUnauthorizedHandler(cb: (() => void) | null): void {
  onUnauthorizedCb = cb;
}

export function setBannedHandler(cb: ((ban: BanInfo) => void) | null): void {
  onBannedCb = cb;
}

export function setMaintenanceHandler(cb: ((info: MaintenanceInfo) => void) | null): void {
  onMaintenanceCb = cb;
}

function maybeTriggerMaintenance(status: number, data: Record<string, unknown>): boolean {
  if (status === 503 && data && data.maintenance === true) {
    const raw = (data.maintenanceInfo || {}) as Record<string, unknown>;
    const info: MaintenanceInfo = {
      enabled: true,
      message:
        typeof raw.message === 'string' && raw.message.trim()
          ? raw.message.trim()
          : typeof data.error === 'string' && data.error.trim()
            ? data.error.trim()
            : 'System sedang maintenance. Tunggu info di saluran WhatsApp resmi.',
      updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : null,
      whatsappChannelUrl:
        typeof raw.whatsappChannelUrl === 'string' && raw.whatsappChannelUrl.startsWith('https://')
          ? raw.whatsappChannelUrl
          : 'https://whatsapp.com/channel/0029Vb9G6D71yT2AUCr8ey2c',
    };
    onMaintenanceCb?.(info);
    return true;
  }
  return false;
}

function maybeTriggerBanned(status: number, data: Record<string, unknown>): boolean {
  if (status === 403 && data && data.banned === true) {
    const rawBan = (data.ban || {}) as Record<string, unknown>;
    const banUntil = typeof rawBan.banUntil === 'number' ? rawBan.banUntil : -1;
    const permanent =
      typeof rawBan.permanent === 'boolean' ? rawBan.permanent : banUntil === -1;
    const banInfo: BanInfo = {
      permanent,
      banUntil,
      banReason:
        typeof rawBan.banReason === 'string' && rawBan.banReason.trim()
          ? rawBan.banReason.trim()
          : typeof data.error === 'string'
            ? data.error
            : 'Melanggar Ketentuan Layanan XZChat.',
      bannedAt: typeof rawBan.bannedAt === 'number' ? rawBan.bannedAt : null,
    };
    onBannedCb?.(banInfo);
    return true;
  }
  return false;
}

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;
  constructor(message: string, status: number, data: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

// Optional external API base URL (set VITE_API_BASE_URL when deploying frontend to Cloudflare Pages).
const API_BASE = (import.meta.env?.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

export function resolveApiUrl(url: string): string {
  return API_BASE && url.startsWith('/api/') ? `${API_BASE}${url}` : url;
}

export function getMediaStreamUrl(mediaId: string): string {
  const cleanId = mediaId.trim();
  if (!cleanId) return '';
  return resolveApiUrl(`/api/media/${encodeURIComponent(cleanId)}`);
}

export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body && typeof options.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }

  const targetUrl = resolveApiUrl(url);
  const res = await fetch(targetUrl, {
    ...options,
    headers,
    credentials: 'include',
  });

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const isJson = contentType.includes('application/json');
  const data = (isJson ? await res.json().catch(() => ({})) : {}) as Record<string, unknown>;
  if (!res.ok) {
    maybeTriggerBanned(res.status, data);
    maybeTriggerMaintenance(res.status, data);
    if (res.status === 401 && !url.startsWith('/api/auth/') && onUnauthorizedCb && !unauthorizedFired) {
      unauthorizedFired = true;
      clearAuthToken();
      onUnauthorizedCb();
    }
    const fallbackError =
      res.status === 405
        ? 'Backend API (/api) belum aktif di deployment ini. Pastikan Worker backend aktif dan LIMIT_KV terhubung (atau atur VITE_API_BASE_URL).'
        : 'Terjadi kesalahan saat menghubungi server.';
    throw new ApiError(
      typeof data.error === 'string' ? data.error : fallbackError,
      res.status,
      data
    );
  }
  if (url.startsWith('/api/') && !isJson) {
    throw new ApiError(
      'Backend API (/api) mengembalikan halaman non-JSON. Pastikan Worker backend aktif dan melayani rute /api/*.',
      502,
      {}
    );
  }
  return data as T;
}

export interface UploadedMediaResult {
  ok: boolean;
  mediaId: string;
  mime: string;
  name: string;
  size: number;
}

const DEFAULT_CHUNK_BYTES = 4 * 1024 * 1024; // 4 MB raw binary chunks (supports up to 300 MB safely)

export async function uploadMediaBlob(params: {
  blob: Blob;
  name: string;
  mime: string;
  recipientId?: string;
  groupId?: string;
  onProgress?: (percent: number) => void;
}): Promise<UploadedMediaResult> {
  const { blob, name, mime, recipientId, groupId, onProgress } = params;
  if (blob.size <= 0) {
    throw new ApiError('Berkas media kosong.', 400);
  }
  onProgress?.(2);

  // Step 1: Initialize chunked binary upload session (zero giant base64 strings in RAM)
  const initRes = await apiFetch<{
    ok: boolean;
    mediaId: string;
    chunkSize?: number;
    totalChunks: number;
  }>('/api/media/init', {
    method: 'POST',
    body: JSON.stringify({
      name,
      mime,
      totalSize: blob.size,
      chunkSize: DEFAULT_CHUNK_BYTES,
      ...(groupId ? { groupId } : { recipientId }),
    }),
  });

  const mediaId = initRes.mediaId;
  const chunkSize =
    typeof initRes.chunkSize === 'number' && initRes.chunkSize >= 64 * 1024
      ? initRes.chunkSize
      : DEFAULT_CHUNK_BYTES;
  const totalChunks = Math.max(1, Math.ceil(blob.size / chunkSize));

  // Step 2: Upload each raw binary slice sequentially with retry for transient drops
  for (let i = 0; i < totalChunks; i++) {
    const start = i * chunkSize;
    const end = Math.min(blob.size, start + chunkSize);
    const slice = blob.slice(start, end);

    let lastErr: unknown = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const headers = new Headers({
          'Content-Type': 'application/octet-stream',
          'X-Requested-With': 'XMLHttpRequest',
        });
        if (memoryToken) {
          headers.set('Authorization', `Bearer ${memoryToken}`);
        }
        const chunkUrl = resolveApiUrl(`/api/media/${encodeURIComponent(mediaId)}/chunk/${i}`);
        const res = await fetch(chunkUrl, {
          method: 'PUT',
          headers,
          body: slice,
          credentials: 'include',
        });
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        const json = (ct.includes('application/json') ? await res.json().catch(() => ({})) : {}) as Record<string, unknown>;
        if (!res.ok) {
          maybeTriggerBanned(res.status, json);
          maybeTriggerMaintenance(res.status, json);
          if (res.status === 401 && onUnauthorizedCb && !unauthorizedFired) {
            unauthorizedFired = true;
            clearAuthToken();
            onUnauthorizedCb();
          }
          throw new ApiError(
            typeof json.error === 'string' ? json.error : `Gagal mengunggah bagian ${i + 1}/${totalChunks}.`,
            res.status,
            json
          );
        }
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        if (err instanceof ApiError && err.status >= 400 && err.status < 500 && err.status !== 429) {
          throw err;
        }
      }
    }
    if (lastErr) throw lastErr;
    const pct = Math.min(96, Math.round(((i + 1) / totalChunks) * 94) + 2);
    onProgress?.(pct);
  }

  // Step 3: Finalize upload (server verifies byte count & magic bytes)
  const done = await apiFetch<UploadedMediaResult>(
    `/api/media/${encodeURIComponent(mediaId)}/complete`,
    {
      method: 'POST',
      body: JSON.stringify({ totalSize: blob.size }),
    }
  );
  onProgress?.(100);
  return done;
}

export async function fetchMediaBlob(mediaId: string): Promise<Blob | null> {
  const cleanId = mediaId.trim();
  if (!cleanId) return null;
  const headers = new Headers();
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }
  const targetUrl = resolveApiUrl(`/api/media/${encodeURIComponent(cleanId)}`);
  const res = await fetch(targetUrl, {
    method: 'GET',
    headers,
    credentials: 'include',
  });
  if (!res.ok) {
    if (res.status === 403 || res.status === 503) {
      const errJson = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      maybeTriggerBanned(res.status, errJson);
      maybeTriggerMaintenance(res.status, errJson);
    }
    if (res.status === 401 && onUnauthorizedCb && !unauthorizedFired) {
      unauthorizedFired = true;
      clearAuthToken();
      onUnauthorizedCb();
    }
    return null;
  }
  const blob = await res.blob();
  return blob.size > 0 ? blob : null;
}
