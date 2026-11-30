import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BatteryCharging } from 'lucide-react';
import { api } from '../api';
import { resolveCharger, formatPrice, type Charger, type ChargerResolved } from '../lib/stations';
import { useCinematicScroll } from './useCinematicScroll';

export default function LandingScroll() {
  const rootRef = useRef<HTMLElement | null>(null);
  useCinematicScroll(rootRef);

  const [chargers, setChargers] = useState<ChargerResolved[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    api<{ chargers: Charger[] }>('/chargers?pageSize=6')
      .then((data) => {
        if (!cancelled) setChargers((data.chargers ?? []).map(resolveCharger));
      })
      .catch(() => undefined)
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const featured = chargers[0];

  return (
    <main className="cine-page" ref={rootRef}>
      {/* ============ HERO ============ */}
      <section className="cine-hero">
        <div className="cine-hero-bg" aria-hidden="true" />
        <div className="cine-hero-overlay" aria-hidden="true" />

        <div className="cine-hero-inner">
          <p className="cine-eyebrow" data-cinematic>ChargeShare</p>
          <h1 className="cine-title" data-cinematic>
            Power Your<br />Journey.
          </h1>
          <p className="cine-sub" data-cinematic>
            The smarter way to find, book and share EV charging.
          </p>
          <div className="cine-actions" data-cinematic>
            <Link className="cine-btn cine-btn-primary" to="/find">
              Find a charger <ArrowRight size={16} />
            </Link>
            <Link className="cine-btn cine-btn-ghost" to="/list">
              List your charger
            </Link>
          </div>
        </div>

        <div className="cine-scroll-hint" data-cinematic>
          <span className="cine-scroll-line" aria-hidden="true" />
          Scroll
        </div>
      </section>

      {/* ============ DISCOVERY ============ */}
      <section className="cine-section cine-discovery">
        <div className="cine-section-inner" data-cinematic>
          <p className="cine-eyebrow">01 — Discovery</p>
          <h2 className="cine-h2">Charging shouldn&apos;t<br />be a guessing game.</h2>
          <p className="cine-lead">
            Finding a reliable charger near you — with real prices, real power and real
            availability — shouldn&apos;t take ten tabs and a leap of faith.
          </p>
        </div>
      </section>

      {/* ============ FIND A CHARGER ============ */}
      <section className="cine-section cine-chargers">
        <div className="cine-section-inner" data-cinematic>
          <p className="cine-eyebrow">02 — Find</p>
          <h2 className="cine-h2">Real chargers. Real prices.</h2>
          <p className="cine-lead">
            Live listings from verified hosts near you — connector, power, price and
            availability, all in one place.
          </p>
        </div>

        <div className="cine-chargers-list">
          {loading
            ? Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="cine-charger-row cine-skeleton" />
              ))
            : chargers.slice(0, 5).map((c) => (
                <Link key={c.id} to={`/chargers/${c.id}`} className="cine-charger-row">
                  <div className="cine-charger-id">
                    <span className="cine-charger-icon"><BatteryCharging size={18} /></span>
                    <span className="cine-charger-power">{c.powerKw} kW</span>
                  </div>
                  <div className="cine-charger-main">
                    <h3>{c.title}</h3>
                    <p>{c.connectorType} · {c.chargingType}</p>
                  </div>
                  <div className="cine-charger-right">
                    <span className="cine-charger-price">
                      {c.pricePerKwh != null ? formatPrice(c.pricePerKwh) : 'Free'}
                      <small>/kWh</small>
                    </span>
                    <span className={`cine-charger-status ${c.status === 'active' ? 'on' : ''}`}>
                      {c.status === 'active' ? 'Available' : c.status ?? 'Listed'}
                    </span>
                  </div>
                </Link>
              ))}
        </div>

        <div className="cine-chargers-cta" data-cinematic>
          <Link className="cine-btn cine-btn-primary" to="/find">
            Explore the map <ArrowRight size={16} />
          </Link>
        </div>
      </section>

      {/* ============ BOOKING ============ */}
      <section className="cine-section cine-booking">
        <div className="cine-booking-grid">
          <div className="cine-booking-copy" data-cinematic>
            <p className="cine-eyebrow">03 — Book</p>
            <h2 className="cine-h2">Reserve in seconds.</h2>
            <p className="cine-lead">
              Pick a time, get a secure check-in PIN, and arrive to a charger that&apos;s
              ready for you. Transparent totals, server-calculated — no surprises.
            </p>
            <ul className="cine-booking-points">
              <li>Choose your start time and duration</li>
              <li>Secure PIN check-in on arrival</li>
              <li>Clear, server-calculated pricing</li>
            </ul>
            {featured ? (
              <Link className="cine-btn cine-btn-primary" to={`/chargers/${featured.id}`}>
                Book {featured.title} <ArrowRight size={16} />
              </Link>
            ) : (
              <Link className="cine-btn cine-btn-primary" to="/find">
                Find &amp; book a charger <ArrowRight size={16} />
              </Link>
            )}
          </div>

          <div className="cine-booking-card" data-cinematic>
            <div className="cine-booking-card-head">
              <h3>{featured ? featured.title : 'Your next charge'}</h3>
              <p>{featured ? `${featured.connectorType} · ${featured.powerKw} kW` : 'Verified host · Real-time availability'}</p>
            </div>
            <div className="cine-booking-row"><span>Start</span><strong>Today, 6:00 PM</strong></div>
            <div className="cine-booking-row"><span>Duration</span><strong>60 min</strong></div>
            <div className="cine-booking-row"><span>Estimated energy</span><strong>30 kWh</strong></div>
            <div className="cine-booking-row cine-booking-total">
              <span>Total</span>
              <strong>{featured && featured.pricePerKwh != null ? formatPrice(featured.pricePerKwh * 30) : '₹0.00'}</strong>
            </div>
            <p className="cine-booking-pin">Check-in PIN issued on confirmation</p>
          </div>
        </div>
      </section>

      {/* ============ HOST ============ */}
      <section className="cine-section cine-host">
        <div className="cine-host-grid">
          <div className="cine-host-copy" data-cinematic>
            <p className="cine-eyebrow">04 — Host</p>
            <h2 className="cine-h2">Share power. Earn locally.</h2>
            <p className="cine-lead">
              Turn an unused charger into a useful local service. Set your price, your hours,
              and approve requests on your terms — with privacy-conscious location sharing built in.
            </p>
            <Link className="cine-btn cine-btn-ghost" to="/list">
              List your charger <ArrowRight size={16} />
            </Link>
          </div>
          <div className="cine-host-stats" data-cinematic>
            <div><strong>Verified</strong><span>Admin-approved listings</span></div>
            <div><strong>Earner</strong><span>Track live host earnings</span></div>
            <div><strong>Control</strong><span>You approve every request</span></div>
          </div>
        </div>
      </section>

      {/* ============ FINAL CTA ============ */}
      <section className="cine-section cine-final">
        <div className="cine-final-bg" aria-hidden="true" />
        <div className="cine-final-overlay" aria-hidden="true" />
        <div className="cine-section-inner cine-final-inner" data-cinematic>
          <p className="cine-eyebrow">05 — The future</p>
          <h2 className="cine-h2 cine-final-title">The Future of Charging Is Shared.</h2>
          <div className="cine-actions cine-final-actions">
            <Link className="cine-btn cine-btn-primary" to="/find">
              Explore charging stations <ArrowRight size={16} />
            </Link>
            <Link className="cine-btn cine-btn-ghost" to="/register">
              Create an account
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}