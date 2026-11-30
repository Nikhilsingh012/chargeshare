import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BatteryCharging, Clock, IndianRupee, Zap } from 'lucide-react';
import { api } from '../api';

type Vehicle = { id: string; label: string; batteryKwh?: number | null };
type Estimate = { energyKwh: number; energyWithLossesKwh: number; durationMinutes: number; effectivePowerKw: number; costPaise: number; isEstimate: true };

export default function Calculator() {
  const navigate = useNavigate();
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [vehicleId, setVehicleId] = useState('');
  const [current, setCurrent] = useState('20');
  const [target, setTarget] = useState('80');
  const [battery, setBattery] = useState('50');
  const [power, setPower] = useState('7.4');
  const [price, setPrice] = useState('10');
  const [loss, setLoss] = useState('10');
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!localStorage.getItem('charge-share-token')) { navigate('/login', { replace: true }); return; }
    api<{ vehicles: Vehicle[] }>('/me/vehicles').then((d) => {
      setVehicles(d.vehicles);
      if (d.vehicles[0]) { setVehicleId(d.vehicles[0].id); if (d.vehicles[0].batteryKwh) setBattery(String(d.vehicles[0].batteryKwh)); }
    }).catch(() => undefined);
  }, [navigate]);

  const calc = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError(''); setEstimate(null);
    try {
      const result = await api<{ estimate: Estimate }>('/charging-estimate', {
        method: 'POST',
        body: JSON.stringify({
          currentPercent: Number(current), targetPercent: Number(target), batteryKwh: Number(battery),
          chargerPowerKw: Number(power), pricePerKwhPaise: Math.round(Number(price) * 100), lossPercent: Number(loss),
          ...(vehicleId ? { vehicleId } : {}),
        }),
      });
      setEstimate(result.estimate);
    } catch (r) { setError(r instanceof Error ? r.message : 'Unable to calculate.'); }
    finally { setBusy(false); }
  };

  const hours = estimate ? Math.floor(estimate.durationMinutes / 60) : 0;
  const mins = estimate ? estimate.durationMinutes % 60 : 0;

  return (
    <main className="placeholder section-wrap">
      <p className="section-kicker">Driver · Tools</p>
      <h1>Charging cost &amp; time</h1>
      <p className="find-sub">Estimates only — real sessions vary with temperature, taper and the vehicle's charging curve.</p>
      <div className="account-grid">
        <form className="form-card stack-form" onSubmit={calc}>
          <label>Vehicle (applies power limits)
            <select value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}>
              <option value="">No vehicle</option>
              {vehicles.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
            </select>
          </label>
          <div className="two-col">
            <label>Current %<input type="number" min="0" max="100" value={current} onChange={(e) => setCurrent(e.target.value)} /></label>
            <label>Target %<input type="number" min="0" max="100" value={target} onChange={(e) => setTarget(e.target.value)} /></label>
          </div>
          <label>Battery capacity (kWh)<input type="number" min="1" step="0.1" value={battery} onChange={(e) => setBattery(e.target.value)} /></label>
          <div className="two-col">
            <label>Charger power (kW)<input type="number" min="0.1" step="0.1" value={power} onChange={(e) => setPower(e.target.value)} /></label>
            <label>Price (₹/kWh)<input type="number" min="0" step="0.1" value={price} onChange={(e) => setPrice(e.target.value)} /></label>
          </div>
          <label>Losses (%)<input type="number" min="0" max="50" value={loss} onChange={(e) => setLoss(e.target.value)} /></label>
          {error && <p className="error">{error}</p>}
          <button className="button primary" disabled={busy} type="submit">{busy ? 'Calculating…' : 'Calculate estimate'}</button>
        </form>

        <section className="form-card">
          <h3>Estimate</h3>
          {estimate ? (
            <div className="estimate-grid">
              <div><Zap size={18} /><span>Energy needed</span><strong>{estimate.energyKwh} kWh</strong><small>{estimate.energyWithLossesKwh} kWh with losses</small></div>
              <div><Clock size={18} /><span>Time to target</span><strong>{hours ? `${hours}h ` : ''}{mins}m</strong><small>at {estimate.effectivePowerKw} kW effective</small></div>
              <div><IndianRupee size={18} /><span>Electricity cost</span><strong>₹{(estimate.costPaise / 100).toFixed(2)}</strong><small>estimate</small></div>
              <div><BatteryCharging size={18} /><span>Target</span><strong>{target}%</strong><small>from {current}%</small></div>
            </div>
          ) : <p className="notice">Enter your battery and charger details, then calculate.</p>}
          <p className="notice">All figures are estimates and exclude parking or booking fees.</p>
        </section>
      </div>
    </main>
  );
}