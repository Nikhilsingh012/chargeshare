// Shared types + helpers for map pages (find chargers, host listing, directions).
/// <reference types="vite/client" />

export type LatLng = { lat: number; lng: number };

export type Charger = {
  id: string;
  hostId?: string;
  title: string;
  description?: string | null;
  latitude: number | string;
  longitude: number | string;
  connectorType: string;
  powerKw: number | string;
  pricePerKwhPaise?: number | null;
  status?: string;
  verificationStatus?: string;
  chargingType?: string;
  operatingHours?: Record<string, string> | null;
  exactAddress?: string | null;
};

export type ChargerResolved = {
  id: string;
  title: string;
  description: string;
  lat: number;
  lng: number;
  connectorType: string;
  powerKw: number;
  pricePerKwh: number | null; // dollars (or rupees) per kWh
  status: string;
  verificationStatus: string;
  chargingType: string;
  mine: boolean;
  /** Where the listing came from: a host on the platform, or live OpenStreetMap data. */
  source?: 'host' | 'osm';
};

export const DEFAULT_CENTER: LatLng = { lat: 37.7749, lng: -122.4194 }; // San Francisco preview area
export const BATTERY_KWH = 60; // typical pack used for the charging-time preview
export const CHARGING_LOSS = 0.9; // 10% charging loss included in estimates

export function number(value: number | string | undefined | null, fallback = 0): number {
  const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''));
  return Number.isFinite(parsed) ? parsed : fallback;
}

const PAISE_CURRENCY = '₹'; // backend stores minor units in paise

export function resolveCharger(charger: Charger): ChargerResolved {
  return {
    id: charger.id,
    title: charger.title,
    description: charger.description?.trim() || charger.exactAddress?.trim() || 'Community charging point',
    lat: number(charger.latitude),
    lng: number(charger.longitude),
    connectorType: charger.connectorType || 'Unknown connector',
    powerKw: number(charger.powerKw),
    pricePerKwh: charger.pricePerKwhPaise != null ? charger.pricePerKwhPaise / 100 : null,
    status: charger.status ?? 'active',
    verificationStatus: charger.verificationStatus ?? 'unverified',
    chargingType: charger.chargingType ?? 'AC',
    mine: false,
  };
}

