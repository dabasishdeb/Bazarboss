import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  api,
  type ActivityFlag,
  type AdminCounts,
  type Announcement,
  type NidQueueItem,
  type ReportItem,
} from './api';

type Tab = 'nid' | 'reports' | 'flags' | 'announcements';

export function App() {
  const [token, setToken] = useState<string | null>(() => sessionStorage.getItem('bb_admin_token'));
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [tab, setTab] = useState<Tab>('nid');
  const [counts, setCounts] = useState<AdminCounts | null>(null);
  const [queue, setQueue] = useState<NidQueueItem[]>([]);
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [flags, setFlags] = useState<ActivityFlag[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});
  const [signedUrls, setSignedUrls] = useState<Record<string, { frontUrl: string; backUrl: string }>>({});
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');

  const loadDashboard = useCallback(async (accessToken: string) => {
    setError(null);
    try {
      const [c, q, r, f, a] = await Promise.all([
        api.getCounts(accessToken),
        api.getNidQueue(accessToken),
        api.getReports(accessToken),
        api.getFlags(accessToken),
        api.getAnnouncements(),
      ]);
      setCounts(c);
      setQueue(q);
      setReports(r);
      setFlags(f);
      setAnnouncements(a);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load data');
    }
  }, []);

  useEffect(() => {
    if (token) void loadDashboard(token);
  }, [token, loadDashboard]);

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.loginWithPassword(phone, password);
      sessionStorage.setItem('bb_admin_token', res.accessToken);
      setToken(res.accessToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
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

  async function handleViewNidImages(id: string) {
    if (!token) return;
    setError(null);
    try {
      const urls = await api.getNidSignedUrls(token, id);
      setSignedUrls((prev) => ({ ...prev, [id]: { frontUrl: urls.frontUrl, backUrl: urls.backUrl } }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to sign NID image URLs');
    }
  }

  async function handleReviewReport(id: string, confirmed: boolean) {
    if (!token) return;
    setError(null);
    try {
      await api.reviewReport(token, id, confirmed);
      await loadDashboard(token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Report review failed');
    }
  }

  async function handleResolveFlag(id: string) {
    if (!token) return;
    setError(null);
    try {
      await api.resolveFlag(token, id);
      await loadDashboard(token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Flag resolve failed');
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
    setPassword('');
  }

  if (!token) {
    return (
      <div className="container" style={{ maxWidth: 440, marginTop: 48 }}>
        <div className="card">
          <h1>Bazarboss Admin</h1>
          <p className="muted">অ্যাডমিন ফোন নম্বর ও পাসওয়ার্ড দিয়ে লগইন করুন</p>
          {error && <div className="error">{error}</div>}
          <form onSubmit={handleLogin}>
            <label>
              Phone (01XXXXXXXXX)
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="01XXXXXXXXX"
                required
              />
            </label>
            <label>
              Password
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="********"
                minLength={8}
                required
              />
            </label>
            <button type="submit" disabled={loading}>
              {loading ? 'Logging in...' : 'Login'}
            </button>
          </form>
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
        <button className={tab === 'reports' ? '' : 'secondary'} onClick={() => setTab('reports')}>
          Reports ({reports.length})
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
                <div className="row" style={{ margin: '8px 0' }}>
                  <button type="button" className="secondary" onClick={() => void handleViewNidImages(item.id)}>
                    View Signed NID Images (2m)
                  </button>
                </div>
                {signedUrls[item.id] && (
                  <div className="row" style={{ marginBottom: 8 }}>
                    <a href={signedUrls[item.id].frontUrl} target="_blank" rel="noreferrer">Front Image</a>
                    <a href={signedUrls[item.id].backUrl} target="_blank" rel="noreferrer">Back Image</a>
                  </div>
                )}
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

      {tab === 'reports' && (
        <div>
          {reports.length === 0 ? (
            <div className="card muted">কোনো খোলা রিপোর্ট নেই / No open reports.</div>
          ) : (
            reports.map((r) => (
              <div className="card" key={r.id}>
                <div><strong>Reported:</strong> {r.reported_phone} (by {r.reporter_phone})</div>
                <div>{r.reason}</div>
                <div className="muted">{new Date(r.created_at).toLocaleString()}</div>
                <div className="row" style={{ marginTop: 8 }}>
                  <button className="danger" onClick={() => void handleReviewReport(r.id, true)}>
                    Confirm Report (3 = Suspend)
                  </button>
                  <button className="secondary" onClick={() => void handleReviewReport(r.id, false)}>
                    Dismiss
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
                <div className="row" style={{ marginTop: 8 }}>
                  <button className="secondary" onClick={() => void handleResolveFlag(f.id)}>
                    Mark Resolved
                  </button>
                </div>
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
