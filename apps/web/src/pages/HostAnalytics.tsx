import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Activity, CalendarClock, IndianRupee, Star, TrendingUp, Zap } from 'lucide-react';
import { api } from '../api';

type Analytics = {
  totalBookings: number;
  statusCounts: { status: string; count: number }[];
  earningsPaise: { total: number; thisMonth: number };
  earningsByMonth: { month: string; total: number }[];
  sessions: { count: number; energyKwh: number; minutes: number };
  utilizationPercent: number;
  cancellationRatePercent: number;
  averageRating: number;
  reviewCount: number;
  popularBookingHours: { hour: number; count: number }[];
};

const rupees = (paise: number) => `₹${(paise / 100).toFixed(2)}`;

export default function HostAnalytics() {
  const navigate = useNavigate();
  const [data, setData] = useState<Analytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!localStorage.getItem('charge-share-token')) { navigate('/login', { replace: true }); return; }
    api<Analytics>('/me/analytics')
      .then(setData)
      .catch((r: Error & { status?: number }) => (r.status === 401 ? navigate('/login') : setError(r.message)))
      .finally(() => setLoading(false));
  }, [navigate]);

  if (loading) return <main className="placeholder section-wrap"><p className="section-kicker">Host · Insights</p><h1>Analytics</h1><p>Loading…</p></main>;
  if (error) return <main className="placeholder section-wrap"><p className="error">{error}</p></main>;
  if (!data) return null;

  return (
    <main className="placeholder section-wrap">
      <p className="section-kicker">Host · Insights</p>
      <h1>Host analytics</h1>
      <p className="find-sub">Live figures from your chargers, bookings and sessions.</p>
      <div className="stat-grid">
        <div className="stat-card"><IndianRupee size={20} /><span>This month</span><strong>{rupees(data.earningsPaise.thisMonth)}</strong><small>Total {rupees(data.earningsPaise.total)}</small></div>
        <div className="stat-card"><CalendarClock size={20} /><span>Bookings</span><strong>{data.totalBookings}</strong><small>{data.statusCounts.map((s) => `${s.status}: ${s.count}`).join(' · ') || 'none'}</small></div>
        <div className="stat-card"><Zap size={20} /><span>Sessions</span><strong>{data.sessions.count}</strong><small>{data.sessions.energyKwh.toFixed(1)} kWh delivered</small></div>
        <div className="stat-card"><Activity size={20} /><span>Utilization (30d)</span><strong>{data.utilizationPercent}%</strong><small>of available charger time</small></div>
        <div className="stat-card"><TrendingUp size={20} /><span>Cancellation rate</span><strong>{data.cancellationRatePercent}%</strong><small>across all bookings</small></div>
        <div className="stat-card"><Star size={20} /><span>Average rating</span><strong>{data.averageRating || '—'}</strong><small>{data.reviewCount} review(s)</small></div>
      </div>

      <section className="form-card">
        <h3>Earnings (last 6 months)</h3>
        {data.earningsByMonth.length === 0 ? <p className="notice">No completed earnings yet.</p> : (
          <div className="bar-chart">
            {data.earningsByMonth.map((m) => {
              const max = Math.max(...data.earningsByMonth.map((x) => x.total), 1);
              return (
                <div className="bar-col" key={m.month}>
                  <span className="bar-value">₹{(m.total / 100).toFixed(0)}</span>
                  <div className="bar-track"><div className="bar-fill" style={{ height: `${Math.max(4, (m.total / max) * 100)}%` }} /></div>
                  <span className="bar-label">{m.month.slice(5)}/{m.month.slice(2, 4)}</span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="form-card">
        <h3>Popular booking hours</h3>
        {data.popularBookingHours.length === 0 ? <p className="notice">No bookings in the last 90 days.</p> : (
          <ul className="hours-list">
            {data.popularBookingHours.map((h) => (
              <li key={h.hour}><span>{String(h.hour).padStart(2, '0')}:00</span><span className="bar" style={{ width: `${Math.min(100, h.count * 10)}%` }} /><strong>{h.count}</strong></li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}