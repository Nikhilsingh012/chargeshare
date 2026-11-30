import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Heart, Trash2 } from 'lucide-react';
import { api } from '../api';

type Fav = { id: string; title: string; connectorType: string; powerKw: string; pricePerKwhPaise?: number; latitude: number; longitude: number };

export default function Favourites() {
  const navigate = useNavigate();
  const [items, setItems] = useState<Fav[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!localStorage.getItem('charge-share-token')) { navigate('/login', { replace: true }); return; }
    api<{ favourites: Fav[] }>('/me/favourites')
      .then((d) => setItems(d.favourites))
      .catch((r: Error & { status?: number }) => (r.status === 401 ? navigate('/login') : setError(r.message)))
      .finally(() => setLoading(false));
  }, [navigate]);

  const remove = async (id: string) => {
    try { await api(`/me/favourites/${id}`, { method: 'DELETE' }); setItems((v) => v.filter((x) => x.id !== id)); }
    catch (r) { setError(r instanceof Error ? r.message : 'Unable to remove favourite.'); }
  };

  if (loading) return <main className="placeholder section-wrap"><p className="section-kicker">Saved</p><h1>Favourites</h1><p>Loading…</p></main>;

  return (
    <main className="placeholder section-wrap">
      <p className="section-kicker">Driver · Saved</p>
      <h1>Favourite chargers</h1>
      {error && <p className="error">{error}</p>}
      {items.length === 0 ? (
        <div className="form-card empty-state">
          <Heart size={28} />
          <p>No saved chargers yet. Tap the heart on any charger to keep it here.</p>
          <Link className="button primary" to="/find">Find chargers <ArrowRight size={16} /></Link>
        </div>
      ) : (
        <div className="card-grid">
          {items.map((f) => (
            <article key={f.id} className="info-card">
              <header><h3>{f.title}</h3><button className="button chip danger" onClick={() => remove(f.id)} aria-label="Remove favourite"><Trash2 size={15} /></button></header>
              <p className="muted">{f.connectorType} · {f.powerKw} kW · {f.pricePerKwhPaise ? `₹${(f.pricePerKwhPaise / 100).toFixed(2)}/kWh` : 'Free'}</p>
              <Link className="button secondary" to={`/chargers/${f.id}`}>View charger <ArrowRight size={16} /></Link>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}