export function haversineKm(a: LatLng, b: LatLng): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function connectorsOf(connectorType: string): string[] {
  return connectorType
    .split(/[,/+]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

export function formatDistance(km: number): string {
  if (!Number.isFinite(km)) return '—';
  if (km < 1) return `${Math.round(km * 1000)} m`;
  return `${km.toFixed(1)} km`;
}

export function formatPrice(price: number | null): string {
  return price != null ? `${PAISE_CURRENCY}${price.toFixed(2)}/kWh` : 'Free / unknown';
}

export function formatMinutes(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m} min`;
  return `${h} hr${m ? ` ${m} min` : ''}`;
}

// How long a BATTERY_KWH pack takes on a given kW rating (charging loss included).
export function chargingEstimate(kw: number, battery = BATTERY_KWH, loss = CHARGING_LOSS) {
  const effective = kw > 0 ? kw * loss : 0;
  const to80Kwh = battery * 0.6; // 20% -> 80%
  const to80Min = effective > 0 ? (to80Kwh / effective) * 60 : Infinity;
  const fullMin = effective > 0 ? (battery / effective) * 60 : Infinity;
  return { minutesTo80: to80Min, minutesFull: fullMin };
}

export function formatHoursMinutes(minutes: number, suffix = ''): string {
  if (!Number.isFinite(minutes)) return '—';
  const total = Math.round(minutes);
  const h = Math.floor(total / 60);
  const m = total % 60;
  const hours = h ? `${h} hr${h > 1 ? 's' : ''}` : '';
  const mins = m ? `${m} min` : '';
  return `${[hours, mins].filter(Boolean).join(' ')}${suffix}`;
}

// ---- Geocoding (Photon + OpenStreetMap Nominatim, with lazy-fuzzy retry) ----

export type GeoResult = { label: string; lat: number; lng: number };

/** The Indian Address Search Workarounds: "bptp parkfloor 1" -> "BPTP Park Floors 1" etc. */
function addressVariants(query: string): string[] {
  const raw = query.replace(/\s+/g, ' ').trim();
  if (!raw) return [];
  const variants = new Set<string>([raw]);

  // Separate glued digits: "sector77" -> "sector 77"
  const spacedDigits = raw.replace(/([a-zA-Z\d])(\d)/g, '$1 $2');
  variants.add(spacedDigits);

  // Split glued ground words: "parkfloor" -> "park floor" (space lands before 'floor')
  const splitGlued = spacedDigits.replace(/([a-z])(?=floors?\b)/gi, '$1 ').replace(/([a-z])(?=park\b)/gi, '$1 ');
  variants.add(splitGlued);

  // Peel off unit/flat tokens at the front ("Z-102", "304 B" …) one at a time.
  const tokens = raw.split(' ');
  for (let drop = 1; drop <= 2 && tokens.length > 3; drop++) variants.add(tokens.slice(drop).join(' '));

  return [...variants].filter(Boolean).slice(0, 6);
}

export async function geocode(query: string): Promise<GeoResult[]> { return geocodeCandidates(query); }

/** Multiple precise candidates for one query — the caller should let the user pick. */
export async function geocodeCandidates(query: string): Promise<GeoResult[]> {
  const variants = addressVariants(query);
  const merged: GeoResult[] = [];
  const seen = new Set<string>();
  for (const variant of variants) {
    const settled = await Promise.allSettled([
      nominatimSearch(variant),
      photonSearch(variant),
    ]);
    for (const result of settled) {
      if (result.status !== 'fulfilled') continue;
      for (const row of result.value) {
        const key = `${row.lat.toFixed(4)},${row.lng.toFixed(4)}`;
        if (!seen.has(key)) { seen.add(key); merged.push(row); }
      }
    }
    if (merged.length) break; // first variant (the raw text) keeps priority
  }
  return merged.slice(0, 8);
}

async function nominatimSearch(query: string): Promise<GeoResult[]> {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=6&q=${encodeURIComponent(query)}`;
  const response = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error('Location search failed. Try again shortly.');
  const rows = (await response.json()) as Array<{ display_name: string; lat: string; lon: string }>;
  return rows.map((row) => ({ label: row.display_name, lat: Number(row.lat), lng: Number(row.lon) }));
}

async function photonSearch(query: string): Promise<GeoResult[]> {
  const url = `https://photon.komoot.io/api/?limit=8&q=${encodeURIComponent(query)}`;
  const response = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error('Location search failed. Try again shortly.');
  const data = (await response.json()) as { features?: Array<{ geometry?: { coordinates?: [number, number] }, properties?: Record<string, string | undefined> }> };
  return (data.features ?? []).flatMap((feature) => {
    const [lng, lat] = feature.geometry?.coordinates ?? [];
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return [];
    const props = feature.properties ?? {};
    const parts = [
      props.name,
      [props.street, props.housenumber].filter(Boolean).join(' '),
      props.district ?? props.county,
      props.city ?? props.locality,
      props.state ?? props.region,
      props.country,
    ];
    return [{ label: parts.map((part) => part?.trim()).filter((part): part is string => Boolean(part)).filter((part, index, all) => all.indexOf(part) === index).join(', '), lat: lat as number, lng: lng as number }];
  });
}

/** Precise street/building label for a dropped pin (Nominatim reverse, zoom 18). */
export async function reverseGeocode(lat: number, lng: number): Promise<string | null> {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=18&lat=${lat.toFixed(6)}&lon=${lng.toFixed(6)}`;
    const response = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!response.ok) return null;
    const data = (await response.json()) as { display_name?: string; name?: string };
    const label = data.display_name?.trim();
    return label || null;
  } catch {
    return null; // offline geocoding should never block the host's pin
  }
}

// ---- Live public EV stations (Open Charge Map + OpenStreetMap Overpass) ----

/**
 * Two free directories feed the "live" station list:
 *  - Open Charge Map (global EV registry; needs a free key in .env: VITE_OCM_API_KEY)
 *  - OpenStreetMap Overpass (no key needed; thinner coverage in India, flaky demo servers)
 * Host listings from the platform are always merged on top of whatever these return.
 */
const OCM_KEY = String((import.meta as { env?: Record<string, string | undefined> }).env?.VITE_OCM_API_KEY ?? '').trim();

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

type OsmElement = {
  type: 'node' | 'way';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
};

function parseKwValue(value: string | undefined): number | null {
  const match = value?.match(/([\d.]+)\s*kW/i);
  if (!match) return null;
  const kw = Number.parseFloat(match[1]);
  return kw > 0 && kw <= 500 ? kw : null;
}

function connectorsFromTags(tags: Record<string, string>): string[] {
  const found = new Set<string>();
  for (const key of Object.keys(tags)) {
    const socket = key.match(/^socket:([^:]+)/)?.[1]?.toLowerCase();
    if (!socket) continue;
    if (/combo/.test(socket)) found.add('CCS2');
    else if (/type2/.test(socket)) found.add('Type 2');
    else if (/tesla/.test(socket)) found.add('Tesla');
    else if (/chademo/.test(socket)) found.add('CHAdeMO');
    else if (/type1/.test(socket)) found.add('Type 1');
    else if (/gb_dc/.test(socket)) found.add('GB/T DC');
    else if (/gb_ac/.test(socket)) found.add('GB/T AC');
  }
  // Half-empty socket maps are common; fall back on the DC/AC hints.
  if (!found.size) {
    if (/^(ccs|combo|css)/i.test(tags.connection_type ?? '')) found.add('CCS2');
    if (/type\s*2/i.test(tags.connection_type ?? '')) found.add('Type 2');
  }
  return [...found];
}

function powerFromTags(tags: Record<string, string>, connectors: string[]): number {
  const direct = parseKwValue(tags.maxpower) ?? parseKwValue(tags.power) ?? parseKwValue(tags['charging_station:output']);
  if (direct) return direct;
  for (const [key, value] of Object.entries(tags)) {
    if (/^socket:[^:]+:output$/i.test(key)) {
      const kw = parseKwValue(value);
      if (kw) return kw;
    }
  }
  // Sensible guesses: DC plugs are fast, plain AC pillars are ~22 kW home-side.
  if (connectors.some((c) => c === 'CCS2' || c === 'CHAdeMO' || c === 'Tesla' || c === 'GB/T DC')) return 50;
  if (connectors.length) return 22;
  return 11;
}

async function fetchOverpassStations(center: LatLng, radiusM: number): Promise<ChargerResolved[]> {
  const query =
    `[out:json][timeout:25];(` +
    `node["amenity"="charging_station"](around:${radiusM},${center.lat.toFixed(5)},${center.lng.toFixed(5)});` +
    `way["amenity"="charging_station"](around:${radiusM},${center.lat.toFixed(5)},${center.lng.toFixed(5)});` +
    `);out center tags;`;

  let elements: OsmElement[] | null = null;
  let lastError: unknown = null;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `data=${encodeURIComponent(query)}`,
        // The public Overpass demo servers are often slow/stalled; cap so results
        // arrive quickly and the user can just tap Refresh again.
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error(`Overpass responded ${response.status}`);
      elements = ((await response.json()) as { elements?: OsmElement[] }).elements ?? [];
      break;
    } catch (reason) {
      lastError = reason;
    }
  }
  if (!elements) {
    throw new Error(
      lastError instanceof Error && /Failed to fetch/i.test(lastError.message)
        ? 'Live station directory is unreachable right now. Host listings still shown.'
        : 'Live station directory is temporarily busy. Try again in a minute.',
    );
  }

  const stations = elements.flatMap((element) => {
    const lat = element.lat ?? element.center?.lat;
    const lng = element.lon ?? element.center?.lon;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return [];
    const tags = element.tags ?? {};
    const connectors = connectorsFromTags(tags);
    const powerKw = powerFromTags(tags, connectors);
    const where = [tags['addr:street'], tags['addr:suburb'] ?? tags['addr:city'], tags.operator !== tags.name ? tags.operator : '', tags.network !== tags.name ? tags.network : '']
      .map((part) => part?.trim())
      .filter((part): part is string => Boolean(part))
      .filter((part, index, all) => all.indexOf(part) === index)
      .slice(0, 2)
      .join(', ');
    return [{
      id: `osm:${element.type}/${element.id}`,
      title: tags.name || tags.brand || tags.operator || 'Public charging point',
      description: where || 'Live public station from OpenStreetMap',
      lat: lat as number,
      lng: lng as number,
      connectorType: connectors.length ? connectors.join(', ') : 'Unknown',
      powerKw,
      pricePerKwh: tags.fee === 'no' ? 0 : null,
      status: 'active',
      verificationStatus: 'openstreetmap',
      chargingType: powerKw >= 30 ? 'DC' : 'AC',
      mine: false,
      source: 'osm' as const,
    } satisfies ChargerResolved];
  });
  return stations;
}

type OcmPoi = {
  ID: number;
  AddressInfo?: { Title?: string; AddressLine1?: string; Town?: string; Latitude?: number; Longitude?: number };
  Connections?: Array<{ PowerKW?: number | null; ConnectionType?: { Title?: string } | null }>;
  StatusType?: { IsOperational?: boolean } | null;
};

async function fetchOpenChargeMapStations(center: LatLng, radiusKm: number): Promise<ChargerResolved[]> {
  if (!OCM_KEY) return [];
  const url =
    `https://api.openchargemap.io/v3/pois/?output=json&compact=true&verbose=false` +
    `&latitude=${center.lat.toFixed(5)}&longitude=${center.lng.toFixed(5)}` +
    `&distance=${Math.round(radiusKm)}&distanceunit=KM&maxresults=120&key=${encodeURIComponent(OCM_KEY)}`;
  const response = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!response.ok) {
    throw new Error(
      response.status === 403
        ? 'Open Charge Map rejected the API key (VITE_OCM_API_KEY). Restart the dev server after editing .env.'
        : `Open Charge Map responded ${response.status}`,
    );
  }
  const pois = (await response.json()) as OcmPoi[];
  return pois.flatMap((poi) => {
    const lat = poi.AddressInfo?.Latitude;
    const lng = poi.AddressInfo?.Longitude;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return [];
    if (poi.StatusType && poi.StatusType.IsOperational === false) return [];
    const connections = poi.Connections ?? [];
    const connectors = connections.map((c) => c.ConnectionType?.Title).filter((t): t is string => Boolean(t));
    const powerKw = Math.max(0, ...connections.map((c) => c.PowerKW ?? 0));
    const where = [poi.AddressInfo?.AddressLine1, poi.AddressInfo?.Town].map((p) => p?.trim()).filter((p): p is string => Boolean(p)).slice(0, 2).join(', ');
    return [{
      id: `ocm:${poi.ID}`,
      title: poi.AddressInfo?.Title?.trim() || 'Public charging station',
      description: where || 'Live public station from Open Charge Map',
      lat: lat as number,
      lng: lng as number,
      connectorType: connectors.length ? [...new Set(connectors)].slice(0, 4).join(', ') : 'Unknown',
      powerKw: Math.round(powerKw) || 22,
      pricePerKwh: null,
      status: 'active',
      verificationStatus: 'openchargemap',
      chargingType: powerKw >= 30 ? 'DC' : 'AC',
      mine: false,
      source: 'osm' as const,
    } satisfies ChargerResolved];
  });
}

