/// <reference types="vite/client" />
import { StrictMode, Suspense, lazy, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { NavLink, BrowserRouter, Link, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, BatteryCharging, Check, Mail, MapPin, ShieldCheck } from 'lucide-react';
import Map from './components/Map';
import Reveal from './components/Reveal';
import ChargerReviews from './components/ChargerReviews';

const LandingScroll = lazy(() => import('./components/LandingScroll'));
const FindChargers = lazy(() => import('./pages/FindChargers'));
const ListCharger = lazy(() => import('./pages/ListCharger'));
const AuthPage = lazy(() => import('./pages/Auth'));
const ForgotPasswordPage = lazy(() => import('./pages/Auth').then((m) => ({ default: m.ForgotPasswordPage })));
const HowItWorks = lazy(() => import('./pages/HowItWorks'));
const Vehicles = lazy(() => import('./pages/Vehicles'));
const Favourites = lazy(() => import('./pages/Favourites'));
const Calculator = lazy(() => import('./pages/Calculator'));
const Bookings = lazy(() => import('./pages/Bookings'));
const HostAnalytics = lazy(() => import('./pages/HostAnalytics'));
const Admin = lazy(() => import('./pages/Admin'));
const Recommendations = lazy(() => import('./pages/Recommendations'));
const ChargerDetailsPage = lazy(() => import('./pages/ChargerDetails'));
const Support = lazy(() => import('./pages/Support'));
const Notifications = lazy(() => import('./pages/Notifications'));
import { api } from './api';
import './styles.css';
import './styles.cinematic.css';
import 'leaflet/dist/leaflet.css';

const MAP_PROVIDER = import.meta.env.VITE_MAP_PROVIDER as MapProvider ?? 'openstreetmap';
const MAP_TOKEN_AVAILABLE = !!import.meta.env.VITE_MAP_TOKEN;

type MapProvider = 'openstreetmap' | 'google';
type Charger = { id: string; title: string; description?: string; connectorType: string; powerKw: string; pricePerKwhPaise?: number; latitude: number; longitude: number; status?: string; verificationStatus?: string; chargingType?: string };

function Home() {
  return <main>
    <section className="hero section-wrap">
      <div className="eyebrow"><BatteryCharging size={15} /> Charge closer. Share smarter.</div>
      <h1>Power your journey,<br /><em>wherever it leads.</em></h1>
      <p className="hero-copy">Find dependable EV charging from people and places you can trust. Or turn your unused charger into a useful local service.</p>
      <div className="hero-actions"><Link className="button primary" to="/find">Find a charger <ArrowRight size={17} /></Link><Link className="button secondary" to="/list">List your charger</Link></div>
      <div className="hero-note"><ShieldCheck size={17} /> Built around verified listings, transparent prices, and safer access.</div>

    </section>
    <Reveal as="section" className="section-wrap intro-grid reveal-stagger"><div><p className="section-kicker">A better way to charge</p><h2>More access for drivers.<br />More value for hosts.</h2></div><p>ChargeShare is a trusted marketplace for everyday charging, with clear roles, honest availability, and payments designed for the real world.</p></Reveal>
    <Reveal as="section" className="feature-strip section-wrap reveal-stagger"><article><BatteryCharging /><h3>For drivers</h3><p>Discover charging options near your destination, then book with confidence.</p></article><article><MapPin /><h3>For hosts</h3><p>Share a private charger on your terms and build a useful local income stream.</p></article><article><ShieldCheck /><h3>For everyone</h3><p>Verification, clear pricing, and privacy-conscious location sharing from day one.</p></article></Reveal>
    <Reveal as="section" className="cta section-wrap reveal-stagger"><div><p className="section-kicker">Ready to get started?</p><h2>The useful charger may already be nearby.</h2></div><Link className="button light" to="/register">Create an account <ArrowRight size={17} /></Link></Reveal>
  </main>;
}

function Dashboard() {
  const navigate = useNavigate();
  const [data, setData] = useState<{ listings: { status: string; count: number }[]; bookings: { id: string; title: string; status: string; startsAt: string }[] } | null>(null);
  const [hostBookings, setHostBookings] = useState<{ id: string; title: string; status: string; startsAt: string }[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [role, setRole] = useState<string>('driver');
  const [tab, setTab] = useState<'overview' | 'driver' | 'host' | 'admin'>('overview');
  useEffect(() => {
    api<{ user: { role: string } }>('/auth/me')
      .then((d) => { setRole(d.user.role); if (d.user.role === 'admin') setTab('admin'); })
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    let cancelled = false;
    api<typeof data>('/me/dashboard')
      .then((d) => { if (!cancelled) setData(d); })
      .catch((reason: Error & { status?: number }) => {
        if (cancelled) return;
        if (reason.status === 401) {
          navigate('/login', { replace: true });
          return;
        }
        setError(reason.message);
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    api<{ bookings: typeof hostBookings }>('/host/bookings')
      .then((result) => { if (!cancelled) setHostBookings(result.bookings); })
      .catch((reason: Error & { status?: number }) => {
        if (cancelled) return;
        if (reason.status === 401) navigate('/login', { replace: true });
        else setHostBookings([]);
      });
    return () => { cancelled = true; };
  }, [navigate]);
  if (loading && !error && !data) {
    return <main className="placeholder section-wrap"><p className="section-kicker">Your dashboard</p><h1>Welcome back</h1><p>Loading your data…</p></main>;
  }
  const transition = async (id: string, action: 'approve' | 'reject') => {
    try { await api(`/bookings/${id}/${action}`, { method: 'PATCH' }); setHostBookings((items) => items.map((item) => item.id === id ? { ...item, status: action === 'approve' ? 'confirmed' : 'rejected' } : item)); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to update booking.'); } };
  if (error) return <main className="placeholder section-wrap"><p className="error">{error}</p><Link className="button primary" to="/login">Log in again</Link></main>;
  const tabs: Array<{ id: typeof tab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'driver', label: 'Driver' },
    { id: 'host', label: 'Host' },
    ...(role === 'admin' ? [{ id: 'admin' as const, label: 'Admin' }] : []),
  ];
  return (
    <main className="placeholder section-wrap">
      <p className="section-kicker">Your dashboard</p>
      <h1>Welcome back</h1>
      <div className="dash-tabs">
        {tabs.map((t) => <button key={t.id} className={`dash-tab${tab === t.id ? ' active' : ''}`} onClick={() => setTab(t.id)}>{t.label}</button>)}
      </div>

      {tab === 'overview' && <div className="dashboard-grid">
        <section className="form-card"><h3>Quick actions</h3><div className="row-actions"><Link className="button primary" to="/find">Find chargers</Link><Link className="button secondary" to="/list">List your charger</Link></div></section>
        <section className="form-card"><h3>Your bookings</h3>{data?.bookings.length ? data.bookings.slice(0, 5).map((b) => <p key={b.id}>{b.title} · {b.status}</p>) : <p>No bookings yet.</p>}<Link className="button secondary" to="/bookings">All bookings</Link></section>
        <section className="form-card"><h3>Incoming requests</h3>{hostBookings.length ? hostBookings.slice(0, 5).map((b) => <p key={b.id}>{b.title} · {b.status}</p>) : <p>No incoming requests.</p>}<Link className="button secondary" to="/analytics">Host analytics</Link></section>
      </div>}

      {tab === 'driver' && <div className="dashboard-grid">
        <section className="form-card"><h3>Bookings &amp; check-in</h3><p>View confirmed bookings, your check-in PIN, sessions and reviews.</p><Link className="button primary" to="/bookings">Open bookings</Link></section>
        <section className="form-card"><h3>Saved &amp; vehicles</h3><p>Favourite chargers and your EV profiles for compatibility.</p><div className="row-actions"><Link className="button secondary" to="/favourites">Favourites</Link><Link className="button secondary" to="/vehicles">Vehicles</Link></div></section>
        <section className="form-card"><h3>Discover &amp; estimate</h3><p>Recommended chargers and charging cost/time estimates.</p><div className="row-actions"><Link className="button secondary" to="/recommendations">Recommended</Link><Link className="button secondary" to="/calculator">Calculator</Link></div></section>
      </div>}

      {tab === 'host' && <div className="dashboard-grid">
        <section className="form-card"><h3>Your listings</h3>{data?.listings.length ? data.listings.map((item) => <p key={item.status}>{item.status}: <strong>{item.count}</strong></p>) : <p>No listings yet.</p>}<div className="row-actions"><Link className="button primary" to="/list">Add a charger</Link><Link className="button secondary" to="/analytics">Analytics</Link></div></section>
        <section className="form-card"><h3>Incoming requests</h3>{hostBookings.length ? hostBookings.map((booking) => <p key={booking.id}>{booking.title} · {booking.status} {['requested', 'awaiting_host_approval'].includes(booking.status) && <><button className="button secondary" onClick={() => transition(booking.id, 'approve')}>Approve</button><button className="button secondary" onClick={() => transition(booking.id, 'reject')}>Reject</button></>}</p>) : <p>No incoming requests.</p>}</section>
      </div>}

      {tab === 'admin' && <div className="dashboard-grid">
        <section className="form-card"><h3>Admin control room</h3><p>Manage users, verification, reports, bookings and commission.</p><Link className="button primary" to="/admin">Open admin dashboard</Link></section>
      </div>}
    </main>
  );
}

function ChargerDetails() {
  const id = window.location.pathname.split('/').pop();
  const [charger, setCharger] = useState<Charger>();
  const [error, setError] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [estimatedKwh, setEstimatedKwh] = useState('');
  const [bookingMessage, setBookingMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  useEffect(() => { if (id) api<{ charger: Charger }>(`/chargers/${id}`).then((data) => setCharger(data.charger)).catch((reason: Error) => setError(reason.message)); }, [id]);
  const getDirectionsLink = (charger: Charger) => {
    if (MAP_PROVIDER === 'google' && MAP_TOKEN_AVAILABLE) {
      return `https://www.google.com/maps/dir/?api=1&destination=${charger.latitude},${charger.longitude}`;
    }
    // OpenStreetMap fallback: use OSM static map or nominatim
    return `https://www.openstreetmap.org/export#map=18/${charger.latitude}/${charger.longitude}`;
  };
  const submitBooking = async (event: React.FormEvent) => { event.preventDefault(); setSubmitting(true); setBookingMessage(''); try { const result = await api<{ booking: { status: string } }>('/bookings', { method: 'POST', body: JSON.stringify({ chargerId: id, startsAt: new Date(startsAt).toISOString(), endsAt: new Date(endsAt).toISOString(), estimatedKwh: estimatedKwh ? Number(estimatedKwh) : undefined, idempotencyKey: crypto.randomUUID() }) }); setBookingMessage(`Booking request saved with status: ${result.booking.status}.`); } catch (reason) { setBookingMessage(reason instanceof Error ? reason.message : 'Unable to create booking.'); } finally { setSubmitting(false); } };
  return <main className="placeholder section-wrap"><p className="section-kicker">Charger details</p>{error ? <p className="error">{error}</p> : charger ? <><h1>{charger.title}</h1><p>{charger.description ?? 'Community charging point'}</p><div className="form-card"><p>{charger.connectorType} · {charger.chargingType ?? 'AC'} · {charger.powerKw} kW</p><p>Verification: {charger.verificationStatus ?? 'unverified'}</p>{MAP_TOKEN_AVAILABLE && MAP_PROVIDER === 'google' && <a className="button secondary" href={getDirectionsLink(charger)} target="_blank" rel="noreferrer">Get directions <ArrowRight size={17} /></a>}{!MAP_TOKEN_AVAILABLE && MAP_PROVIDER === 'google' && <p className="notice">Configure VITE_MAP_TOKEN for Google Maps directions.</p>}{MAP_PROVIDER === 'openstreetmap' && <a className="button secondary" href={getDirectionsLink(charger)} target="_blank" rel="noreferrer">OpenStreetMap view <ArrowRight size={17} /></a>}{!MAP_TOKEN_AVAILABLE && MAP_PROVIDER === 'openstreetmap' && <p className="notice">OpenStreetMap view available without token.</p>}</div><form className="form-card booking-form" onSubmit={submitBooking}><h3>Request a session</h3><label>Start time<input type="datetime-local" required value={startsAt} onChange={(event) => setStartsAt(event.target.value)} /></label><label>End time<input type="datetime-local" required value={endsAt} onChange={(event) => setEndsAt(event.target.value)} /></label><label>Estimated energy (kWh, when required)<input type="number" min="0.1" step="0.1" value={estimatedKwh} onChange={(event) => setEstimatedKwh(event.target.value)} /></label>{bookingMessage && <p className={bookingMessage.includes('saved') ? 'success' : 'error'}>{bookingMessage}</p>}<p className="notice">Payment is not collected in this phase. Cancellation follows server-side policy.</p><button className="button primary" disabled={submitting} type="submit">{submitting ? 'Submitting…' : 'Request booking'} <ArrowRight size={17} /></button></form><ChargerReviews id={id!} /></> : <p>Loading charger…</p>}</main>;
}

function Placeholder({ title }: { title: string }) { return <main className="placeholder section-wrap"><p className="section-kicker">ChargeShare</p><h1>{title}</h1><p>This workflow is coming soon. The API foundation, authentication, charger listings, and bookings are ready.</p><Link className="button primary" to="/">Back home <ArrowRight size={17} /></Link></main>; }

function SiteFooter() {
  return (
    <footer className="site-footer">
      <span className="footer-blob blob-a" aria-hidden="true" />
      <span className="footer-blob blob-b" aria-hidden="true" />
      <div className="section-wrap footer-top">
        <div className="footer-brand">
          <span className="brand"><span className="brand-mark"><BatteryCharging size={19} /></span> charge<span>share</span></span>
          <p className="footer-blurb">Live community EV charging — find a charger near you, book it in seconds, and navigate turn-by-turn straight to the pin.</p>
          <span className="footer-pill"><Check size={13} /> Verified listings · Transparent pricing</span>
        </div>
        <nav className="footer-col" aria-label="Explore">
          <h4>Explore</h4>
          <NavLink to="/find">Find chargers</NavLink>
          <NavLink to="/list">List your charger</NavLink>
          <NavLink to="/dashboard">Dashboard</NavLink>
        </nav>
        <div className="footer-col">
          <h4>Account</h4>
          <NavLink to="/vehicles">Vehicle profiles</NavLink>
          <NavLink to="/favourites">Favourites</NavLink>
          <NavLink to="/bookings">Bookings &amp; check-in</NavLink>
          <NavLink to="/calculator">Charging calculator</NavLink>
          <NavLink to="/recommendations">Recommended</NavLink>
          <NavLink to="/analytics">Host analytics</NavLink>
          <NavLink to="/admin">Admin</NavLink>
        </div>
        <div className="footer-col">
          <h4>Get started</h4>
          <NavLink to="/how-it-works">How it works</NavLink>
          <NavLink to="/register">Create an account</NavLink>
          <NavLink to="/login">Sign in</NavLink>
        </div>
        <div className="footer-col">
          <h4>Contact & support</h4>
          <a className="footer-mail" href="mailto:nikhilkrsingh2004@gmail.com"><Mail size={15} /> nikhilkrsingh2004@gmail.com</a>
          <span className="footer-loc">Faridabad · Haryana · India</span>
        </div>
      </div>
      <div className="footer-divider" aria-hidden="true" />
      <div className="section-wrap footer-bottom">
        <span>© {new Date().getFullYear()} ChargeShare · All rights reserved.</span>
        <span className="footer-made">Designed & built by <strong>Nikhil Kumar Singh</strong></span>
      </div>
    </footer>
  );
}

function HeaderCta() {
  const navigate = useNavigate();
  const location = useLocation();
  const [user, setUser] = useState<{ email: string; role: string } | null>(null);
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const token = localStorage.getItem('charge-share-token');
    if (!token) { setUser(null); return; }
    api<{ user: { email: string; role: string } }>('/auth/me')
      .then((d) => setUser(d.user))
      .catch(() => setUser(null));
  }, [location.pathname]);

  useEffect(() => {
    if (!localStorage.getItem('charge-share-token')) { setUnread(0); return; }
    api<{ notifications: { readAt: string | null }[] }>('/notifications')
      .then((d) => setUnread(d.notifications.filter((n) => !n.readAt).length))
      .catch(() => undefined);
  }, [location.pathname]);

  useEffect(() => {
    const onClick = (event: MouseEvent) => { if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const signOut = () => { localStorage.removeItem('charge-share-token'); setUser(null); setOpen(false); navigate('/'); };

  if (!user) return <Link className="login" to="/login">Sign in <ArrowRight size={16} /></Link>;

  const isAdmin = user.role === 'admin';
  const isHost = user.role === 'host' || isAdmin;
  return (
    <div className="account-menu" ref={ref}>
      <button className="account-trigger" onClick={() => setOpen((value) => !value)} aria-label="Account menu">
        <span className="account-avatar">{(user.email[0] ?? 'U').toUpperCase()}</span>
        {unread > 0 && <span className="account-badge">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <div className="account-dropdown">
          <div className="account-head"><strong>{user.email}</strong><span className="muted">Role: {user.role}</span></div>
          <Link to="/dashboard" onClick={() => setOpen(false)}>Dashboard</Link>
          <Link to="/bookings" onClick={() => setOpen(false)}>My bookings</Link>
          <Link to="/favourites" onClick={() => setOpen(false)}>Favourites</Link>
          <Link to="/vehicles" onClick={() => setOpen(false)}>Vehicles</Link>
          <Link to="/recommendations" onClick={() => setOpen(false)}>Recommended</Link>
          <Link to="/notifications" onClick={() => setOpen(false)}>Notifications</Link>
          <Link to="/support" onClick={() => setOpen(false)}>Raise a ticket</Link>
          {isHost && <Link to="/analytics" onClick={() => setOpen(false)}>Host earnings</Link>}
          {isHost && <Link to="/list" onClick={() => setOpen(false)}>List a charger</Link>}
          {isAdmin && <Link to="/admin" onClick={() => setOpen(false)}>Admin · all chargers &amp; bookings</Link>}
          <button className="account-signout" onClick={signOut}>Sign out</button>
        </div>
      )}
    </div>
  );
}

function App() {
  const [scrolled, setScrolled] = useState(false);
  const location = useLocation();
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  useEffect(() => {
    document.body.classList.toggle('landing-dark', location.pathname === '/');
    return () => document.body.classList.remove('landing-dark');
  }, [location.pathname]);
  return <>
    <header className={`site-header${scrolled ? ' scrolled' : ''}`}>
      <Link className="brand" to="/"><span className="brand-mark"><BatteryCharging size={19} /></span> charge<span>share</span></Link>
      <nav>
        <NavLink to="/explore">Find chargers</NavLink>
        <NavLink to="/list">List your charger</NavLink>
        <NavLink to="/dashboard">Dashboard</NavLink>
        <NavLink to="/bookings">Bookings</NavLink>
      </nav>
      <HeaderCta />
    </header>
    <AnimatedRoutes />
    <SiteFooter />
  </>;
}

function AnimatedRoutes() {
  const location = useLocation();
  return (
    <div className="route-fade" key={location.pathname}>
      <Suspense fallback={<div className="placeholder section-wrap"><p>Loading…</p></div>}>
      <Routes location={location}>
        <Route path="/" element={<LandingScroll />} />
        <Route path="/explore" element={<FindChargers />} />
        <Route path="/find" element={<FindChargers />} />
        <Route path="/chargers/:id" element={<ChargerDetailsPage />} />
        <Route path="/list" element={<ListCharger />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/login" element={<AuthPage mode="login" />} />
        <Route path="/register" element={<AuthPage mode="register" />} />
        <Route path="/auth/google" element={<AuthPage mode="login" />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/how-it-works" element={<HowItWorks />} />
        <Route path="/vehicles" element={<Vehicles />} />
        <Route path="/favourites" element={<Favourites />} />
        <Route path="/calculator" element={<Calculator />} />
        <Route path="/bookings" element={<Bookings />} />
        <Route path="/analytics" element={<HostAnalytics />} />
        <Route path="/recommendations" element={<Recommendations />} />
        <Route path="/admin" element={<Admin />} />
        <Route path="/support" element={<Support />} />
        <Route path="/notifications" element={<Notifications />} />
        <Route path="*" element={<Placeholder title="Page not found" />} />
      </Routes>
      </Suspense>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><BrowserRouter><App /></BrowserRouter></StrictMode>);
