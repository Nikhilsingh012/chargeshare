import { Link } from 'react-router-dom';
import Reveal from '../components/Reveal';
import {
  ArrowRight, BatteryCharging, Clock, CreditCard,
  MapPin, MessageSquareText, Navigation, Search, ShieldCheck, Sparkle, Star, Wallet,
} from 'lucide-react';

const DRIVER_STEPS = [
  { icon: Search, title: 'Find a charger', body: 'Open Find chargers and pick a destination or neighbourhood. The map merges community listings with live public data, so you always see what is actually around.' },
  { icon: Clock, title: 'Request a session', body: 'Choose your start and end time and an estimated kWh. The server checks the host schedule, lead times and overlapping bookings before your request goes out.' },
  { icon: MessageSquareText, title: 'Get approved', body: 'The host approves or declines from their account. You can follow the whole journey — requested, confirmed, active, completed — on the dashboard.' },
  { icon: Navigation, title: 'Navigate to the pin', body: 'Turn-by-turn directions with live GPS tracking and automatic rerouting if you drift off course. It announces arrival when you are close to the charger.' },
];

const HOST_STEPS = [
  { icon: MapPin, title: 'Drop a precise pin', body: 'Search a building-level address, then nudge the pin onto your exact parking spot. Drivers navigate to coordinates, so precision is everything.' },
  { icon: BatteryCharging, title: 'Describe the hardware', body: 'Charger category, connectors, power in kW — plus your price model: per kWh, per hour, a fixed session fee, or free for the neighbours.' },
  { icon: Clock, title: 'Set your availability', body: 'Weekly schedule with per-day on/off and time windows, or flip on 24 hours once. Requests outside your availability are rejected automatically.' },
  { icon: Star, title: 'Approve and earn', body: 'Incoming bookings arrive on the dashboard with approve / reject controls. Your first published listing makes you a host automatically — no application, no wait.' },
];

const FAQS = [
  {
    q: 'What does the concierge know?',
    a: 'It retrieves answers from the ChargeShare knowledge base — payments, hosting, bookings, navigation, password resets — and can file a real support ticket for you when something has gone wrong.',
    link: 'Ask the concierge',
    href: '/dashboard',
  },
  {
    q: 'Are payments live?',
    a: 'Billing is intentionally disabled in this build. Prices are stored exactly (in paise) and the payment provider activates once server-side verification is live, so nothing is guessed in the browser.',
    link: 'Payment details',
    href: '/dashboard',
  },
  {
    q: 'Why "pending verification"?',
    a: 'New listings are visible to you immediately but go fully public after verification. That keeps the marketplace trustworthy before strangers book your charger.',
    link: 'List a charger',
    href: '/list',
  },
  {
    q: 'What if a charger misbehaves?',
    a: 'Complaints have a home: the concierge on the dashboard detects problems like broken chargers or rude hosts and files a ticket attached to your account in the right category.',
    link: 'Report a problem',
    href: '/dashboard',
  },
];

export default function HowItWorks() {
  return (
    <main>
      <Reveal as="section" className="section-wrap how-hero">
        <div>
          <p className="section-kicker">How it works</p>
          <h1 className="how-title" style={{ marginTop: 14 }}>Charging shared properly.</h1>
          <p className="how-lede">
            ChargeShare connects drivers who need a plug with people who have one.
            Everything — booking, navigation, disputes — runs through the same account,
            so you can switch sides whenever you like.
          </p>
          <div className="hero-actions" style={{ marginTop: 26 }}>
            <Link className="button primary" to="/find">Find a charger <ArrowRight size={17} /></Link>
            <Link className="button secondary" to="/list">List your charger</Link>
          </div>
        </div>
      </Reveal>

      <section className="section-wrap">
        <Reveal className="how-paths reveal-stagger">
          <article className="account-card">
            <h3><Sparkle size={16} style={{ verticalAlign: -2, color: 'var(--bronze)' }} /> You are a driver</h3>
            <p className="notice" style={{ margin: 0 }}>Find plugs near your destination, book with confidence, navigate straight to the pin.</p>
          </article>
          <article className="account-card">
            <h3><Wallet size={16} style={{ verticalAlign: -2, color: 'var(--bronze)' }} /> You are a host</h3>
            <p className="notice" style={{ margin: 0 }}>Share a private charger on your terms and build a useful local income stream.</p>
          </article>
        </Reveal>
      </section>

      <section className="section-wrap how-flow">
        <p className="section-kicker">Driver journey</p>
        <h2 style={{ marginBottom: 18 }}>From search to charge in four steps</h2>
        <Reveal className="how-steps reveal-stagger">
          {DRIVER_STEPS.map((step, index) => (
            <article key={step.title} className="step-card">
              <span className="step-number">{String(index + 1).padStart(2, '0')}</span>
              <span className="station-bolt"><step.icon size={16} /></span>
              <h3>{step.title}</h3>
              <p>{step.body}</p>
            </article>
          ))}
        </Reveal>
      </section>

      <section className="section-wrap how-flow">
        <p className="section-kicker">Host journey</p>
        <h2 style={{ marginBottom: 18 }}>Listing takes one careful sitting</h2>
        <Reveal className="how-steps reveal-stagger">
          {HOST_STEPS.map((step, index) => (
            <article key={step.title} className="step-card">
              <span className="step-number">{String(index + 1).padStart(2, '0')}</span>
              <span className="station-bolt"><step.icon size={16} /></span>
              <h3>{step.title}</h3>
              <p>{step.body}</p>
            </article>
          ))}
        </Reveal>
      </section>

      <Reveal as="section" className="section-wrap how-grid reveal-stagger">
        <article className="account-card">
          <h3><CreditCard size={16} style={{ verticalAlign: -2, color: 'var(--bronze)' }} /> Payments & pricing</h3>
          <p>
            Chargers are priced per kWh, per hour, as a fixed session fee, or free — stored server-side
            in paise so the frontend never guesses. Billing activates once the payment provider is verified
            live; until then bookings confirm without charging and cancellations follow server-side policy.
          </p>
        </article>
        <article className="account-card">
          <h3><ShieldCheck size={16} style={{ verticalAlign: -2, color: 'var(--bronze)' }} /> Safety & privacy</h3>
          <p>
            Passwords and reset codes are bcrypt-hashed server-side and sessions ride signed JWTs.
            Exact charger coordinates are shared only with drivers you accept, and every booking keeps
            an audit trail: requests, approvals, cancellations with reasons.
          </p>
        </article>
      </Reveal>

      <section className="section-wrap how-flow" style={{ paddingBottom: 96 }}>
        <p className="section-kicker">Still curious?</p>
        <h2 style={{ marginBottom: 18 }}>Questions people actually ask</h2>
        <Reveal className="faq-grid reveal-stagger">
          {FAQS.map((faq) => (
            <article key={faq.q} className="faq-card">
              <h3>{faq.q}</h3>
              <p>{faq.a}</p>
              <Link className="auth-link" to={faq.href}>{faq.link} <ArrowRight size={13} /></Link>
            </article>
          ))}
        </Reveal>
        <p className="find-panel-sub" style={{ marginTop: 22 }}>
          Anything else? The <Link className="auth-link" to="/dashboard">concierge on your dashboard</Link> answers
          instantly and can file a support ticket — or write to{' '}
          <a className="auth-link" href="mailto:nikhilkrsingh2004@gmail.com">nikhilkrsingh2004@gmail.com</a>.
        </p>
      </section>
    </main>
  );
}
