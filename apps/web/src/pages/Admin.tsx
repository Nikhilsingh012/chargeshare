import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';

type User = { id: string; email: string; role: string; suspendedAt?: string | null; displayName?: string | null };
type Charger = { id: string; title: string; hostId: string; status: string; verificationStatus: string };
type Report = { id: string; chargerId?: string | null; category: string; description: string; status: string };
type Booking = { id: string; title: string; status: string; startsAt: string };
type PlatformStats = { totalUsers: number; totalChargers: number; bookingsByStatus: { status: string; count: number }[]; grossRevenuePaise: number };

export default function Admin() {
  const navigate = useNavigate();
  const [role, setRole] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [users, setUsers] = useState<User[]>([]);
  const [chargers, setChargers] = useState<Charger[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [stats, setStats] = useState<PlatformStats | null>(null);
  const [commission, setCommission] = useState('0');
  const [loading, setLoading] = useState(true);

  const load = async () => {
    const [u, c, r, b, s, cfg] = await Promise.all([
      api<{ users: User[] }>('/admin/users'),
      api<{ chargers: Charger[] }>('/admin/chargers'),
      api<{ reports: Report[] }>('/admin/reports'),
      api<{ bookings: Booking[] }>('/admin/bookings'),
      api<PlatformStats>('/admin/analytics'),
      api<{ platformCommissionPercent: number }>('/admin/settings'),
    ]);
    setUsers(u.users); setChargers(c.chargers); setReports(r.reports); setBookings(b.bookings); setStats(s); setCommission(String(cfg.platformCommissionPercent));
  };

  useEffect(() => {
    if (!localStorage.getItem('charge-share-token')) { navigate('/login', { replace: true }); return; }
    api<{ user: { role: string } }>('/auth/me')
      .then((d) => { setRole(d.user.role); if (d.user.role === 'admin') return load(); })
      .catch((r: Error & { status?: number }) => (r.status === 401 ? navigate('/login') : setError(r.message)))
      .finally(() => setLoading(false));
  }, [navigate]);

  const act = async (fn: () => Promise<unknown>, message: string) => {
    setError(''); setNotice('');
    try { await fn(); setNotice(message); await load(); }
    catch (r) { setError(r instanceof Error ? r.message : 'Action failed.'); }
  };

  if (loading) return <main className="placeholder section-wrap"><h1>Admin</h1><p>Loading…</p></main>;
  if (role !== 'admin') return <main className="placeholder section-wrap"><p className="section-kicker">Admin</p><h1>Administrators only</h1><p className="error">Your account does not have admin access.</p></main>;

  const pending = chargers.filter((c) => c.verificationStatus === 'pending');

  return (
    <main className="placeholder section-wrap">
      <p className="section-kicker">Admin · Control room</p>
      <h1>Admin dashboard</h1>
      {error && <p className="error">{error}</p>}
      {notice && <p className="success">{notice}</p>}

      {stats && (
        <div className="stat-grid">
          <div className="stat-card"><span>Users</span><strong>{stats.totalUsers}</strong></div>
          <div className="stat-card"><span>Chargers</span><strong>{stats.totalChargers}</strong></div>
          <div className="stat-card"><span>Gross revenue</span><strong>₹{(stats.grossRevenuePaise / 100).toFixed(2)}</strong></div>
          <div className="stat-card"><span>Bookings</span><strong>{stats.bookingsByStatus.reduce((s, x) => s + Number(x.count), 0)}</strong><small>{stats.bookingsByStatus.map((x) => `${x.status}: ${x.count}`).join(' · ')}</small></div>
        </div>
      )}

      <section className="form-card">
        <h3>Commission settings</h3>
        <div className="inline-form">
          <input type="number" min="0" max="100" step="0.1" value={commission} onChange={(e) => setCommission(e.target.value)} />
          <span>%</span>
          <button className="button primary" onClick={() => act(() => api('/admin/settings', { method: 'PUT', body: JSON.stringify({ platformCommissionPercent: Number(commission) }) }), 'Commission updated.')}>Save</button>
        </div>
      </section>

      <section className="form-card">
        <h3>Verification requests ({pending.length})</h3>
        {pending.length === 0 ? <p className="notice">Nothing pending.</p> : pending.map((c) => (
          <div key={c.id} className="row-between"><span>{c.title}</span><span className="row-actions">
            <button className="button chip" onClick={() => act(() => api(`/chargers/${c.id}/approve`, { method: 'PATCH' }), 'Charger approved.')}>Approve</button>
            <button className="button chip danger" onClick={() => act(() => api(`/chargers/${c.id}/reject`, { method: 'PATCH' }), 'Charger rejected.')}>Reject</button>
          </span></div>
        ))}
      </section>

      <section className="form-card">
        <h3>Reports ({reports.length})</h3>
        {reports.length === 0 ? <p className="notice">No reports.</p> : reports.map((r) => (
          <div key={r.id} className="report-row"><div><strong>{r.category}</strong><span className="muted">{r.description}</span></div>
            {r.status !== 'resolved' && r.status !== 'closed' && <button className="button chip" onClick={() => act(() => api(`/admin/reports/${r.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'resolved' }) }), 'Report resolved.')}>Resolve</button>}
          </div>
        ))}
      </section>

      <section className="form-card">
        <h3>Users ({users.length})</h3>
        <div className="table-wrap"><table className="data-table">
          <thead><tr><th>Email</th><th>Role</th><th>Status</th><th></th></tr></thead>
          <tbody>{users.map((u) => (
            <tr key={u.id}><td>{u.email}</td><td>{u.role}</td><td>{u.suspendedAt ? 'suspended' : 'active'}</td>
              <td><button className="button chip" onClick={() => act(() => api(`/admin/users/${u.id}`, { method: 'PATCH', body: JSON.stringify({ suspended: !u.suspendedAt }) }), 'User updated.')}>{u.suspendedAt ? 'Unsuspend' : 'Suspend'}</button></td></tr>
          ))}</tbody>
        </table></div>
      </section>

      <section className="form-card">
        <h3>Bookings ({bookings.length})</h3>
        <div className="table-wrap"><table className="data-table">
          <thead><tr><th>Charger</th><th>Start</th><th>Status</th></tr></thead>
          <tbody>{bookings.map((b) => <tr key={b.id}><td>{b.title}</td><td>{new Date(b.startsAt).toLocaleString()}</td><td>{b.status}</td></tr>)}</tbody>
        </table></div>
      </section>
    </main>
  );
}