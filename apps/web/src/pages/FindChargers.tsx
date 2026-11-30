import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, LocateFixed, Navigation, RotateCw, Search, Zap } from 'lucide-react';
import MapView from '../components/Map';
import {
  DEFAULT_CENTER,
  chargingEstimate,
  connectorsOf,
  fetchRoute,
  formatDistance,
  formatHoursMinutes,
  formatPrice,
  geocode,
  haversineKm,
  number,
  resolveCharger,
  fetchLiveStations,
  navigationState,
  type NavigationState,
  type Charger,
  type ChargerResolved,
  type LatLng,
  type RouteResult,
} from '../lib/stations';
import { api } from '../api';

const CONNECTOR_FILTERS = ['Type 2', 'CCS', 'CHAdeMO', 'CCS2', 'Tesla'];
const ocmKeyConfigured = Boolean(String(import.meta.env.VITE_OCM_API_KEY ?? '').trim());

export default function FindChargers() {
  const [chargers, setChargers] = useState<ChargerResolved[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [osmLoading, setOsmLoading] = useState(false);
  const [osmError, setOsmError] = useState('');

  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');

  const [connector, setConnector] = useState('');
  const [origin, setOrigin] = useState<{ position: LatLng; label: string } | null>(null);
  const [mapCenter, setMapCenter] = useState<LatLng | null>(null);
  const [flyTarget, setFlyTarget] = useState<{ position: LatLng; zoom?: number } | null>(null);
  const [fitAll, setFitAll] = useState(true);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [route, setRoute] = useState<RouteResult | null>(null);
  const [routing, setRouting] = useState(false);
  const [routeError, setRouteError] = useState('');
  const [navActive, setNavActive] = useState(false);
  const [navStepIndex, setNavStepIndex] = useState(0);

  // Live GPS guidance state.
  const routeRef = useRef<RouteResult | null>(null);
  routeRef.current = route;
  const [live, setLive] = useState<NavigationState | null>(null);
  const [rerouting, setRerouting] = useState(false);
  const [arrived, setArrived] = useState(false);
  const [userPos, setUserPos] = useState<LatLng | null>(null);
  const watchIdRef = useRef<number | null>(null);
  const reroutingRef = useRef(false);
  const offRouteStreakRef = useRef(0);
  const navDestinationRef = useRef<LatLng | null>(null);

  const selected = useMemo(() => chargers.find((item) => item.id === selectedId) ?? null, [chargers, selectedId]);

  // Load every public listing, plus the signed-in host's own listings so a
  // freshly published charger is visible on the map before verification.
  const loadStations = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const requests: Array<Promise<{ chargers: Charger[] }>> = [api('/chargers?pageSize=50')];
      const token = typeof localStorage !== 'undefined' && localStorage.getItem('charge-share-token');
      if (token) requests.push(api('/me/chargers'));
      const results = await Promise.allSettled(requests);
      const merged = new Map<string, Charger>();
      for (const result of results) {
        if (result.status !== 'fulfilled') continue;
        for (const charger of result.value.chargers) merged.set(charger.id, charger);
      }
      const resolved = [...merged.values()].map(resolveCharger);
      setChargers(resolved);
      const failed = results.find((result) => result.status === 'rejected');
      if (failed && results.every((result) => result.status === 'rejected')) {
        throw new Error((failed.reason as Error)?.message ?? 'Unable to load chargers.');
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to load chargers.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadStations(); }, [loadStations]);

  // Live public stations (Open Charge Map + OpenStreetMap): reloaded whenever an
  // area is chosen via search or "Use my location", or the user taps Refresh.
  const loadLiveStations = useCallback(async (center: LatLng) => {
    setOsmLoading(true);
    setOsmError('');
    try {
      const stations = await fetchLiveStations(center, 25000);
      // Drop the previous live set, keep host listings untouched.
      setChargers((current) => [...current.filter((item) => item.source !== 'osm'), ...stations]);
    } catch (reason) {
      setOsmError(reason instanceof Error ? reason.message : 'Live station lookup failed.');
    } finally {
      setOsmLoading(false);
    }
  }, []);

  const liveCenter = origin?.position;
  useEffect(() => {
    if (!liveCenter) return;
    void loadLiveStations(liveCenter);
  }, [liveCenter, loadLiveStations]);

  // Nearby list: sorted by how far each charger is from the map centre.
  const referencePoint = origin?.position ?? mapCenter ?? DEFAULT_CENTER;
  const sorted = useMemo(() => {
    const list = chargers
      .filter((item) => !connector || connectorsOf(item.connectorType).some((type) => type.toLowerCase().includes(connector.toLowerCase())))
      .filter((item) => Number.isFinite(item.lat) && Number.isFinite(item.lng))
      .map((item) => ({ ...item, distanceKm: haversineKm(referencePoint, { lat: item.lat, lng: item.lng }) }));
    list.sort((a, b) => a.distanceKm - b.distanceKm);
    return list;
  }, [chargers, connector, referencePoint]);

  const selectStation = useCallback((id: string) => {
    setSelectedId(id);
    const station = chargers.find((item) => item.id === id);
    if (station) setFlyTarget({ position: { lat: station.lat, lng: station.lng }, zoom: 16 });
  }, [chargers]);

  const useMyLocation = () => {
    setSearchError('');
    if (!navigator.geolocation) { setSearchError('Geolocation is unavailable in this browser. Search for an area instead.'); return; }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const positionState = { position: { lat: position.coords.latitude, lng: position.coords.longitude }, label: 'your location' };
        setOrigin(positionState);
        setFlyTarget({ position: positionState.position, zoom: 14 });
        setFitAll(false);
      },
      () => setSearchError('Location permission was denied. You can still search an area or browse the list.'),
    );
  };

  const submitSearch = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    setSearchError('');
    try {
      const results = await geocode(query.trim());
      if (!results.length) { setSearchError('No place matched that search. Try a city, street or postcode.'); return; }
      const best = results[0];
      setOrigin({ position: { lat: best.lat, lng: best.lng }, label: best.label });
      setFlyTarget({ position: { lat: best.lat, lng: best.lng }, zoom: 13 });
      setFitAll(false);
      setSelectedId(null);
      setRoute(null);
      setNavActive(false);
    } catch (reason) {
      setSearchError(reason instanceof Error ? reason.message : 'Search failed.');
    } finally {
      setSearching(false);
    }
  };

  const planRoute = async (station: ChargerResolved) => {
    if (!station) return;
    setRouting(true);
    setRouteError('');
    setRoute(null);
    setNavActive(false);

    // Directions need a real starting point. Search / "Use my location" set one;
    // otherwise ask the browser now, and if that fails explain instead of misrouting.
    let start = origin?.position ?? null;
    if (!start && navigator.geolocation) {
      try {
        start = await new Promise<LatLng>((resolve, reject) =>
          navigator.geolocation.getCurrentPosition(
            (position) => resolve({ lat: position.coords.latitude, lng: position.coords.longitude }),
            reject,
            { timeout: 8000 },
          ));
        setOrigin({ position: start, label: 'your location' });
      } catch { start = null; }
    }
    if (!start) {
      setRouting(false);
      setRouteError('Directions need a start point. Search an area or tap “Use my location”, then hit Directions again.');
      return;
    }

    try {
      const result = await fetchRoute(start, { lat: station.lat, lng: station.lng });
      setRoute(result);
      setNavStepIndex(0);
      // Show the whole road path to the charger.
      setFlyTarget({ position: { lat: result.coordinates[Math.floor(result.coordinates.length / 2)][0], lng: result.coordinates[Math.floor(result.coordinates.length / 2)][1] } });
      setFitAll(false);
    } catch (reason) {
      setRouteError(reason instanceof Error ? reason.message : 'Directions failed.');
    } finally {
      setRouting(false);
    }
  };

  const stopLiveTracking = useCallback(() => {
    if (watchIdRef.current != null && navigator.geolocation) navigator.geolocation.clearWatch(watchIdRef.current);
    watchIdRef.current = null;
  }, []);

  const startNavigation = () => {
    if (!route) return;
    setNavActive(true);
    setNavStepIndex(0);
    setArrived(false);
    offRouteStreakRef.current = 0;
    navDestinationRef.current = selected ? { lat: selected.lat, lng: selected.lng } : null;
    const first = route.steps[0];
    if (first && route.coordinates.length > 1) setFlyTarget({ position: { lat: route.coordinates[0][0], lng: route.coordinates[0][1] }, zoom: 17 });

    if (!navigator.geolocation) return; // no GPS: the manual Next/Back controls stay usable
    stopLiveTracking();
    watchIdRef.current = navigator.geolocation.watchPosition(
      (position) => {
        const pos = { lat: position.coords.latitude, lng: position.coords.longitude };
        setUserPos(pos);
        const liveRoute = routeRef.current;
        if (!liveRoute) return;

        const state = navigationState(liveRoute, pos);
        setLive(state);
        setNavStepIndex(state.stepIndex); // auto-advance the turn instructions
        setFlyTarget({ position: pos, zoom: 17 }); // keep the camera on the driver

        // Reached the charger? End guidance automatically.
        if (state.remainingKm < 0.06) {
          stopLiveTracking();
          setNavActive(false);
          setArrived(true);
          setLive(null);
          return;
        }

        // Drifted off the road line → reroute from the live position.
        if (state.offRouteM > 60) offRouteStreakRef.current += 1;
        else offRouteStreakRef.current = 0;
        const destination = navDestinationRef.current;
        if (offRouteStreakRef.current >= 3 && !reroutingRef.current && destination) {
          reroutingRef.current = true;
          setRerouting(true);
          void (async () => {
            try {
              const fresh = await fetchRoute(pos, destination);
              routeRef.current = fresh;
              setRoute(fresh);
              setNavStepIndex(0);
              offRouteStreakRef.current = 0;
            } catch { /* keep guiding on the old route; next fixes retry */ }
            finally {
              reroutingRef.current = false;
              setRerouting(false);
            }
          })();
        }
      },
      () => { /* a skipped GPS fix is fine — the next one arrives in a second */ },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 },
    );
  };

  const stopAllDirections = () => {
    stopLiveTracking();
    setRoute(null);
    setNavActive(false);
    setRouteError('');
    setLive(null);
    setArrived(false);
    setUserPos(null);
    reroutingRef.current = false;
    setRerouting(false);
    offRouteStreakRef.current = 0;
  };

  // Kill the GPS watch if the page unmounts.
  useEffect(() => () => stopLiveTracking(), [stopLiveTracking]);

  const estimateFor = (station: ChargerResolved) => chargingEstimate(station.powerKw);

  return (
    <main className="find-page">
      <header className="section-wrap find-header">
        <div>
          <p className="section-kicker">Live map</p>
          <h1>Find chargers</h1>
          <p className="find-sub">
            {loading || osmLoading
              ? 'Loading stations…'
              : `${sorted.length} station${sorted.length === 1 ? '' : 's'} near ${origin ? origin.label.split(',')[0] : 'the map centre'}`}
            <span className="find-meta"> · Hosting listings + live OpenStreetMap stations. Search an area or use your location, tap a station for details, directions and start.</span>
          </p>
        </div>
        <button className="button secondary" onClick={useMyLocation}><LocateFixed size={17} /> Use my location</button>
      </header>

      <form className="section-wrap find-search" onSubmit={submitSearch}>
        <div className="find-search-box">
          <Search size={18} />
          <input
            placeholder="Search a city, street or postcode…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <button className="button primary" type="submit" disabled={searching || !query.trim()}>
            {searching ? 'Searching…' : 'Search'}
          </button>
        </div>
        <div className="find-filters">
          <span>Filters:</span>
          {CONNECTOR_FILTERS.map((type) => (
            <button
              key={type}
              type="button"
              className={`filter-chip${connector === type ? ' active' : ''}`}
              onClick={() => setConnector(connector === type ? '' : type)}
            >
              {type}
            </button>
          ))}
        </div>
        {(searchError || error || osmError) && <p className="error">{searchError || error || osmError}</p>}
      </form>

      <section className="section-wrap find-layout">
        <div className="find-map">
          <MapView
            stations={sorted}
            selectedId={selectedId}
            onSelectStation={selectStation}
            center={flyTarget?.position ?? null}
            centerZoom={flyTarget?.zoom}
            fitAll={fitAll && !origin}
            route={route}
            userLocation={userPos ?? (origin?.label === 'your location' ? origin.position : null)}
          />
          {selected && (
            <div className="map-selection-card">
              {arrived && (
                <p className="nav-arrived banner">🎉 You've arrived — {selected.title}. Time to plug in!</p>
              )}
              <div className="map-selection-head">
                <span className="station-bolt"><Zap size={15} /></span>
                <strong>{selected.title}</strong>
              </div>
              <p className="map-selection-sub">{selected.description}</p>
              <p className="map-selection-meta">
                {selected.connectorType} · {selected.powerKw} kW · {formatDistance(haversineKm(referencePoint, { lat: selected.lat, lng: selected.lng }))}
              </p>
              <div className="map-selection-actions">
                <button className="button primary" onClick={() => planRoute(selected)}>
                  <Navigation size={16} /> {routing ? 'Finding route…' : 'Directions'}
                </button>
                <Link className="button secondary" to={`/chargers/${selected.id}`}>Book this charger</Link>
                {route && navActive && <button className="button secondary" onClick={stopAllDirections}>Clear</button>}
              </div>
            </div>
          )}
        </div>

        <aside className="find-panel">
          <div className="find-panel-head">
            <div>
              <h2>Nearby EV stations</h2>
              <p className="find-panel-sub">Tap a card to centre it on the map and show turn-by-turn directions.</p>
            </div>
            <button
              className={`button secondary find-refresh${osmLoading ? ' busy' : ''}`}
              onClick={() => void loadLiveStations(referencePoint)}
              disabled={osmLoading}
              title={`Reload live stations for ${origin ? origin.label.split(',')[0] : 'this area'}`}
            >
              <RotateCw size={15} className={osmLoading ? 'spin' : undefined} /> {osmLoading ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>

          {selected && routeError && <p className="error">{routeError}</p>}

          {selected && route && (
            <div className="directions-card">
              <header>
                <h3>Directions</h3>
                <button className="button link" onClick={stopAllDirections}>✕ Close</button>
              </header>
              <p className="directions-summary">
                {route.steps[0]?.instruction} → <strong>{selected.title}</strong>
              </p>
              <p className="directions-stats">
                {formatDistance(route.distanceKm)} · about {formatHoursMinutes(route.minutes)} · arrive with power to{' '}
                {Math.round(Math.max(5, 80 - (route.distanceKm / 100) * 0.0))}%*
              </p>
              {navActive ? (
                <div className="nav-box">
                  <div className="nav-live-row">
                    <span className="nav-live-chip"><span className="nav-live-dot" /> Live GPS</span>
                    {live && <span className="nav-remain">{formatDistance(live.remainingKm)} left</span>}
                  </div>
                  {rerouting ? (
                    <p className="nav-reroute">Rerouting from your current position…</p>
                  ) : live && live.offRouteM > 60 ? (
                    <p className="nav-reroute">You're off the fastest route — recalculating…</p>
                  ) : null}
                  <span className="nav-step-count">Step {navStepIndex + 1} of {route.steps.length}</span>
                  <strong className="nav-instruction">{route.steps[navStepIndex]?.instruction}</strong>
                  <span className="nav-distance">
                    {live && live.distanceToManeuverM > 5
                      ? `in ${Math.round(live.distanceToManeuverM / 10) * 10} m`
                      : `${formatDistance(route.steps[navStepIndex]?.distanceKm ?? 0)} · ${formatHoursMinutes(route.steps[navStepIndex]?.minutes ?? 0)}`}
                    {live ? ` · ${formatDistance(live.remainingKm)} left` : ''}
                  </span>
                  <div className="nav-controls">
                    <button className="button secondary" disabled={navStepIndex === 0} onClick={() => setNavStepIndex((index) => Math.max(0, index - 1))}>Back</button>
                    {navStepIndex < route.steps.length - 1 ? (
                      <button className="button primary" onClick={() => setNavStepIndex((index) => Math.min(route.steps.length - 1, index + 1))}>Next step <ArrowRight size={16} /></button>
                    ) : (
                      <button className="button primary" onClick={() => { setNavActive(false); selectStation(selected.id); }}>Arrived</button>
                    )}
                    <button className="button link" onClick={() => setNavActive(false)}>Exit</button>
                  </div>
                </div>
              ) : (
                <button className="button primary nav-start" onClick={startNavigation}>
                  <Navigation size={16} /> Start
                </button>
              )}
              {!navActive && (
                <ol className="steps-list">
                  {route.steps.map((step, index) => (
                    <li key={index}>
                      <strong>{step.instruction}</strong>
                      <span>{formatDistance(step.distanceKm)} · {formatHoursMinutes(step.minutes)}</span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}

          <div className="station-list">
            {sorted.map((station) => {
              const estimate = estimateFor(station);
              const isActive = station.id === selectedId;
              return (
                <article key={station.id} className={`station-card${isActive ? ' active' : ''}`}>
                  <button className="station-card-head" onClick={() => selectStation(station.id)}>
                    <span className="station-bolt"><Zap size={16} /></span>
                    <div>
                      <h3>{station.title}</h3>
                      <span className="station-address">{station.description}</span>
                    </div>
                  </button>
                  <div className="station-badges">
                    {station.source === 'osm' && <span className="badge osm">Live OSM</span>}
                    {connectorsOf(station.connectorType).map((type, index) => (
                      <span key={`${type}-${index}`} className="badge">
                        {type} <b>{station.powerKw} kW</b>
                      </span>
                    ))}
                  </div>
                  <div className="station-tags">
                    <span className="badge price">{formatPrice(station.pricePerKwh)}</span>
                    {station.status !== 'active' && <span className="badge pending">{station.status.replace('_', ' ')}</span>}
                    <span>{formatDistance(station.distanceKm)} away · 0→80% in {formatHoursMinutes(estimate.minutesTo80)} at {station.powerKw} kW</span>
                  </div>
                  <div className="station-actions">
                    <button onClick={() => selectStation(station.id)}>Show on map</button>
                    <button onClick={() => planRoute(station)}>Directions <ArrowRight size={14} /></button>
                    <Link className="station-book" to={`/chargers/${station.id}`}>Book <ArrowRight size={14} /></Link>
                  </div>
                </article>
              );
            })}
            {!loading && !sorted.length && (
              <div className="station-empty">
                <p>No charging stations match this area or filter yet.</p>
                {!ocmKeyConfigured && (
                  <p className="station-empty-hint">
                    For the richest public-station coverage in India, add a free Open Charge Map key as
                    <code> VITE_OCM_API_KEY=… </code> in the root <code>.env</code> and restart the dev server — OpenStreetMap data keeps working without it.
                  </p>
                )}
              </div>
            )}
            {loading && <p className="notice">Loading stations…</p>}
          </div>
        </aside>
      </section>
    </main>
  );
}
