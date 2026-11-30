import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Clock, MapPin, Plus, Trash2 } from 'lucide-react';
import Map from '../components/Map';
import ChargingScene from '../components/ChargingScene';
import {
  BATTERY_KWH,
  chargingEstimate,
  formatHoursMinutes,
  geocodeCandidates,
  number,
  reverseGeocode,
  type GeoResult,
} from '../lib/stations';
import { api } from '../api';

const CHARGER_CATEGORIES = ['Home wall box', 'Commercial AC', 'DC fast charger'] as const;
const CONNECTOR_TYPES = ['Type 2', 'CCS2', 'CCS', 'CHAdeMO', 'Tesla', 'GB/T'];
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;

type ConnectorRow = { type: string; kw: string };
type DaySchedule = { on: boolean; start: string; end: string };

const WEEK: DaySchedule[] = [
  { on: true, start: '08:00', end: '20:00' },
  { on: true, start: '08:00', end: '20:00' },
  { on: true, start: '08:00', end: '20:00' },
  { on: true, start: '08:00', end: '20:00' },
  { on: true, start: '08:00', end: '20:00' },
  { on: true, start: '08:00', end: '20:00' },
  { on: false, start: '08:00', end: '20:00' },
];

export default function ListCharger() {
  const navigate = useNavigate();
  const signedIn = !!localStorage.getItem('charge-share-token');

  const [listingName, setListingName] = useState('');
  const [category, setCategory] = useState<(typeof CHARGER_CATEGORIES)[number]>('Home wall box');
  const [connectors, setConnectors] = useState<ConnectorRow[]>([{ type: 'Type 2', kw: '7.4' }]);
  const [price, setPrice] = useState('0.30');
  const [description, setDescription] = useState('');
  const [address, setAddress] = useState('');
  const [addressQuery, setAddressQuery] = useState('');
  const [addressStatus, setAddressStatus] = useState('');
  const [candidates, setCandidates] = useState<GeoResult[]>([]);
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null);
  const [mapCenter, setMapCenter] = useState<{ lat: number; lng: number } | null>(null);
  const [open24, setOpen24] = useState(false);
  const [schedule, setSchedule] = useState<DaySchedule[]>(WEEK.map((day) => ({ ...day })));
  const [publishing, setPublishing] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState('');
  const [published, setPublished] = useState<{ id: string; title: string } | null>(null);

  const primaryKw = Math.max(0, number(connectors[0]?.kw));
  const estimate = useMemo(() => chargingEstimate(primaryKw), [primaryKw]);
  const enabledDays = schedule.filter((day) => day.on || open24).length;

  useEffect(() => {
    if (!signedIn) return;
    if (mapCenter) return;
    api<{ chargers: Array<{ latitude: number | string; longitude: number | string }> }>('/me/chargers')
      .then((data) => {
        const first = data.chargers[0];
        if (first) setMapCenter({ lat: number(first.latitude), lng: number(first.longitude) });
      })
      .catch(() => { /* preview defaults are fine */ });
  }, [signedIn, mapCenter]);

  const updateSchedule = (index: number, patch: Partial<DaySchedule>) => {
    setSchedule((days) => days.map((day, position) => (position === index ? { ...day, ...patch } : day)));
  };

  const addConnector = () => setConnectors((rows) => [...rows, { type: 'CCS2', kw: '50' }]);
  const removeConnector = (index: number) => setConnectors((rows) => (rows.length > 1 ? rows.filter((_, position) => position !== index) : rows));
  const updateConnector = (index: number, patch: Partial<ConnectorRow>) =>
    setConnectors((rows) => rows.map((row, position) => (position === index ? { ...row, ...patch } : row)));

  const chooseCandidate = (result: GeoResult) => {
    setPin({ lat: result.lat, lng: result.lng });
    setMapCenter({ lat: result.lat, lng: result.lng });
    setAddress(result.label);
    setCandidates([]);
    setAddressStatus('Pinned to that exact address — click the map to fine-tune if the door is off.');
  };

  const searchAddress = async () => {
    if (!addressQuery.trim()) return;
    setAddressStatus('Searching…');
    setCandidates([]);
    try {
      const results = await geocodeCandidates(addressQuery.trim());
      if (!results.length) { setAddressStatus('No place matched that address. Remove the flat/house No. (e.g. "BPTP Park Floors, Sector 77") or click the map to drop the pin.'); return; }
      if (results.length === 1) {
        chooseCandidate(results[0]);
        return;
      }
      setAddressStatus('Several matches — pick the precise one:');
      setCandidates(results);
    } catch {
      setAddressStatus('Search failed. Click the map to drop the pin manually.');
    }
  };

  const useCurrentLocation = () => {
    if (!navigator.geolocation) { setAddressStatus('Geolocation is not supported by this browser. Click the map to drop a pin.'); return; }
    setLocating(true);
    setAddressStatus('Locating you…');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const next = { lat: position.coords.latitude, lng: position.coords.longitude };
        setPin(next);
        setMapCenter(next);
        setAddressStatus('Pin set to your current location — fetching the address…');
        setLocating(false);
        void reverseGeocode(next.lat, next.lng).then((label) => {
          if (label) { setAddress(label); setAddressStatus('Current location set — address filled. Edit it to add the flat/tower No.'); }
          else setAddressStatus('Current location set from your device.');
        });
      },
      () => { setLocating(false); setAddressStatus('Location permission denied. Click the map or search the address instead.'); },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const toggleAllHours = (next: boolean) => {
    setOpen24(next);
    if (next) setSchedule((days) => days.map((day) => ({ ...day, on: true, start: '00:00', end: '23:59' })));
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    if (!listingName.trim()) { setError('Give your listing a name.'); return; }
    if (!connectors[0]?.kw || !Number(connectors[0].kw)) { setError('Add at least one connector with its power rating in kW.'); return; }
    if (!pin) { setError('Click the map to drop a pin where the charger lives.'); return; }
    if (enabledDays === 0) { setError('Turn on at least one day because the charger is available.'); return; }

    setPublishing(true);
    const chargingType = category === 'DC fast charger' ? 'DC' : 'AC';
    const operatingHours: Record<string, string> = {};
    DAYS.forEach((day, index) => {
      const dayTimes = schedule[index];
      // Only include days the host switched on — off days stay out of the window.
      if (dayTimes && (dayTimes.on || open24)) {
        operatingHours[day.toLowerCase()] = open24 || timesAllWeek(dayTimes)
          ? '24h'
          : `${dayTimes.start}-${dayTimes.end}`;
      }
    });
    try {
      const result = await api<{ charger: { id: string; title: string }; token?: string }>('/chargers', {
        method: 'POST',
        body: JSON.stringify({
          title: listingName.trim(),
          description: description.trim() || undefined,
          category: category === 'Home wall box' ? 'private' : 'commercial',
          chargingType,
          latitude: pin.lat,
          longitude: pin.lng,
          exactAddress: address.trim() || undefined,
          connectorType: connectors[0].type,
          powerKw: Number(connectors[0].kw),
          pricingModel: number(price) > 0 ? 'per_kwh' : 'free',
          pricePerKwhPaise: number(price) > 0 ? Math.round(number(price) * 100) : undefined,
          operatingHours,
          accessInstructions: description.trim() || undefined,
          availabilityConfig: { open24, days: schedule.map((day) => ({ on: day.on || open24, start: open24 ? '00:00' : day.start, end: open24 ? '23:59' : day.end })) },
        }),
      });
      // First publish promotes a driver account to host — keep the refreshed session token.
      if (result.token) localStorage.setItem('charge-share-token', result.token);
      setPublished(result.charger);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to publish the charger.');
    } finally {
      setPublishing(false);
    }
  };

  if (published) {
    return (
      <main className="placeholder section-wrap">
        <p className="section-kicker">Host · Add charger</p>
        <h1>Charger published ⚡</h1>
        <p className="success"><strong>{published.title}</strong> now has a pin on the driver map at your coordinates.</p>
        <p className="notice">It shows for you right away. Public verification is pending, so drivers use preview accounts meanwhile.</p>
        <div className="hero-actions">
          <button className="button primary" onClick={() => navigate('/find')}>View it on the map</button>
          <button className="button secondary" onClick={() => { setPublished(null); setListingName(''); setPin(null); }}>Add another charger</button>
        </div>
      </main>
    );
  }

  return (
    <main className="list-page">
      <header className="section-wrap">
        <p className="section-kicker">Host · Add charger</p>
        <h1>List your charger</h1>
        <p className="find-sub">Connectors, power, price, location and hours. The preview panel shows exactly what drivers will see — including how long a full charge takes.</p>
      </header>

      {!signedIn ? (
        <main className="section-wrap list-guest-grid">
          <div className="form-card">
            <p>Sign in with your account to publish a charging point — your first listing makes you a host automatically.</p>
            <Link className="button primary" to="/login">Log in to continue <ArrowRight size={16} /></Link>
          </div>
        </main>
      ) : (
        <>
          <form className="section-wrap list-grid" onSubmit={submit}>
            <div className="list-form">
              <section className="list-card">
                <h2>1 · Charger type</h2>
                <label>Listing name
                  <input required placeholder="e.g. Driveway Type 2 — 22 kW" value={listingName} onChange={(event) => setListingName(event.target.value)} />
                </label>
                <label>Charger type
                  <select value={category} onChange={(event) => setCategory(event.target.value as typeof category)}>
                    {CHARGER_CATEGORIES.map((option) => <option key={option}>{option}</option>)}
                  </select>
                </label>
              </section>

              <section className="list-card">
                <header className="list-card-head">
                  <h2>2 · Connectors &amp; power</h2>
                  <button type="button" className="button chip" onClick={addConnector}><Plus size={15} /> Add connector</button>
                </header>
                {connectors.map((row, index) => (
                  <div className="connector-row" key={index}>
                    <select value={row.type} onChange={(event) => updateConnector(index, { type: event.target.value })}>
                      {CONNECTOR_TYPES.map((type) => <option key={type}>{type}</option>)}
                    </select>
                    <input type="number" min="1" step="0.1" value={row.kw} onChange={(event) => updateConnector(index, { kw: event.target.value })} />
                    <span>kW</span>
                    <button type="button" className="danger" onClick={() => removeConnector(index)} aria-label="Remove connector"><Trash2 size={15} /></button>
                  </div>
                ))}
                <p className="estimate-note">
                  <Clock size={15} /> At {primaryKw || '—'} kW a {BATTERY_KWH} kWh battery gains roughly{' '}
                  <strong>{formatHoursMinutes(estimate.minutesTo80)}</strong> in 20–80% and about{' '}
                  <strong>{formatHoursMinutes(estimate.minutesFull)}</strong> from 0–100% (10% charging loss included).
                </p>
              </section>

              <section className="list-card">
                <h2>3 · Price</h2>
                <div className="price-row">
                  <input type="number" min="0" step="0.01" value={price} onChange={(event) => setPrice(event.target.value)} />
                  <span>/kWh</span>
                </div>
                <p className="notice">Payments stay disabled in this preview — billing is only enabled once server-side verification exists.</p>
              </section>

              <section className="list-card list-map-card">
                <h2>4 · Location</h2>
                <div className="place-search">
                  <MapPin size={16} />
                  <input placeholder="Search the full address — incl. building & flat No. — or click the map" value={addressQuery} onChange={(event) => setAddressQuery(event.target.value)} />
                  <button className="button chip" type="button" onClick={() => searchAddress()}>Find</button>
                  <button className="button chip" type="button" onClick={useCurrentLocation} disabled={locating}>{locating ? 'Locating…' : 'Use current location'}</button>
                </div>
                {candidates.length > 0 && (
                  <div className="geo-candidates">
                    <ul>
                      {candidates.map((candidate) => (
                        <li key={`${candidate.lat},${candidate.lng}`}>
                          <button type="button" onClick={() => chooseCandidate(candidate)}>
                            <MapPin size={13} /> {candidate.label}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <Map
                  className="list-map"
                  stations={[]}
                  pickMode
                  pin={pin}
                  onPickLocation={(position) => {
                    setPin(position);
                    setAddressStatus('Pin dropped — fetching the precise street address…');
                    void reverseGeocode(position.lat, position.lng).then((label) => {
                      if (label) { setAddress(label); setAddressStatus('Pin dropped — address filled from the map. Edit it to add the flat/tower No.'); }
                      else setAddressStatus('Pin dropped at the clicked coordinates.');
                    });
                  }}
                  center={mapCenter}
                  centerZoom={15}
                />
                <div className="coords-row">
                  <span>Address</span>
                  <input placeholder="Click the map or type the address" value={address} onChange={(event) => setAddress(event.target.value)} />
                </div>
                <div className="coords-row">
                  <span>Coordinates</span>
                  <output>{pin ? `${pin.lat.toFixed(6)}, ${pin.lng.toFixed(6)}` : '— no pin yet —'}</output>
                </div>
                {addressStatus && <p className="notice">{addressStatus}</p>}
              </section>

              <section className="list-card">
                <header className="list-card-head">
                  <h2>5 · Operating schedule</h2>
                  <label className="switch-row">
                    <span>Open 24 hours</span>
                    <button type="button" className={`switch${open24 ? ' on' : ''}`} onClick={() => toggleAllHours(!open24)} aria-label="Toggle 24 hours">
                      <span className="knob" />
                    </button>
                  </label>
                </header>
                <p className="notice">Switch each day on or off, then set the window drivers can charge.</p>
                <div className="schedule-grid">
                  {DAYS.map((day, index) => {
                    const dayTimes = schedule[index];
                    if (!dayTimes) return null;
                    const isOn = dayTimes.on || open24;
                    return (
                      <div className={`day-card${isOn ? '' : ' off'}`} key={day}>
                        <div className="day-card-head">
                          <strong>{day.slice(0, 3).toUpperCase()}</strong>
                          <button
                            type="button"
                            className={`switch${isOn ? ' on' : ''}`}
                            onClick={() => updateSchedule(index, { on: !dayTimes.on })}
                            aria-label={`Toggle ${day}`}
                          >
                            <span className="knob" />
                          </button>
                        </div>
                        <input type="time" disabled={!isOn} value={dayTimes.start} onChange={(event) => updateSchedule(index, { start: event.target.value })} />
                        <span>–</span>
                        <input type="time" disabled={!isOn} value={dayTimes.end} onChange={(event) => updateSchedule(index, { end: event.target.value })} />
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="list-card">
                <h2>6 · Description</h2>
                <textarea rows={3} placeholder="Parking instructions, access notes, what is nearby…" value={description} onChange={(event) => setDescription(event.target.value)} />
              </section>

              {error && <p className="error">{error}</p>}
              <div className="publish-row">
                <button className="button primary" type="submit" disabled={publishing}>{publishing ? 'Publishing…' : 'Publish charger'} <ArrowRight size={16} /></button>
                <button className="button secondary" type="button" onClick={() => navigate('/')}>Cancel</button>
              </div>
            </div>

            <aside className="driver-preview">
              <header className="preview-head">
                <span>Driver preview</span>
                <span className="preview-station-badge"><MapPin size={13} /> Your station</span>
              </header>
              <h2>{listingName.trim() || 'Your charger name'}</h2>
              <p className="preview-place">{pin ? address.trim() || `${pin.lat.toFixed(5)}, ${pin.lng.toFixed(5)}` : 'No location yet — drop a pin on the map'}</p>
              <div className="preview-time">
                <span>Charging time</span>
                <strong>{Number.isFinite(estimate.minutesTo80) ? `${formatHoursMinutes(estimate.minutesTo80)} to 80%` : 'Add a kW rating'}</strong>
                <span className="preview-meta">{BATTERY_KWH} kWh battery · {primaryKw || '—'} kW peak · full charge {Number.isFinite(estimate.minutesFull) ? formatHoursMinutes(estimate.minutesFull) : '—'}</span>
              </div>
              <dl>
                <div><dt>Type</dt><dd>{category}</dd></div>
                <div><dt>Connectors</dt><dd>{connectors.filter((row) => number(row.kw) > 0).map((row) => `${row.type} ${row.kw} kW`).join(' · ') || '—'}</dd></div>
                <div><dt>Price</dt><dd>₹{number(price).toFixed(2)}/kWh</dd></div>
                <div><dt>Hours</dt><dd>{open24 ? 'Open 24 hours' : `${enabledDays} day${enabledDays === 1 ? '' : 's'}/week`}</dd></div>
              </dl>
              <footer><Clock size={14} /> {pin ? 'Your pin appears on the driver map at the dropped coordinates.' : 'Drop a pin and the ⚡ station logo is placed on the map instantly.'}</footer>
            </aside>
          </form>
        </>
      )}
    </main>
  );
}

function timesAllWeek(day: DaySchedule) {
  return day.on && day.start === '00:00' && day.end === '23:59';
}