/**
 * Combined live lookup around a point. Open Charge Map is usually fast, so once
 * it has delivered stations we only give the (often overloaded) Overpass servers
 * a short grace window before returning; refresh picks up anything that lands later.
 */
export async function fetchLiveStations(center: LatLng, radiusM = 25000): Promise<ChargerResolved[]> {
  const wrap = <T>(promise: Promise<T>) => promise.then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error }),
  );
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  const ocmWrap = wrap(fetchOpenChargeMapStations(center, Math.round(radiusM / 1000)));
  const osmWrap = wrap(fetchOverpassStations(center, radiusM));

  const collected: ChargerResolved[] = [];
  const errors: unknown[] = [];

  const openChargeMap = await ocmWrap;
  if (openChargeMap.ok) collected.push(...openChargeMap.value);
  else errors.push(openChargeMap.error);

  if (collected.length > 0) {
    // Already have something to show — cap how long we linger on Overpass.
    const overpass = await Promise.race([osmWrap, sleep(5000).then(() => null)]);
    if (overpass) {
      if (overpass.ok) collected.push(...overpass.value);
      else errors.push(overpass.error);
    }
  } else {
    // Nothing yet — give Overpass its full chance, and surface a real error if it fails.
    const overpass = await osmWrap;
    if (overpass.ok) collected.push(...overpass.value);
    else errors.push(overpass.error);
  }

  // Keep OCM wins over near-duplicate OSM nodes (~50 m apart).
  const deduped = collected.filter((station, index, all) => {
    if (station.id.startsWith('osm:') && all.some((other, otherIndex) => other.id.startsWith('ocm:') && otherIndex !== index && Math.abs(other.lat - station.lat) < 0.0005 && Math.abs(other.lng - station.lng) < 0.0005)) return false;
    return true;
  });

  if (!deduped.length && errors.length) {
    const first = errors[0];
    throw new Error(first instanceof Error ? first.message : 'Live station lookup failed.');
  }
  return deduped;
}

