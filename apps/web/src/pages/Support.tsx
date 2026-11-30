import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LifeBuoy } from 'lucide-react';
import { api } from '../api';

type Ticket = { id: string; category: string; description: string; status: string; created_at: string };

export default function Support() {
  const navigate = useNavigate();
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [category, setCategory] = useState('general');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!localStorage.getItem('charge-share-token')) { navigate('/login', { replace: true }); return; }
    api<{ supportRequests: Ticket[] }>('/support-requests').then((d) => setTickets(d.supportRequests ?? [])).catch(() => undefined);
  }, [navigate]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      const res = await api<{ supportRequest: Ticket }>('/support-requests', { method: 'POST', body: JSON.stringify({ category, description: description.trim() }) });
      setTickets((t) => [res.supportRequest, ...t]);
      setDescription('');
      setNotice('Ticket raised. Our team will review it.');
    } catch (r) { setError(r instanceof Error ? r.message : 'Unable to raise ticket.'); }
    finally { setBusy(false); }
  };

  return (
    <main className="placeholder section-wrap">
      <p className="section-kicker">Help · Support</p>
      <h1>Raise a ticket</h1>
      <div className="account-grid">
        <form className="form-card stack-form" onSubmit={submit}>
          <h3><LifeBuoy size={18} /> New ticket</h3>
          <label>Category
            <select value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="general">General</option>
              <option value="charger_issue">Charger issue</option>
              <option value="payment">Payment</option>
              <option value="safety">Safety</option>
              <option value="account">Account</option>
            </select>
          </label>
          <label>How can we help?<textarea rows={4} required value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Describe the issue…" /></label>
          {error && <p className="error">{error}</p>}
          {notice && <p className="success">{notice}</p>}
          <button className="button primary" disabled={busy} type="submit">{busy ? 'Submitting…' : 'Submit ticket'}</button>
        </form>
        <section className="form-card">
          <h3>Your tickets</h3>
          {tickets.length === 0 ? <p className="notice">No tickets yet.</p> : (
            <ul className="review-list">{tickets.map((t) => (
              <li key={t.id}><div className="row-between"><strong>{t.category}</strong><span className={`status-pill status-${t.status}`}>{t.status}</span></div><p>{t.description}</p><span className="muted">{new Date(t.created_at).toLocaleString()}</span></li>
            ))}</ul>
          )}
        </section>
      </div>
    </main>
  );
}