import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, BatteryCharging, CheckCircle2, CreditCard, ImagePlus, MapPin, ShieldCheck, Trash2, Zap } from 'lucide-react';
import { api } from '../api';

type Photo = { id: string; url: string; caption?: string | null };

type Charger = {
  id: string;
  title: string;
  description?: string | null;
  exactAddress?: string | null;
  connectorType: string;
  chargingType?: string;
  powerKw: string | number;
  pricePerKwhPaise?: number | null;
  pricingModel?: string;
  verificationStatus?: string;
  status?: string;
};

type BookingResult = { booking: { id: string; status: string; checkInPin?: string | null } };

export default function ChargerDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [charger, setCharger] = useState<Charger | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const defaultStart = new Date(Date.now() + 60 * 60_000);
  const [date, setDate] = useState(() => defaultStart.toISOString().slice(0, 10));
  const [startTime, setStartTime] = useState(() => `${String(defaultStart.getHours()).padStart(2, '0')}:${String(defaultStart.getMinutes()).padStart(2, '0')}`);
  const [duration, setDuration] = useState('60');
  const [kwh, setKwh] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [booking, setBooking] = useState<BookingResult['booking'] | null>(null);
  const [paying, setPaying] = useState(false);
  const [paid, setPaid] = useState(false);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [isHost, setIsHost] = useState(false);
  const [photoUrl, setPhotoUrl] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setPhotoUrl(String(reader.result));
    reader.readAsDataURL(file);
  };

  useEffect(() => {
    if (!id) return;
    api<{ photos: Photo[] }>(`/chargers/${id}/photos`).then((d) => setPhotos(d.photos)).catch(() => undefined);
    const token = localStorage.getItem('charge-share-token');
    if (token) {
      api<{ chargers: { id: string }[] }>('/me/chargers').then((d) => setIsHost(d.chargers.some((c) => c.id === id))).catch(() => undefined);
    }
  }, [id]);

  const addPhoto = async () => {
    if (!id || !photoUrl.trim()) return;
    setPhotoBusy(true); setError('');
    try {
      const res = await api<{ photo: Photo }>(`/chargers/${id}/photos`, { method: 'POST', body: JSON.stringify({ url: photoUrl.trim() }) });
      setPhotos((p) => [...p, res.photo]); setPhotoUrl('');
    } catch (r) { setError(r instanceof Error ? r.message : 'Unable to add photo.'); }
    finally { setPhotoBusy(false); }
  };

  const removePhoto = async (photoId: string) => {
    if (!id) return;
    try { await api(`/chargers/${id}/photos/${photoId}`, { method: 'DELETE' }); setPhotos((p) => p.filter((x) => x.id !== photoId)); }
    catch (r) { setError(r instanceof Error ? r.message : 'Unable to remove photo.'); }
  };

  useEffect(() => {
    if (!id) return;
    api<{ charger: Charger }>(`/chargers/${id}`)
      .then((d) => setCharger(d.charger))
      .catch((r: Error) => setError(r.message))
      .finally(() => setLoading(false));
  }, [id]);

  const pricePerKwh = charger?.pricePerKwhPaise != null ? charger.pricePerKwhPaise / 100 : 0;
  const estimateCost = kwh ? (pricePerKwh * Number(kwh)).toFixed(2) : null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id) return;
    setError(''); setSubmitting(true);
    const startsAt = new Date(`${date}T${startTime}:00`);
    const endsAt = new Date(startsAt.getTime() + Number(duration) * 60_000);
    try {
      const result = await api<BookingResult>('/bookings', {
        method: 'POST',
        body: JSON.stringify({
          chargerId: id,
          startsAt: startsAt.toISOString(),
          endsAt: endsAt.toISOString(),
          estimatedKwh: kwh ? Number(kwh) : undefined,
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      setBooking(result.booking);
    } catch (r) { setError(r instanceof Error ? r.message : 'Unable to create booking.'); }
    finally { setSubmitting(false); }
  };

  const pay = async () => {
    if (!booking) return;
    setPaying(true); setError('');
    try {
      const order = await api<{ orderId: string; providerOrderId: string }>('/paymentorders', {
        method: 'POST',
        body: JSON.stringify({ bookingId: booking.id }),
      });
      await api('/paymentverification', {
        method: 'POST',
        body: JSON.stringify({ bookingId: booking.id, providerOrderId: order.providerOrderId, providerPaymentId: `mock_${order.orderId}`, providerSignature: '' }),
      });
      setPaid(true);
    } catch (r) { setError(r instanceof Error ? r.message : 'Payment failed.'); }
    finally { setPaying(false); }
  };

  if (loading) return <main className="placeholder section-wrap"><p>Loading charger…</p></main>;
  if (error && !charger) return <main className="placeholder section-wrap"><p className="error">{error}</p><Link className="button primary" to="/find">Back to chargers</Link></main>;
  if (!charger) return null;

  return (
    <main className="placeholder section-wrap charger-detail">
      <p className="section-kicker">Charger details</p>
      <h1>{charger.title}</h1>
      <p className="muted">{charger.description || 'Community charging point'}</p>

      <div className="detail-badges">
        <span className="badge"><Zap size={14} /> {charger.connectorType} · {charger.chargingType ?? 'AC'} · {charger.powerKw} kW</span>
        <span className="badge price">{pricePerKwh > 0 ? `₹${pricePerKwh.toFixed(2)}/kWh` : 'Free'}</span>
        <span className="badge"><ShieldCheck size={14} /> {charger.verificationStatus ?? 'unverified'}</span>
        {charger.exactAddress && <span className="badge"><MapPin size={14} /> {charger.exactAddress}</span>}
      </div>

      <section className="form-card">
        <h3>Photos</h3>
        {photos.length === 0 ? <p className="notice">No photos yet.</p> : (
          <div className="photo-grid">{photos.map((p) => (
            <figure className="photo-item" key={p.id}>
              <img src={p.url} alt={p.caption || charger.title} loading="lazy" />
              {isHost && <button className="photo-remove" onClick={() => removePhoto(p.id)} aria-label="Remove photo"><Trash2 size={14} /></button>}
            </figure>
          ))}</div>
        )}
        {isHost && (
          <div className="inline-form">
            <input placeholder="Image URL (https://…)" value={photoUrl.startsWith('data:') ? '' : photoUrl} onChange={(e) => setPhotoUrl(e.target.value)} />
            <button type="button" className="button secondary" onClick={() => fileRef.current?.click()}><ImagePlus size={16} /> Upload</button>
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={onFile} />
            <button className="button secondary" onClick={addPhoto} disabled={photoBusy || !photoUrl.trim()}><ImagePlus size={16} /> {photoBusy ? 'Adding…' : 'Add photo'}</button>
          </div>
        )}
      </section>

      {booking ? (
        <section className="form-card">
          <h3><CheckCircle2 size={18} /> Booking {booking.status === 'confirmed' ? 'confirmed' : booking.status.replace(/_/g, ' ')}</h3>
          {booking.checkInPin && <div className="checkin-box"><div><span>Check-in PIN</span><strong className="pin">{booking.checkInPin}</strong></div></div>}
          {booking.status === 'confirmed' && !paid && (
            <div className="row-actions">
              <button className="button primary" onClick={pay} disabled={paying}><CreditCard size={16} /> {paying ? 'Processing…' : 'Pay now (test mode)'}</button>
            </div>
          )}
          {paid && <p className="success">Payment verified (test mode).</p>}
          <p className="notice">Amounts use the platform test payment provider — no real money is charged.</p>
          <Link className="button secondary" to="/bookings">Go to my bookings <ArrowRight size={16} /></Link>
        </section>
      ) : (
        <form className="form-card stack-form" onSubmit={submit}>
          <h3>Book a charging spot</h3>
          <div className="two-col">
            <label>Date<input type="date" required value={date} onChange={(e) => setDate(e.target.value)} /></label>
            <label>Start time<input type="time" required value={startTime} onChange={(e) => setStartTime(e.target.value)} /></label>
          </div>
          <div className="two-col">
            <label>Duration (minutes)<input type="number" min="15" max="1440" step="15" required value={duration} onChange={(e) => setDuration(e.target.value)} /></label>
            <label>Estimated energy (kWh{pricePerKwh > 0 ? '' : ', optional'})<input type="number" min="0.1" step="0.1" required={pricePerKwh > 0} value={kwh} onChange={(e) => setKwh(e.target.value)} /></label>
          </div>
          {estimateCost && <p className="notice"><BatteryCharging size={14} /> Estimated electricity: ₹{estimateCost}</p>}
          {error && <p className="error">{error}</p>}
          <button className="button primary" disabled={submitting} type="submit">{submitting ? 'Booking…' : 'Confirm booking'} <ArrowRight size={16} /></button>
          <p className="notice">You'll get a check-in PIN once the booking is confirmed. Payment is test-mode only.</p>
        </form>
      )}
    </main>
  );
}