// ---- Live turn-by-turn navigation (GPS tracking + off-route detection) ----

const EARTH_R = 6371;

function metersBetween(a: LatLng, b: LatLng): number {
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const latMid = ((a.lat + b.lat) / 2) * (Math.PI / 180);
  const x = dLng * EARTH_R * 1000 * Math.cos(latMid);
  const y = dLat * EARTH_R * 1000;
  return Math.sqrt(x * x + y * y);
}

export type NavigationState = {
  /** Index of the step whose maneuver is coming up. */
  stepIndex: number;
  /** How far until that maneuver, in metres. */
  distanceToManeuverM: number;
  /** Straight-line distance off the route line, in metres. */
  offRouteM: number;
  /** Route distance still ahead, in km. */
  remainingKm: number;
};

/** Where you are on the planned route: upcoming maneuver, progress and off-route distance. */
export function navigationState(route: RouteResult, position: LatLng): NavigationState {
  const coords = route.coordinates.map(([lat, lng]) => ({ lat, lng }));
  if (!coords.length) return { stepIndex: 0, distanceToManeuverM: 0, offRouteM: 0, remainingKm: route.distanceKm };

  // Nearest point on the route geometry.
  let nearestIdx = 0;
  let nearestM = Infinity;
  for (let i = 0; i < coords.length; i++) {
    const d = metersBetween(position, coords[i]);
    if (d < nearestM) { nearestM = d; nearestIdx = i; }
    if (d < 15 && i > nearestIdx) break;
  }

  // Distance already covered along the route up to that point.
  let travelled = 0;
  for (let i = 1; i <= nearestIdx; i++) travelled += metersBetween(coords[i - 1], coords[i]);

  // Cumulative end-distances of each step; each step's maneuver sits at its end.
  const ends: number[] = [];
  let acc = 0;
  for (const step of route.steps) { acc += step.distanceKm * 1000; ends.push(acc); }

  const totalM = route.distanceKm * 1000;
  const clampedT = Math.max(0, Math.min(travelled, totalM));
  let stepIndex = ends.findIndex((end) => end > clampedT);
  if (stepIndex < 0) stepIndex = route.steps.length - 1; // arrived (last step)

  const distanceToManeuverM = stepIndex === route.steps.length - 1
    ? Math.max(0, totalM - clampedT)
    : Math.max(0, ends[stepIndex] - clampedT);

  return {
    stepIndex,
    distanceToManeuverM,
    offRouteM: nearestM,
    remainingKm: Math.max(0, (totalM - clampedT) / 1000),
  };
}

