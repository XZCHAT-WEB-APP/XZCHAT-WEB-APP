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

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    if (res.status === 401 && !url.startsWith('/api/auth/') && onUnauthorizedCb && !unauthorizedFired) {
      unauthorizedFired = true;
      clearAuthToken();
      onUnauthorizedCb();
    }
    throw new ApiError(
      typeof data.error === 'string' ? data.error : 'Terjadi kesalahan saat menghubungi server.',
      res.status,
      data
    );
  }
  return data as T;
}
