import { MapContainer, TileLayer, Marker, Popup } from "react-leaflet";
import "leaflet/dist/leaflet.css";

export default function OpenStreetMap() {
  return (
    <MapContainer
      center={[28.6139, 77.2090]}
      zoom={12}
      style={{ height: "500px", width: "100%" }}
    >
      <TileLayer
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      />

      <Marker position={[28.6139, 77.2090]}>
        <Popup>EV Station map test</Popup>
      </Marker>
    </MapContainer>
  );
}