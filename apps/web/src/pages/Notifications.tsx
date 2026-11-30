import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { api } from '../api';

type Note = { id: string; kind: string; bookingId?: string | null; message: string; readAt?: string | null; createdAt: string };

export default function Notifications() {
  const navigate = useNavigate();
  const [notes, setNotes] = useState<Note[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!localStorage.getItem('charge-share-token')) { navigate('/login', { replace: true }); return; }
    api<{ notifications: Note[] }>('/notifications')
      .then((d) => setNotes(d.notifications))
      .catch((r: Error & { status?: number }) => (r.status === 401 ? navigate('/login') : setError(r.message)))
      .finally(() => setLoading(false));
  }, [navigate]);

  const markRead = async (id: string) => {
    try { await api(`/notifications/${id}/read`, { method: 'PATCH' }); setNotes((n) => n.map((x) => x.id === id ? { ...x, readAt: new Date().toISOString() } : x)); }
    catch (r) { setError(r instanceof Error ? r.message : 'Unable to update notification.'); }
  };

  if (loading) return <main className="placeholder section-wrap"><h1>Notifications</h1><p>Loading…</p></main>;

  return (
    <main className="placeholder section-wrap">
      <p className="section-kicker">Account · Inbox</p>
      <h1>Notifications</h1>
      {error && <p className="error">{error}</p>}
      {notes.length === 0 ? (
        <div className="form-card empty-state"><Bell size={26} /><p>You're all caught up.</p></div>
      ) : (
        <ul className="review-list">{notes.map((n) => (
          <li key={n.id} className={n.readAt ? '' : 'unread'}>
            <div className="row-between"><strong>{n.kind.replace(/_/g, ' ')}</strong>{!n.readAt && <button className="button chip" onClick={() => markRead(n.id)}>Mark read</button>}</div>
            <p>{n.message}</p>
            <span className="muted">{new Date(n.createdAt).toLocaleString()}</span>
          </li>
        ))}</ul>
      )}
    </main>
  );
}