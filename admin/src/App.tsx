import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, type ActivityFlag, type AdminCounts, type Announcement, type NidQueueItem } from './api';

type Tab = 'nid' | 'flags' | 'announcements';

export function App() {
  const [token, setToken] = useState<string | null>(() => sessionStorage.getItem('bb_admin_token'));
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [tab, setTab] = useState<Tab>('nid');
  const [counts, setCounts] = useState<AdminCounts | null>(null);
  const [queue, setQueue] = useState<NidQueueItem[]>([]);
  const [flags, setFlags] = useState<ActivityFlag[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');

  const loadDashboard = useCallback(async (accessToken: string) => {
    setError(null);
    try {
      const [c, q, f, a] = await Promise.all([
        api.getCounts(accessToken),
        api.getNidQueue(accessToken),
        api.getFlags(accessToken),
        api.getAnnouncements(),
      ]);
      setCounts(c);
      setQueue(q);
      setFlags(f);
      setAnnouncements(a);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load data');
    }
  }, []);

  useEffect(() => {
    if (token) void loadDashboard(token);
  }, [token, loadDashboard]);

  async function handleRequestOtp(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await api.requestOtp(phone);
      setOtpSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OTP request failed');
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyOtp(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.verifyOtp(phone, otp);
      sessionStorage.setItem('bb_admin_token', res.accessToken);
      setToken(res.accessToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OTP verification failed');
    } finally {
      setLoading(false);
    }
  }

  async function handleReview(id: string, decision: 'approved' | 'rejected') {
    if (!token) return;
    const reason = rejectReasons[id]?.trim();
    if (decision === 'rejected' && !reason) {
      setError('প্রত্যাখ্যানের কারণ লিখুন / Rejection reason is required');
      return;
    }
    setError(null);
    try {
      await api.reviewNid(token, id, decision, reason);
      await loadDashboard(token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Review failed');
    }
  }

  async function handleAnnouncement(e: FormEvent) {
    e.preventDefault();
    if (!token) return;
    setError(null);
    try {
      await api.createAnnouncement(token, annTitle.trim(), annBody.trim());
      setAnnTitle('');
      setAnnBody('');
      await loadDashboard(token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish announcement');
    }
  }

  function handleLogout() {
    sessionStorage.removeItem('bb_admin_token');
    setToken(null);
    setCounts(null);
    setQueue([]);
    setFlags([]);
    setOtpSent(false);
    setOtp('');
  }

  if (!token) {
    return (
      <div className="container" style={{ maxWidth: 440, marginTop: 48 }}>
        <div className="card">
          <h1>Bazarboss Admin</h1>
          <p className="muted">অ্যাডমিন ফোন নম্বর দিয়ে OTP লগইন করুন</p>
          {error && <div className="error">{error}</div>}
          {!otpSent ? (
            <form onSubmit={handleRequestOtp}>
              <label>
                Phone (01XXXXXXXXX)
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="01XXXXXXXXX"
                  required
                />
              </label>
              <button type="submit" disabled={loading}>
                {loading ? 'Sending...' : 'Send OTP'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp}>
              <label>
                6-digit OTP
                <input
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  inputMode="numeric"
                  maxLength={6}
                  required
                />
              </label>
              <div className="row">
                <button type="submit" disabled={loading}>
                  {loading ? 'Verifying...' : 'Verify & Login'}
                </button>
                <button type="button" className="secondary" onClick={() => setOtpSent(false)}>
                  Back
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="container">
      <div className="header">
        <h1>Bazarboss Admin</h1>
        <div className="row">
          <button type="button" className="secondary" onClick={() => void loadDashboard(token)}>
            Refresh
          </button>
          <button type="button" className="danger" onClick={handleLogout}>
            Logout
          </button>
        </div>
      </div>

      {error && <div className="error">{error}</div>}

      {counts && (
        <div className="grid">
          <div className="stat"><div className="stat-value">{counts.farmers}</div><div className="stat-label">Farmers</div></div>
          <div className="stat"><div className="stat-value">{counts.buyers}</div><div className="stat-label">Buyers</div></div>
          <div className="stat"><div className="stat-value">{counts.pending_nid}</div><div className="stat-label">Pending NID</div></div>
          <div className="stat"><div className="stat-value">{counts.active_listings}</div><div className="stat-label">Active Listings</div></div>
          <div className="stat"><div className="stat-value">{counts.completed_orders}</div><div className="stat-label">Completed Orders</div></div>
          <div className="stat"><div className="stat-value">{counts.open_reports}</div><div className="stat-label">Open Reports</div></div>
          <div className="stat"><div className="stat-value">{counts.open_flags}</div><div className="stat-label">Open Flags</div></div>
        </div>
      )}

      <div className="tabs">
        <button className={tab === 'nid' ? '' : 'secondary'} onClick={() => setTab('nid')}>
          NID Queue ({queue.length})
        </button>
        <button className={tab === 'flags' ? '' : 'secondary'} onClick={() => setTab('flags')}>
          Flags ({flags.length})
        </button>
        <button className={tab === 'announcements' ? '' : 'secondary'} onClick={() => setTab('announcements')}>
          Announcements ({announcements.length})
        </button>
      </div>

      {tab === 'nid' && (
        <div>
          {queue.length === 0 ? (
            <div className="card muted">কোনো পেন্ডিং NID যাচাইকরণ নেই / No pending NID submissions.</div>
          ) : (
            queue.map((item) => (
              <div className="card" key={item.id}>
                <div><strong>{item.full_name || 'Unnamed'}</strong> ({item.role}) — {item.phone}</div>
                <div className="muted">{item.district || '-'}, {item.upazila || '-'}</div>
                <div className="muted">Front: {item.front_image_path} | Back: {item.back_image_path}</div>
                <input
                  placeholder="Rejection reason (required if rejecting)"
                  value={rejectReasons[item.id] ?? ''}
                  onChange={(e) => setRejectReasons((prev) => ({ ...prev, [item.id]: e.target.value }))}
                />
                <div className="row">
                  <button onClick={() => void handleReview(item.id, 'approved')}>
                    Approve (অ্যাডমিন যাচাইকৃত)
                  </button>
                  <button className="danger" onClick={() => void handleReview(item.id, 'rejected')}>
                    Reject
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'flags' && (
        <div>
          {flags.length === 0 ? (
            <div className="card muted">কোনো সক্রিয় ফ্ল্যাগ নেই / No open activity flags.</div>
          ) : (
            flags.map((f) => (
              <div className="card" key={f.id}>
                <strong>{f.flag_type}</strong> — user {f.user_id}
                <div>{f.detail}</div>
                <div className="muted">{new Date(f.created_at).toLocaleString()}</div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'announcements' && (
        <div>
          <form className="card" onSubmit={handleAnnouncement}>
            <h3>Publish Announcement</h3>
            <input
              placeholder="Title"
              value={annTitle}
              onChange={(e) => setAnnTitle(e.target.value)}
              required
            />
            <textarea
              placeholder="Announcement body"
              value={annBody}
              onChange={(e) => setAnnBody(e.target.value)}
              rows={3}
              required
            />
            <button type="submit">Publish</button>
          </form>
          {announcements.length === 0 ? (
            <div className="card muted">কোনো ঘোষণা নেই / No announcements yet.</div>
          ) : (
            announcements.map((a) => (
              <div className="card" key={a.id}>
                <strong>{a.title}</strong>
                <p>{a.body}</p>
                <div className="muted">{new Date(a.created_at).toLocaleString()}</div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
