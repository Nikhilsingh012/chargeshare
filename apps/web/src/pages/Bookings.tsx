import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, CheckCircle2, KeyRound, Star } from 'lucide-react';
import { api } from '../api';

type Booking = {
  id: string; title: string; startsAt: string; endsAt: string; status: string;
  checkInPin?: string | null; checkedInAt?: string | null;
};
type Session = { id: string; bookingId: string; status: string; energyKwh?: number | null; finalCostPaise?: number | null };

export default function Bookings() {
  const navigate = useNavigate();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pin, setPin] = useState<Record<string, string>>({});
  const [energy, setEnergy] = useState<Record<string, string>>({});
  const [rating, setRating] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!localStorage.getItem('charge-share-token')) { navigate('/login', { replace: true }); return; }
    Promise.all([
      api<{ bookings: Booking[] }>('/me/bookings'),
      api<{ sessions: Session[] }>('/me/charging-sessions'),
    ]).then(([b, s]) => { setBookings(b.bookings); setSessions(s.sessions); })
      .catch((r: Error & { status?: number }) => (r.status === 401 ? navigate('/login') : setError(r.message)))
      .finally(() => setLoading(false));
  }, [navigate]);

  const checkIn = async (id: string) => {
    setBusy(id); setError(''); setNotice('');
    try { await api(`/bookings/${id}/check-in`, { method: 'POST', body: JSON.stringify({ pin: pin[id] ?? '' }) }); setNotice('Checked in. You can now complete the session.'); setBookings((all) => all.map((b) => b.id === id ? { ...b, status: 'in_progress' } : b)); }
    catch (r) { setError(r instanceof Error ? r.message : 'Check-in failed.'); }
    finally { setBusy(null); }
  };

  const complete = async (sessionId: string) => {
    setBusy(sessionId); setError(''); setNotice('');
    try {
      const res = await api<{ finalCostPaise: number }>(`/charging-sessions/${sessionId}/complete`, { method: 'POST', body: JSON.stringify({ energyKwh: Number(energy[sessionId]) }) });
      setNotice(`Session completed. Final cost ₹${(res.finalCostPaise / 100).toFixed(2)}.`);
      setSessions((all) => all.map((s) => s.id === sessionId ? { ...s, status: 'completed' } : s));
      setBookings((all) => all.map((b) => sessions.find((s) => s.id === sessionId)?.bookingId === b.id ? { ...b, status: 'completed' } : b));
    } catch (r) { setError(r instanceof Error ? r.message : 'Unable to complete session.'); }
    finally { setBusy(null); }
  };

  const cancel = async (id: string) => {
    setBusy(id); setError(''); setNotice('');
    try { await api(`/bookings/${id}/cancel`, { method: 'PATCH' }); setBookings((all) => all.map((b) => b.id === id ? { ...b, status: 'cancelled' } : b)); setNotice('Booking cancelled.'); }
    catch (r) { setError(r instanceof Error ? r.message : 'Unable to cancel booking.'); }
    finally { setBusy(null); }
  };

  const review = async (id: string) => {
    setBusy(id); setError(''); setNotice('');
    try { await api(`/bookings/${id}/review`, { method: 'POST', body: JSON.stringify({ rating: Number(rating[id] ?? '5') }) }); setNotice('Thanks! Your review was published.'); }
    catch (r) { setError(r instanceof Error ? r.message : 'Unable to submit review.'); }
    finally { setBusy(null); }
  };

  if (loading) return <main className="placeholder section-wrap"><p className="section-kicker">Driver · Bookings</p><h1>Your bookings</h1><p>Loading…</p></main>;

  const activeSession = (bookingId: string) => sessions.find((s) => s.bookingId === bookingId && s.status === 'in_progress');

  return (
    <main className="placeholder section-wrap">
      <p className="section-kicker">Driver · Bookings</p>
      <h1>Your bookings</h1>
      {error && <p className="error">{error}</p>}
      {notice && <p className="success">{notice}</p>}
      {bookings.length === 0 ? (
        <div className="form-card empty-state"><p>No bookings yet.</p><Link className="button primary" to="/find">Find a charger <ArrowRight size={16} /></Link></div>
      ) : (
        <div className="booking-list">
          {bookings.map((b) => {
            const session = activeSession(b.id);
            return (
              <article key={b.id} className="info-card">
                <header><h3>{b.title}</h3><span className={`status-pill status-${b.status}`}>{b.status.replace(/_/g, ' ')}</span></header>
                <p className="muted">{new Date(b.startsAt).toLocaleString()} → {new Date(b.endsAt).toLocaleString()}</p>

                {b.status === 'confirmed' && b.checkInPin && (
                  <div className="checkin-box">
                    <KeyRound size={18} />
                    <div><span>Check-in PIN</span><strong className="pin">{b.checkInPin}</strong></div>
                  </div>
                )}

                {b.status === 'confirmed' && (
                  <div className="inline-form">
                    <input placeholder="Enter 6-digit PIN" value={pin[b.id] ?? ''} onChange={(e) => setPin({ ...pin, [b.id]: e.target.value })} />
                    <button className="button primary" disabled={busy === b.id} onClick={() => checkIn(b.id)}>{busy === b.id ? 'Checking…' : 'Check in'}</button>
                    <button className="button chip danger" disabled={busy === b.id} onClick={() => cancel(b.id)}>Cancel</button>
                  </div>
                )}

                {session && (
                  <div className="inline-form">
                    <input type="number" min="0.1" step="0.1" placeholder="Energy delivered (kWh)" value={energy[session.id] ?? ''} onChange={(e) => setEnergy({ ...energy, [session.id]: e.target.value })} />
                    <button className="button primary" disabled={busy === session.id} onClick={() => complete(session.id)}>{busy === session.id ? 'Completing…' : 'Complete session'}</button>
                  </div>
                )}

                {b.status === 'completed' && (
                  <div className="inline-form">
                    <Star size={16} />
                    <select value={rating[b.id] ?? '5'} onChange={(e) => setRating({ ...rating, [b.id]: e.target.value })}>
                      {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} star{n > 1 ? 's' : ''}</option>)}
                    </select>
                    <button className="button secondary" disabled={busy === b.id} onClick={() => review(b.id)}>{busy === b.id ? 'Sending…' : 'Review'}</button>
                  </div>
                )}

                {b.checkedInAt && <p className="success"><CheckCircle2 size={14} /> Checked in at {new Date(b.checkedInAt).toLocaleTimeString()}</p>}
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}