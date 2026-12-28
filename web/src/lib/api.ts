import { readSessionToken } from './session';

export class ApiError extends Error {
  status: number;
  code: string;
  details: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  // The cookie authenticates in a browser; the token authenticates in the Android shell, where the
  // cookie jar may not have survived the process. Sending both is harmless: the server reads the
  // header first and falls back to the cookie.
  const token = readSessionToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init.headers as Record<string, string>) || {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(path, { ...init, credentials: 'include', headers });
  const contentType = res.headers.get('content-type') || '';
  const body = contentType.includes('application/json') ? await res.json() : await res.text();
  if (!res.ok) {
    const error = (body as any)?.error;
    throw new ApiError(res.status, error?.code || 'request_failed', error?.message || 'Something went wrong.', error?.details);
  }
  return body as T;
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, data?: unknown) => request<T>(path, { method: 'POST', body: JSON.stringify(data ?? {}) }),
  patch: <T>(path: string, data?: unknown) => request<T>(path, { method: 'PATCH', body: JSON.stringify(data ?? {}) }),
  put: <T>(path: string, data?: unknown) => request<T>(path, { method: 'PUT', body: JSON.stringify(data ?? {}) }),
  del: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
};

export function downloadUrl(path: string) {
  window.location.href = path;
}

export function formatPaise(paise: number): string {
  return `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

export function formatDate(iso?: string | null, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', ...opts });
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

export function relativeTime(iso?: string | null): string {
  if (!iso) return '—';
  const diff = Date.now() - new Date(iso).getTime();
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`;
  return formatDate(iso);
}

export const CATEGORY_LABELS: Record<string, string> = {
  cafe: 'Cafe', restaurant: 'Restaurant', salon: 'Salon & Spa', hotel: 'Hotel',
  retail: 'Retail shop', clinic: 'Clinic', gym: 'Gym & Fitness', other: 'Other local business',
};

export const STATUS_STYLES: Record<string, string> = {
  active: 'bg-success/10 text-success border-success/20',
  trialing: 'bg-champagne/15 text-[#8a6d2f] border-champagne/30',
  submitted: 'bg-champagne/15 text-[#8a6d2f] border-champagne/30',
  verified: 'bg-success/10 text-success border-success/20',
  rejected: 'bg-danger/10 text-danger border-danger/20',
  expired: 'bg-danger/10 text-danger border-danger/20',
  canceled: 'bg-muted/10 text-muted border-hairline',
  none: 'bg-muted/10 text-muted border-hairline',
  pending: 'bg-champagne/15 text-[#8a6d2f] border-champagne/30',
  suspended: 'bg-danger/10 text-danger border-danger/20',
};
