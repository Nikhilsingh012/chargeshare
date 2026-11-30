import { useEffect, useMemo } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { CircleMarker, MapContainer, Marker, Polyline, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import type { ChargerResolved, LatLng, RouteResult } from '../lib/stations';

const TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const DEFAULT = { lat: 37.7749, lng: -122.4194 };

export type MapProps = {
  stations: ChargerResolved[];
  selectedId?: string | null;
  onSelectStation?: (id: string) => void;
  center?: LatLng | null;
  centerZoom?: number;
  fitAll?: boolean; // fit stations into view once when there is no explicit centre
  route?: RouteResult | null;
  userLocation?: LatLng | null;
  pickMode?: boolean;
  pin?: LatLng | null;
  onPickLocation?: (position: LatLng) => void;
  onViewChanged?: (center: LatLng) => void;
  className?: string;
};

// The ⚡ "EV station" logo pin used for every charging point on the map.
function stationIcon(selected: boolean): L.DivIcon {
  return L.divIcon({
    className: 'ev-marker-wrap',
    html: `<div class="ev-marker${selected ? ' ev-marker--selected' : ''}"><span>⚡</span></div>`,
    iconSize: [34, 44],
    iconAnchor: [17, 44],
  });
}

function originIcon(): L.DivIcon {
  return L.divIcon({
    className: 'ev-origin-wrap',
    html: '<div class="ev-origin"><span></span></div>',
    iconSize: [18, 18],
    iconAnchor: [9, 9],
  });
}

function droppedPinIcon(): L.DivIcon {
  return L.divIcon({
    className: 'host-pin-wrap',
    html: '<div class="host-pin"><span>🔌</span></div>',
    iconSize: [34, 44],
    iconAnchor: [17, 44],
  });
}

// Recalculates Leaflet's size whenever its container resizes (late CSS load,
// layout shifts, dev-server HMR) so tiles always fill the box.
function SizeWatcher() {
  const map = useMap();
  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(map.getContainer());
    const timer = window.setTimeout(() => map.invalidateSize(), 80);
    return () => { observer.disconnect(); window.clearTimeout(timer); };
  }, [map]);
  return null;
}

// Flies the map to `center` whenever it changes.
function Flyer({ center, zoom }: { center?: LatLng | null; zoom?: number }) {
  const map = useMap();
  useEffect(() => {
    if (!center || !Number.isFinite(center.lat) || !Number.isFinite(center.lng)) return;
    map.flyTo([center.lat, center.lng], zoom ?? Math.max(map.getZoom(), 14), { duration: 0.8 });
  }, [center?.lat, center?.lng, zoom]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

// Fits every station into view once (used until the user picks a location/search).
function Fitter({ stations, active }: { stations: LatLng[]; active: boolean }) {
  const map = useMap();
  useEffect(() => {
    if (!active || stations.length === 0) return;
    map.invalidateSize({ pan: false }); // make sure the projection knows the real size first
    const bounds = L.latLngBounds(stations.map((point) => L.latLng(point.lat, point.lng)));
    map.fitBounds(bounds.pad(0.25), { animate: false, maxZoom: 14 });
  }, [active, stations.length]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

function Events({
  pickMode,
  onPickLocation,
  onViewChanged,
}: {
  pickMode?: boolean;
  onPickLocation?: (position: LatLng) => void;
  onViewChanged?: (center: LatLng) => void;
}) {
  const map = useMapEvents({
    click(event) {
      if (pickMode && onPickLocation) onPickLocation({ lat: event.latlng.lat, lng: event.latlng.lng });
    },
    moveend() {
      const mapCenter = map.getCenter();
      onViewChanged?.({ lat: mapCenter.lat, lng: mapCenter.lng });
    },
  });
  return null;
}

export default function Map(props: MapProps) {
  const {
    stations,
    selectedId,
    onSelectStation,
    center,
    centerZoom,
    fitAll,
    route,
    userLocation,
    pickMode,
    pin,
    onPickLocation,
    onViewChanged,
    className,
  } = props;

  const stationPoints = useMemo(
    () => stations.map((station) => L.latLng(station.lat, station.lng)),
    [stations],
  );

  return (
    <div className={`map-container${className ? ` ${className}` : ''}`}>
      <MapContainer center={[DEFAULT.lat, DEFAULT.lng]} zoom={13} scrollWheelZoom style={{ height: '100%', width: '100%' }}>
        <TileLayer url={TILE_URL} attribution={TILE_ATTRIBUTION} maxZoom={19} />
        <SizeWatcher />
        <Events pickMode={pickMode} onPickLocation={onPickLocation} onViewChanged={onViewChanged} />
        <Flyer center={center} zoom={centerZoom} />
        <Fitter stations={stationPoints} active={!!fitAll} />

        {route?.coordinates.length ? (
          <Polyline positions={route.coordinates} pathOptions={{ color: '#1d5e4e', weight: 5, opacity: 0.85 }} />
        ) : null}
        {route?.coordinates.length ? (
          <Polyline positions={route.coordinates} pathOptions={{ color: '#8be08b', weight: 2 }} />
        ) : null}
        {route?.coordinates.length ? (
          <CircleMarker center={[route.coordinates[0][0], route.coordinates[0][1]]} radius={7} pathOptions={{ color: '#ffffff', weight: 3, fillColor: '#1d5e4e', fillOpacity: 1 }} />
        ) : null}

        {userLocation && (
          <CircleMarker
            center={[userLocation.lat, userLocation.lng]}
            radius={9}
            pathOptions={{ color: '#ffffff', weight: 3, fillColor: '#2f80ed', fillOpacity: 1 }}
          />
        )}

        {pickMode && pin && <Marker position={[pin.lat, pin.lng]} icon={droppedPinIcon()} />}

        {stations.map((station) => (
          <Marker
            key={station.id}
            position={[station.lat, station.lng]}
            icon={stationIcon(selectedId === station.id)}
            zIndexOffset={selectedId === station.id ? 1000 : 0}
            eventHandlers={{ click: () => onSelectStation?.(station.id) }}
          />
        ))}
      </MapContainer>
    </div>
  );
}
