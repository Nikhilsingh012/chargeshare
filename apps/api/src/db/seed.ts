import bcrypt from 'bcryptjs';
import { pool } from './pool.js';

const passwordHash = await bcrypt.hash('ChangeMe123!', 12);
await pool.query(
  `INSERT INTO users (email, password_hash, role, email_verified_at)
   VALUES ($1, $2, 'host', now()), ($3, $2, 'driver', now())
   ON CONFLICT (email) DO NOTHING`,
  ['host.demo@charge-share.test', passwordHash, 'driver.demo@charge-share.test'],
);

// Seed a handful of active demo chargers so the live map, list and directions
// have real data on a fresh deployment. Idempotent: only runs when empty.
const { rows: countRows } = await pool.query<{ count: string }>(
  `SELECT COUNT(*)::text AS count FROM chargers`,
);
if (Number(countRows[0]?.count ?? '0') === 0) {
  const host = await pool.query<{ id: string }>(
    `SELECT id FROM users WHERE email = $1`,
    ['host.demo@charge-share.test'],
  );
  const hostId = host.rows[0].id;

  type DemoCharger = {
    title: string;
    description: string;
    lat: number;
    lng: number;
    connector: string;
    power: number;
    pricePaise: number;
    type: 'AC' | 'DC';
    address: string;
  };

  const demoChargers: DemoCharger[] = [
    { title: 'DLF CyberCity Hub', description: 'Fast DC chargers beside the Cyber City food court.', lat: 28.4949, lng: 77.0895, connector: 'CCS2, Type 2', power: 60, pricePaise: 2200, type: 'DC', address: 'DLF Cyber City, Phase 2, Gurugram' },
    { title: 'Ambience Mall Charging', description: 'Level 2 basement, near the mall entrance.', lat: 28.5051, lng: 77.0678, connector: 'Type 2, CCS2', power: 22, pricePaise: 1800, type: 'AC', address: 'Ambience Mall, NH 48, Gurugram' },
    { title: 'Golf Course Road Point', description: 'Street-side AC point outside the retail plaza.', lat: 28.4595, lng: 77.0266, connector: 'Type 2', power: 7.4, pricePaise: 1500, type: 'AC', address: 'Golf Course Road, Sector 42, Gurugram' },
    { title: 'Sector 29 Market Charge', description: 'Compact DC unit near the market parking.', lat: 28.4636, lng: 77.071, connector: 'CCS2, CHAdeMO', power: 50, pricePaise: 2000, type: 'DC', address: 'Sector 29 Market, Gurugram' },
    { title: 'DLF Mall of India', description: 'Multiple bays on the parking rooftop.', lat: 28.5535, lng: 77.321, connector: 'CCS2, Type 2', power: 120, pricePaise: 2500, type: 'DC', address: 'DLF Mall of India, Sector 18, Noida' },
    { title: 'Noida Sector 18 Market', description: 'Reliable AC point by the metro station.', lat: 28.5708, lng: 77.326, connector: 'Type 2', power: 22, pricePaise: 1700, type: 'AC', address: 'Sector 18 Market, Noida' },
    { title: 'Connaught Place Central', description: 'Underground DC bay in the central parking.', lat: 28.6304, lng: 77.2177, connector: 'CCS2', power: 90, pricePaise: 2600, type: 'DC', address: 'Connaught Place, New Delhi' },
    { title: 'India Gate Riverside', description: 'Scenic AC stop near the lawns.', lat: 28.6129, lng: 77.2295, connector: 'Type 2, Tesla', power: 11, pricePaise: 1600, type: 'AC', address: 'India Gate, New Delhi' },
    { title: 'Select Citywalk Saket', description: 'Fast chargers on the ground parking level.', lat: 28.5244, lng: 77.219, connector: 'CCS2, CHAdeMO', power: 75, pricePaise: 2400, type: 'DC', address: 'Select Citywalk, District Centre, Saket' },
    { title: 'Cyber Hub Green Lot', description: 'Quiet AC point at the green parking zone.', lat: 28.4945, lng: 77.0885, connector: 'Type 2', power: 7.4, pricePaise: 1400, type: 'AC', address: 'Cyber Hub, DLF Cyber City, Gurugram' },
  ];

  const values: unknown[] = [hostId];
  const tuples: string[] = [];
  demoChargers.forEach((c) => {
    const b = values.length;
    // columns after host_id: title, description, lat, lng, exact_address,
    // connector_type, power_kw, charging_type, price_per_kwh_paise, status, verification_status
    tuples.push(`($${b}, $${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, $${b + 6}, $${b + 7}, $${b + 8}, $${b + 9}, 'active', 'verified')`);
    values.push(c.title, c.description, c.lat, c.lng, c.address, c.connector, c.power, c.type, c.pricePaise);
  });

  await pool.query(
    `INSERT INTO chargers
       (host_id, title, description, latitude, longitude, exact_address,
        connector_type, power_kw, charging_type, price_per_kwh_paise, status, verification_status)
     VALUES ${tuples.join(', ')}`,
    values,
  );
  console.log(`Seeded ${demoChargers.length} demo chargers.`);
} else {
  console.log('Chargers already present; skipping demo charger seed.');
}

await pool.end();
console.log('Seed complete.');