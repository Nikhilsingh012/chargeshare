import bcrypt from 'bcryptjs';
import { pool } from './pool.js';

const passwordHash = await bcrypt.hash('ChangeMe123!', 12);
await pool.query(
  `INSERT INTO users (email, password_hash, role, email_verified_at)
   VALUES ($1, $2, 'host', now()), ($3, $2, 'driver', now())
   ON CONFLICT (email) DO NOTHING`,
  ['host.demo@charge-share.test', passwordHash, 'driver.demo@charge-share.test'],
);
await pool.end();
console.log('Seeded fictional demo users.');