// ---- Routing (public OSRM demo server) ----

export type RouteStep = {
  instruction: string;
  distanceKm: number;
  minutes: number;
  road: string;
  maneuver: string;
};

export type RouteResult = {
  coordinates: [number, number][];
  distanceKm: number;
  minutes: number;
  steps: RouteStep[];
};

const DIRECTIONS: Record<string, string> = {
  left: 'left',
  right: 'right',
  'sharp left': 'sharp left',
  'sharp right': 'sharp right',
  'slight left': 'slight left',
  'slight right': 'slight right',
  straight: 'straight',
  uturn: 'around (U-turn)',
};

export function stepInstruction(step: { maneuver?: { type?: string; modifier?: string }; name?: string }): string {
  const type = step.maneuver?.type ?? 'continue';
  const modifier = DIRECTIONS[step.maneuver?.modifier ?? ''] ?? '';
  const road = step.name ? ` onto ${step.name}` : '';
  switch (type) {
    case 'depart': return `Head ${modifier || 'out'}${road}`;
    case 'arrive': return 'Arrive at your charging point';
    case 'turn': return `Turn ${modifier}${road}`;
    case 'new name': return `Continue${road}`;
    case 'merge': return `Merge ${modifier}${road}`;
    case 'fork': return `Keep ${modifier} at the fork${road}`;
    case 'end of road': return `At the end of the road turn ${modifier}${road}`;
    case 'roundabout':
    case 'rotary': return `At the roundabout take the ${modifier || 'first'} exit${road}`;
    case 'roundabout turn': return `Roundabout: ${modifier || 'continue'}${road}`;
    case 'continue': return modifier ? `Continue ${modifier}${road}` : `Continue${road}`;
    case 'exit roundabout':
    case 'exit rotary': return `Exit the roundabout${road}`;
    default: return `${type.replace(/_/g, ' ')} ${modifier}${road}`.trim();
  }
}

