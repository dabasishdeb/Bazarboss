const API_URL = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';

export interface AdminCounts {
  farmers: number;
  buyers: number;
  pending_nid: number;
  active_listings: number;
  completed_orders: number;
  open_reports: number;
  open_flags: number;
}

export interface NidQueueItem {
  id: string;
  user_id: string;
  role: string;
  front_image_path: string;
  back_image_path: string;
  status: string;
  reject_reason: string | null;
  created_at: string;
  phone: string;
  full_name: string | null;
  district: string | null;
  upazila: string | null;
}

export interface ActivityFlag {
  id: string;
  user_id: string;
  flag_type: string;
  detail: string;
  created_at: string;
}

export interface ReportItem {
  id: string;
  reporter_id: string;
  reported_user_id: string;
  reporter_phone: string;
  reported_phone: string;
  reported_is_suspended: boolean;
  reason: string;
  created_at: string;
}

export interface Announcement {
  id: string;
  title: string;
  body: string;
  created_at: string;
}

async function request<T>(path: string, options: RequestInit = {}, accessToken?: string): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string> | undefined) ?? {}),
  };
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

  const res = await fetch(`${API_URL}${path}`, { ...options, headers });
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error ?? `HTTP ${res.status}`);
  }
  return data;
}

export const api = {
  loginWithPassword: (phone: string, password: string) =>
    request<{ accessToken: string; refreshToken: string; user: { id: string; role: string } }>(
      '/api/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ phone, role: 'admin', password }),
      }
    ),

  requestOtp: (phone: string) =>
    request<{ ok: boolean; expiresInSeconds: number }>('/api/auth/otp/request', {
      method: 'POST',
      body: JSON.stringify({ phone, role: 'admin' }),
    }),

  verifyOtp: (phone: string, code: string) =>
    request<{ accessToken: string; refreshToken: string; user: { id: string; role: string } }>(
      '/api/auth/otp/verify',
      {
        method: 'POST',
        body: JSON.stringify({ phone, role: 'admin', code }),
      }
    ),

  getCounts: (token: string) => request<AdminCounts>('/api/admin/counts', {}, token),

  getNidQueue: (token: string) => request<NidQueueItem[]>('/api/admin/nid/queue', {}, token),

  reviewNid: (token: string, id: string, decision: 'approved' | 'rejected', reason?: string) =>
    request(`/api/admin/nid/${id}/review`, {
      method: 'POST',
      body: JSON.stringify({ decision, reason }),
    }, token),

  getFlags: (token: string) => request<ActivityFlag[]>('/api/admin/flags', {}, token),

  resolveFlag: (token: string, id: string) =>
    request(`/api/admin/flags/${id}/resolve`, { method: 'POST' }, token),

  getReports: (token: string) => request<ReportItem[]>('/api/admin/reports', {}, token),

  reviewReport: (token: string, id: string, confirmed: boolean) =>
    request(
      `/api/admin/reports/${id}/review`,
      {
        method: 'POST',
        body: JSON.stringify({ confirmed }),
      },
      token
    ),

  getNidSignedUrls: (token: string, id: string) =>
    request<{ frontUrl: string; backUrl: string; expiresInSeconds: number }>(
      `/api/admin/nid/${id}/images`,
      {},
      token
    ),

  getAnnouncements: () => request<Announcement[]>('/api/announcements'),

  createAnnouncement: (token: string, title: string, body: string) =>
    request<Announcement>(
      '/api/admin/announcements',
      {
        method: 'POST',
        body: JSON.stringify({ title, body }),
      },
      token
    ),
};
