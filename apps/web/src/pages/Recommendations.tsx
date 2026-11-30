import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Heart, LocateFixed, MapPin } from 'lucide-react';
import { api } from '../api';

type Rec = {
  id: string; title: string; connectorType: string; chargingType: string; powerKw: string;
  pricePerKwhPaise: number | null; distanceKm: number; compatible: boolean; reasons: string[];
};
type Vehicle = { id: string; label: string };

export default function Recommendations() {
  const navigate = useNavigate();
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [vehicleId, setVehicleId] = useState('');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [radius, setRadius] = useState('25');
  const [recs, setRecs] = useState<Rec[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [locating, setLocating] = useState(false);

  useEffect(() => {
    if (!localStorage.getItem('charge-share-token')) { navigate('/login', { replace: true }); return; }
    api<{ vehicles: Vehicle[] }>('/me/vehicles').then((d) => { setVehicles(d.vehicles); if (d.vehicles[0]) setVehicleId(d.vehicles[0].id); }).catch(() => undefined);
  }, [navigate]);

  const locate = () => {
    if (!navigator.geolocation) { setError('Geolocation is not supported by this browser.'); return; }
    setLocating(true); setError('');
    navigator.geolocation.getCurrentPosition(
      (p) => { setCoords({ lat: p.coords.latitude, lng: p.coords.longitude }); setLat(String(p.coords.latitude)); setLng(String(p.coords.longitude)); setLocating(false); },
      () => { setError('Location permission denied. Enter coordinates manually.'); setLocating(false); },
      { timeout: 10000 },
    );
  };

  const search = async (e?: React.FormEvent) => {
    e?.preventDefault(); setError(''); setRecs([]); setLoading(true);
    const latitude = coords ? coords.lat : Number(lat);
    const longitude = coords ? coords.lng : Number(lng);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) { setError('Enter valid latitude and longitude.'); setLoading(false); return; }
    try {
      const qs = new URLSearchParams({ latitude: String(latitude), longitude: String(longitude), radiusKm: radius });
      if (vehicleId) qs.set('vehicleId', vehicleId);
      const result = await api<{ recommendations: Rec[] }>(`/recommendations?${qs.toString()}`);
      setRecs(result.recommendations);
    } catch (r) { setError(r instanceof Error ? r.message : 'Unable to load recommendations.'); }
    finally { setLoading(false); }
  };

  const toggleFav = async (id: string, saved: boolean) => {
    try { await api(`/me/favourites/${id}`, { method: saved ? 'DELETE' : 'POST' }); }
    catch (r) { setError(r instanceof Error ? r.message : 'Unable to update favourite.'); }
  };

  const [favs, setFavs] = useState<Set<string>>(new Set());
  useEffect(() => { api<{ favourites: { id: string }[] }>('/me/favourites').then((d) => setFavs(new Set(d.favourites.map((f) => f.id)))).catch(() => undefined); }, []);

  return (
    <main className="placeholder section-wrap">
      <p className="section-kicker">Driver · Discover</p>
      <h1>Recommended chargers</h1>
      <p className="find-sub">Ranked by vehicle compatibility, price, power and distance — using live listings.</p>

      <form className="form-card stack-form" onSubmit={search}>
        <div className="two-col">
          <label>Vehicle
            <select value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}>
              <option value="">Any vehicle</option>
              {vehicles.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
            </select>
          </label>
          <label>Radius (km)<input type="number" min="1" max="100" value={radius} onChange={(e) => setRadius(e.target.value)} /></label>
        </div>
        <div className="two-col">
          <label>Latitude<input value={lat} onChange={(e) => { setLat(e.target.value); setCoords(null); }} placeholder="12.34" /></label>
          <label>Longitude<input value={lng} onChange={(e) => { setLng(e.target.value); setCoords(null); }} placeholder="77.61" /></label>
        </div>
        <div className="row-actions">
          <button type="button" className="button secondary" onClick={locate} disabled={locating}><LocateFixed size={16} /> {locating ? 'Locating…' : 'Use my location'}</button>
          <button type="submit" className="button primary" disabled={loading}>{loading ? 'Searching…' : 'Find chargers'} <ArrowRight size={16} /></button>
        </div>
        {error && <p className="error">{error}</p>}
      </form>

      {loading && <p className="notice">Loading recommendations…</p>}
      {!loading && recs.length === 0 && <div className="form-card empty-state"><MapPin size={26} /><p>No chargers found. Try a wider radius or a different location.</p></div>}
      <div className="card-grid">
        {recs.map((r) => {
          const saved = favs.has(r.id);
          return (
            <article key={r.id} className="info-card">
              <header><h3>{r.title}</h3><button className={`button chip ${saved ? 'danger' : ''}`} onClick={() => { toggleFav(r.id, saved); setFavs((s) => { const n = new Set(s); saved ? n.delete(r.id) : n.add(r.id); return n; }); }} aria-label="Toggle favourite"><Heart size={15} /></button></header>
              <p className="muted">{r.connectorType} · {r.chargingType} · {r.powerKw} kW · {r.distanceKm.toFixed(1)} km</p>
              <p className="muted">{r.pricePerKwhPaise ? `₹${(r.pricePerKwhPaise / 100).toFixed(2)}/kWh` : 'Free'}</p>
              {!r.compatible && <span className="status-pill status-incompatible">Incompatible</span>}
              <ul className="reason-list">{r.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
              <Link className="button secondary" to={`/chargers/${r.id}`}>View charger <ArrowRight size={16} /></Link>
            </article>
          );
        })}
      </div>
    </main>
  );
}