export async function fetchRoute(origin: LatLng, destination: LatLng): Promise<RouteResult> {
  const url =
    `https://router.project-osrm.org/route/v1/driving/` +
    `${origin.lng},${origin.lat};${destination.lng},${destination.lat}` +
    `?overview=full&geometries=geojson&steps=true`;
  const response = await fetch(url);
  if (!response.ok) {
    // OSRM reports unreachable destinations with a JSON body (e.g. "Impossible route between points")
    let message = 'Routing service is unavailable right now. Try again shortly.';
    try {
      const body = await response.json();
      if (body?.code === 'NoRoute' || body?.message === 'Impossible route between points') message = 'No drivable road route was found to this charger.';
      else if (body?.message) message = body.message;
    } catch { /* keep default message */ }
    throw new Error(message);
  }
  const data = (await response.json()) as {
    code: string;
    message?: string;
    routes?: Array<{
      distance: number;
      duration: number;
      geometry: { coordinates: [number, number][] };
      legs: Array<{ steps: Array<{ maneuver: { type: string; modifier?: string }; name: string; distance: number; duration: number }> }>;
    }>;
  };
  const route = data.routes?.[0];
  if (data.code !== 'Ok' || !route) throw new Error(data.message ?? 'No driving route was found to this charger.');
  const coordinates = route.geometry.coordinates.map(([lng, lat]) => [lat, lng] as [number, number]);
  const steps = route.legs.flatMap((leg) =>
    leg.steps.map((step) => ({
      instruction: stepInstruction(step),
      distanceKm: step.distance / 1000,
      minutes: step.duration / 60,
      road: step.name,
      maneuver: step.maneuver?.type ?? 'continue',
    })),
  );
  return {
    coordinates,
    distanceKm: route.distance / 1000,
    minutes: route.duration / 60,
    steps: steps.length ? steps : [{ instruction: 'Drive to the destination', distanceKm: route.distance / 1000, minutes: route.duration / 60, road: '', maneuver: 'depart' }],
  };
}
