// In-memory Bearer token store (avoids localStorage token storage).
let memoryToken = '';
let onUnauthorizedCb: (() => void) | null = null;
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

  const targetUrl = API_BASE && url.startsWith('/api/') ? `${API_BASE}${url}` : url;
  const res = await fetch(targetUrl, {
    ...options,
    headers,
    credentials: 'include',
  });

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const isJson = contentType.includes('application/json');
  const data = (isJson ? await res.json().catch(() => ({})) : {}) as Record<string, unknown>;
  if (!res.ok) {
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

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      resolve(res);
    };
    reader.onerror = () => reject(new Error('Gagal membaca berkas.'));
    reader.readAsDataURL(blob);
  });
}

export interface UploadedMediaResult {
  ok: boolean;
  mediaId: string;
  mime: string;
  name: string;
  size: number;
}

export async function uploadMediaBlob(params: {
  blob: Blob;
  name: string;
  mime: string;
  recipientId?: string;
  groupId?: string;
}): Promise<UploadedMediaResult> {
  const dataBase64 = await blobToBase64(params.blob);
  return apiFetch<UploadedMediaResult>('/api/media/upload', {
    method: 'POST',
    body: JSON.stringify({
      dataBase64,
      name: params.name,
      mime: params.mime,
      ...(params.groupId ? { groupId: params.groupId } : { recipientId: params.recipientId }),
    }),
  });
}

export async function fetchMediaBlob(mediaId: string): Promise<Blob | null> {
  const cleanId = mediaId.trim();
  if (!cleanId) return null;
  const headers = new Headers();
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }
  const url = `/api/media/${encodeURIComponent(cleanId)}`;
  const targetUrl = API_BASE ? `${API_BASE}${url}` : url;
  const res = await fetch(targetUrl, {
    method: 'GET',
    headers,
    credentials: 'include',
  });
  if (!res.ok) {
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

