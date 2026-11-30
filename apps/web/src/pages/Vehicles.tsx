import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Car, Plus, Trash2 } from 'lucide-react';
import { api } from '../api';

type Vehicle = {
  id: string;
  label: string;
  brand?: string | null;
  model?: string | null;
  variant?: string | null;
  batteryKwh?: number | null;
  connectorTypes: string[];
  maxAcPowerKw?: number | null;
  maxDcPowerKw?: number | null;
  maxChargingRateKw?: number | null;
};

const CONNECTORS = ['Type 2', 'CCS2', 'CCS', 'CHAdeMO', 'Tesla', 'GB/T'];
const empty = { label: '', brand: '', model: '', variant: '', batteryKwh: '', connectorTypes: ['Type 2'] as string[], maxAcPowerKw: '', maxDcPowerKw: '', maxChargingRateKw: '' };

export default function Vehicles() {
  const navigate = useNavigate();
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [form, setForm] = useState(empty);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!localStorage.getItem('charge-share-token')) { navigate('/login', { replace: true }); return; }
    api<{ vehicles: Vehicle[] }>('/me/vehicles')
      .then((d) => setVehicles(d.vehicles))
      .catch((r: Error & { status?: number }) => (r.status === 401 ? navigate('/login') : setError(r.message)))
      .finally(() => setLoading(false));
  }, [navigate]);

  const toggleConnector = (c: string) => setForm((f) => ({ ...f, connectorTypes: f.connectorTypes.includes(c) ? f.connectorTypes.filter((x) => x !== c) : [...f.connectorTypes, c] }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setSaving(true); setError(''); setNotice('');
    try {
      const body = {
        label: form.label.trim(),
        brand: form.brand.trim() || undefined,
        model: form.model.trim() || undefined,
        variant: form.variant.trim() || undefined,
        batteryKwh: form.batteryKwh ? Number(form.batteryKwh) : undefined,
        connectorTypes: form.connectorTypes,
        maxAcPowerKw: form.maxAcPowerKw ? Number(form.maxAcPowerKw) : undefined,
        maxDcPowerKw: form.maxDcPowerKw ? Number(form.maxDcPowerKw) : undefined,
        maxChargingRateKw: form.maxChargingRateKw ? Number(form.maxChargingRateKw) : undefined,
      };
      const result = await api<{ vehicle: Vehicle }>('/me/vehicles', { method: 'POST', body: JSON.stringify(body) });
      setVehicles((v) => [result.vehicle, ...v]);
      setForm(empty);
      setNotice('Vehicle saved. It will now be used for compatibility filtering.');
    } catch (r) { setError(r instanceof Error ? r.message : 'Unable to save vehicle.'); }
    finally { setSaving(false); }
  };

  const remove = async (id: string) => {
    try { await api(`/me/vehicles/${id}`, { method: 'DELETE' }); setVehicles((v) => v.filter((x) => x.id !== id)); }
    catch (r) { setError(r instanceof Error ? r.message : 'Unable to delete vehicle.'); }
  };

  if (loading) return <main className="placeholder section-wrap"><p className="section-kicker">Your garage</p><h1>Vehicle profiles</h1><p>Loading…</p></main>;

  return (
    <main className="section-wrap list-page">
      <header className="section-wrap">
        <p className="section-kicker">Driver · Garage</p>
        <h1>Vehicle profiles</h1>
        <p className="find-sub">Save your EV so we can flag compatible chargers and estimate real charging power.</p>
      </header>
      <div className="account-grid">
        <section className="form-card">
          <h3><Car size={18} /> Add a vehicle</h3>
          <form className="stack-form" onSubmit={save}>
            <label>Label<input required placeholder="e.g. My Nexon EV" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} /></label>
            <div className="two-col">
              <label>Brand<input value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} /></label>
              <label>Model<input value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} /></label>
            </div>
            <label>Variant<input value={form.variant} onChange={(e) => setForm({ ...form, variant: e.target.value })} /></label>
            <div className="two-col">
              <label>Battery (kWh)<input type="number" min="1" step="0.1" value={form.batteryKwh} onChange={(e) => setForm({ ...form, batteryKwh: e.target.value })} /></label>
              <label>Max charge rate (kW)<input type="number" min="0" step="0.1" value={form.maxChargingRateKw} onChange={(e) => setForm({ ...form, maxChargingRateKw: e.target.value })} /></label>
            </div>
            <div className="two-col">
              <label>Max AC (kW)<input type="number" min="0" step="0.1" value={form.maxAcPowerKw} onChange={(e) => setForm({ ...form, maxAcPowerKw: e.target.value })} /></label>
              <label>Max DC (kW)<input type="number" min="0" step="0.1" value={form.maxDcPowerKw} onChange={(e) => setForm({ ...form, maxDcPowerKw: e.target.value })} /></label>
            </div>
            <fieldset className="connector-picker">
              <legend>Connector types</legend>
              {CONNECTORS.map((c) => (
                <label key={c} className="chip-check">
                  <input type="checkbox" checked={form.connectorTypes.includes(c)} onChange={() => toggleConnector(c)} /> {c}
                </label>
              ))}
            </fieldset>
            {error && <p className="error">{error}</p>}
            {notice && <p className="success">{notice}</p>}
            <button className="button primary" disabled={saving} type="submit">{saving ? 'Saving…' : 'Save vehicle'} <Plus size={16} /></button>
          </form>
        </section>

        <section className="form-card">
          <h3>Saved vehicles</h3>
          {vehicles.length === 0 ? <p className="notice">No vehicles yet. Add one to unlock compatibility filtering.</p> : (
            <ul className="vehicle-list">
              {vehicles.map((v) => (
                <li key={v.id} className="vehicle-item">
                  <div>
                    <strong>{v.label}</strong>
                    <span className="muted">{[v.brand, v.model, v.variant].filter(Boolean).join(' ') || '—'}</span>
                    <span className="muted">{v.batteryKwh ? `${v.batteryKwh} kWh · ` : ''}{v.connectorTypes.join(', ')}</span>
                  </div>
                  <button className="button chip danger" onClick={() => remove(v.id)} aria-label="Delete vehicle"><Trash2 size={15} /></button>
                </li>
              ))}
            </ul>
          )}
          <Link className="button secondary" to="/recommendations">Find compatible chargers <ArrowRight size={16} /></Link>
        </section>
      </div>
    </main>
  );
}