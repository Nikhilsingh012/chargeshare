import crypto from 'node:crypto';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { z } from 'zod';
import { createToken, hashPassword, readToken, requireAuth, verifyPassword, type AuthUser, type UserRole } from './auth.js';
import { config } from './config.js';
import { pool } from './db/pool.js';
import { sendPasswordResetOtp } from './mail.js';
import { calculatePrice } from './pricing.js';
import { checkCompatibility, estimateCharging } from './compatibility.js';
import { computeSessionCost, generateCheckInPin, isWithinCheckInWindow } from './session.js';
import { rankRecommendations, type RecommendationCandidate } from './recommend.js';
import paymentService from './payment.service.js';

const credentials = z.object({
  email: z.string().email().max(254),
  password: z.string().min(8).max(128),
});

export const app = express();
app.use(helmet());
app.use(cors({ origin: config.WEB_ORIGIN }));
app.use(express.json({ limit: '100kb' }));
app.get('/health', async (_req, res) => {
  try {
    const result = await pool.query<{ database: string; postgisAvailable: boolean; postgisInstalled: boolean }>(
      `SELECT current_database() AS database,
        EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'postgis') AS "postgisAvailable",
        EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'postgis') AS "postgisInstalled"`,
    );
    return res.json({ connected: true, ...result.rows[0] });
  } catch (error) {
    console.error('Database health check failed', error);
    return res.status(503).json({ connected: false, error: 'Database unavailable.' });
  }
});

const authLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true });
const router = express.Router();

router.post('/auth/register', authLimit, async (req, res) => {
  const parsed = credentials.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid registration details.' });
  const { email, password } = parsed.data;
  const passwordHash = await hashPassword(password);
  try {
    const result = await pool.query<{ id: string; email: string; role: AuthUser['role'] }>(
      `INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id, email, role`,
      [email.toLowerCase(), passwordHash],
    );
    const user = result.rows[0];
    return res.status(201).json({ user, token: createToken(user) });
  } catch (error: unknown) {
    if (error && typeof error === 'object' && 'code' in error && error.code === '23505') {
      return res.status(409).json({ error: 'An account already exists for that email.' });
    }
    return res.status(500).json({ error: 'Unable to create account.' });
  }
});

router.post('/auth/login', authLimit, async (req, res) => {
  const parsed = credentials.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid login details.' });
  const result = await pool.query<{ id: string; email: string; role: AuthUser['role']; password_hash: string }>(
    `SELECT id, email, role, password_hash FROM users WHERE email = $1 AND suspended_at IS NULL`,
    [parsed.data.email.toLowerCase()],
  );
  const user = result.rows[0];
  if (!user || !(await verifyPassword(parsed.data.password, user.password_hash))) {
    return res.status(401).json({ error: 'Email or password is incorrect.' });
  }
  const publicUser = { id: user.id, email: user.email, role: user.role };
  return res.json({ user: publicUser, token: createToken(publicUser) });
});

router.get('/auth/me', requireAuth, (_req, res) => res.json({ user: res.locals.user }));
router.post('/auth/logout', requireAuth, (_req, res) => res.status(204).send());

// ---- Password reset with a one-time code mailed to the user ----

const resetRequestLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true });

router.post('/auth/forgot-password', resetRequestLimit, async (req, res) => {
  const parsed = z.object({ email: z.string().trim().toLowerCase().email() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter a valid email address.' });
  const email = parsed.data.email;

  // Always answer generically so the endpoint cannot be used to discover accounts.
  const genericResponse = { sent: true, message: 'If that email is registered, a 6-digit code is on its way.' };
  try {
    const user = await pool.query<{ id: string }>(
      `SELECT id FROM users WHERE email = $1 AND suspended_at IS NULL LIMIT 1`,
      [email],
    );
    if (!user.rows[0]) return res.json(genericResponse);

    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    const codeHash = await hashPassword(code);
    // A fresh request invalidates any code still floating around.
    await pool.query(`UPDATE password_reset_otp SET used_at = now() WHERE email = $1 AND used_at IS NULL`, [email]);
    await pool.query(
      `INSERT INTO password_reset_otp (email, code_hash, expires_at) VALUES ($1, $2, now() + INTERVAL '10 minutes')`,
      [email, codeHash],
    );
    const mail = await sendPasswordResetOtp(email, code);
    // Mirror the code in the response only when real delivery is not possible.
    if (!mail.sent) {
      return res.json({ ...genericResponse, devOtp: code });
    }
    return res.json(genericResponse);
  } catch (error) {
    console.error('Password reset request failed', error);
    return res.status(500).json({ error: 'Unable to start password reset right now.' });
  }
});

router.post('/auth/reset-password', resetRequestLimit, async (req, res) => {
  const parsed = z.object({
    email: z.string().trim().toLowerCase().email(),
    code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code.'),
    password: z.string().min(8).max(128),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter a valid email, the 6-digit code and a new password of at least 8 characters.' });
  const { email, code, password } = parsed.data;

  try {
    const otp = await pool.query<{ id: string; attempts: number; code_hash: string }>(
      `SELECT id, attempts, code_hash FROM password_reset_otp
       WHERE email = $1 AND used_at IS NULL AND expires_at > now()
       ORDER BY created_at DESC LIMIT 1`,
      [email],
    );
    const row = otp.rows[0];
    if (!row) return res.status(400).json({ error: 'That code is not valid anymore. Request a new one.' });
    if (row.attempts >= 5) {
      await pool.query(`UPDATE password_reset_otp SET used_at = now() WHERE id = $1`, [row.id]);
      return res.status(400).json({ error: 'Too many incorrect attempts. Request a fresh code.' });
    }

    const matches = await verifyPassword(code, row.code_hash);
    if (!matches) {
      await pool.query(`UPDATE password_reset_otp SET attempts = attempts + 1 WHERE id = $1`, [row.id]);
      const remaining = 5 - row.attempts - 1;
      return res.status(400).json({ error: `That code is incorrect.${remaining > 0 ? ` ${remaining} attempt${remaining === 1 ? '' : 's'} left.` : ''}` });
    }

    const passwordHash = await hashPassword(password);
    await pool.query(`UPDATE users SET password_hash = $1, updated_at = now() WHERE email = $2`, [passwordHash, email]);
    await pool.query(`UPDATE password_reset_otp SET used_at = now() WHERE id = $1`, [row.id]);
    return res.json({ reset: true, message: 'Password updated. You can sign in now.' });
  } catch (error) {
    console.error('Password reset failed', error);
    return res.status(500).json({ error: 'Unable to reset the password right now.' });
  }
});

const chargerInput = z.object({
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).optional(),
  category: z.enum(['private', 'commercial']).default('private'),
  chargingType: z.enum(['AC', 'DC']).default('AC'),
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  approximateLatitude: z.number().finite().min(-90).max(90).optional(),
  approximateLongitude: z.number().finite().min(-180).max(180).optional(),
  exactAddress: z.string().trim().max(500).optional(),
  connectorType: z.string().trim().min(1).max(50),
  powerKw: z.number().positive().max(1000),
  pricingModel: z.enum(['per_kwh', 'per_hour', 'fixed', 'free']).default('per_kwh'),
  vehicleCompatibility: z.array(z.string().trim().min(1).max(50)).max(20).default([]),
  pricePerKwhPaise: z.number().int().nonnegative().optional(),
  pricePerHourPaise: z.number().int().nonnegative().optional(),
  fixedFeePaise: z.number().int().nonnegative().optional(),
  operatingHours: z.record(z.string(), z.string()).default({}),
  accessInstructions: z.string().trim().max(2000).optional(),
  availabilityConfig: z.record(z.string(), z.unknown()).default({}),
});

const bookingInput = z.object({
  chargerId: z.string().uuid(),
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date(),
  estimatedKwh: z.number().positive().optional(),
  idempotencyKey: z.string().trim().min(8).max(100),
});

const authUser = (res: express.Response) => res.locals.user as AuthUser;
const chargerSelect = `
  SELECT id, host_id AS "hostId", title, description,
    latitude, longitude,
    approximate_latitude AS "approximateLatitude", approximate_longitude AS "approximateLongitude",
    category, charging_type AS "chargingType", connector_type AS "connectorType", power_kw AS "powerKw",
    pricing_model AS "pricingModel", vehicle_compatibility AS "vehicleCompatibility",
    price_per_kwh_paise AS "pricePerKwhPaise", price_per_hour_paise AS "pricePerHourPaise",
    fixed_fee_paise AS "fixedFeePaise", status, verification_status AS "verificationStatus",
    operating_hours AS "operatingHours", access_instructions AS "accessInstructions",
    created_at AS "createdAt", updated_at AS "updatedAt"
  FROM chargers
`;

router.get('/chargers/nearby', async (req, res) => {
  const latitude = Number(req.query.latitude);
  const longitude = Number(req.query.longitude);
  const radiusKm = Number(req.query.radiusKm ?? 10);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
      !Number.isFinite(longitude) || longitude < -180 || longitude > 180 ||
      !Number.isFinite(radiusKm) || radiusKm <= 0 || radiusKm > 100) {
    return res.status(400).json({ error: 'Latitude, longitude, and radiusKm are invalid.' });
  }
  const extension = await pool.query<{ installed: boolean }>(`SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'postgis') AS installed`);
  // PostGIS or not, an earth-distance bounding query works for preview-scale data.
  // (PostGIS would allow ST_DWithin indexing later; this keeps nearby search usable.)
  const latFactor = 111.0;
  const lonFactor = 111.0 * Math.cos(latitude * Math.PI / 180);
  const result = await pool.query<{ id: string; title: string; latitude: number; longitude: number; distance_km: number }>(
    `SELECT id, title, latitude, longitude,
      SQRT(POW(latitude - $1, 2) * POW($2, 2) + POW(longitude - $3, 2) * POW($4, 2)) AS distance_km
    FROM chargers
    WHERE status = 'active'
    AND SQRT(POW(latitude - $1, 2) * POW($2, 2) + POW(longitude - $3, 2) * POW($4, 2)) <= $5
    ORDER BY distance_km
    LIMIT 50`,
    [latitude, latFactor, longitude, lonFactor, radiusKm]);
  return res.json({ chargers: result.rows, postgisAvailable: extension.rows[0]?.installed ?? false });
});

router.get('/chargers', async (req, res) => {
  const connectorType = typeof req.query.connectorType === 'string' ? req.query.connectorType : undefined;
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(50, Math.max(1, Number(req.query.pageSize) || 20));
  const minPower = req.query.minPower ? Number(req.query.minPower) : undefined;
  const maxPrice = req.query.maxPrice ? Number(req.query.maxPrice) : undefined;
  if ((minPower !== undefined && (!Number.isFinite(minPower) || minPower < 0)) ||
      (maxPrice !== undefined && (!Number.isFinite(maxPrice) || maxPrice < 0))) {
    return res.status(400).json({ error: 'Invalid charger filters.' });
  }
  const values: unknown[] = [];
  const filters = [`status = 'active'`];
  if (connectorType) { values.push(connectorType); filters.push(`connector_type = $${values.length}`); }
  if (minPower !== undefined) { values.push(minPower); filters.push(`power_kw >= $${values.length}`); }
  if (maxPrice !== undefined) { values.push(maxPrice); filters.push(`COALESCE(price_per_kwh_paise, 0) <= $${values.length}`); }
  values.push((page - 1) * pageSize, pageSize);
  const result = await pool.query(
    `${chargerSelect} WHERE ${filters.join(' AND ')} ORDER BY created_at DESC OFFSET $${values.length - 1} LIMIT $${values.length}`,
    values,
  );
  return res.json({ chargers: result.rows, page, pageSize });
});

router.post('/chargers', requireAuth, async (req, res) => {
  const user = authUser(res);
  const parsed = chargerInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid charger details.', details: parsed.error.flatten().fieldErrors });
  // Any signed-in user can list a charger; the first publish promotes a driver to host automatically.
  let role = user.role;
  let freshToken: string | null = null;
  if (role === 'driver') {
    await pool.query(`UPDATE users SET role = 'host' WHERE id = $1`, [user.id]);
    role = 'host';
    freshToken = createToken({ id: user.id, email: user.email, role });
  }
  const data = parsed.data;
  const result = await pool.query(
    `INSERT INTO chargers (host_id, title, description, category, charging_type, latitude, longitude, approximate_latitude, approximate_longitude, exact_address, connector_type, power_kw, pricing_model, vehicle_compatibility, price_per_kwh_paise, price_per_hour_paise, fixed_fee_paise, operating_hours, access_instructions, availability_config, status, verification_status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, 'pending_verification', 'pending')
     RETURNING id`,
    [user.id, data.title, data.description ?? null, data.category, data.chargingType, data.latitude, data.longitude, data.approximateLatitude ?? data.latitude, data.approximateLongitude ?? data.longitude, data.exactAddress ?? null, data.connectorType, data.powerKw, data.pricingModel, data.vehicleCompatibility, data.pricePerKwhPaise ?? null, data.pricePerHourPaise ?? null, data.fixedFeePaise ?? null, data.operatingHours, data.accessInstructions ?? null, data.availabilityConfig],
  );
  const charger = await pool.query(`${chargerSelect} WHERE id = $1`, [result.rows[0].id]);
  return res.status(201).json({ charger: charger.rows[0], ...(freshToken ? { token: freshToken } : {}) });
});

router.get('/me/chargers', requireAuth, async (req, res) => {
  const result = await pool.query(`${chargerSelect} WHERE host_id = $1 ORDER BY created_at DESC`, [authUser(res).id]);
  return res.json({ chargers: result.rows });
});

router.get('/me/dashboard', requireAuth, async (req, res) => {
  const user = authUser(res);
  const listings = await pool.query(
    `SELECT status, COUNT(*)::int AS count FROM chargers WHERE host_id = $1 GROUP BY status`,
    [user.id],
  );
  const bookings = await pool.query(
    `SELECT b.id, b.charger_id AS "chargerId", c.title, b.starts_at AS "startsAt", b.ends_at AS "endsAt", b.status
     FROM bookings b JOIN chargers c ON c.id = b.charger_id
     WHERE b.driver_id = $1 ORDER BY b.starts_at DESC LIMIT 10`,
    [user.id],
  );
  return res.json({ user, listings: listings.rows, bookings: bookings.rows });
});

router.get('/chargers/:id/photos', async (req, res) => {
  const result = await pool.query('SELECT id, url, caption, sort_order AS "sortOrder" FROM charger_photos WHERE charger_id = $1 ORDER BY sort_order', [req.params.id]);
  return res.json({ photos: result.rows });
});

router.get('/chargers/:id/verification', async (req, res) => {
  const result = await pool.query(
    `SELECT verification_status AS status FROM chargers WHERE id = $1`,
    [req.params.id],
  );
  if (!result.rows[0]) return res.status(404).json({ error: 'Charger not found.' });
  return res.json({ verification: result.rows[0] });
});

router.get('/chargers/:id', async (req, res) => {
  const result = await pool.query(`${chargerSelect} WHERE id = $1 AND status = 'active'`, [req.params.id]);
  if (!result.rows[0]) return res.status(404).json({ error: 'Charger not found.' });
  const photos = await pool.query('SELECT id, url, caption, sort_order AS "sortOrder" FROM charger_photos WHERE charger_id = $1 ORDER BY sort_order', [req.params.id]);
  return res.json({ charger: { ...result.rows[0], photos: photos.rows } });
});

router.patch('/chargers/:id/approve', requireAuth, async (req, res) => {
  const user = authUser(res);
  if (user.role !== 'admin') return res.status(403).json({ error: 'Admin access required.' });
  const owner = await pool.query<{ host_id: string }>('SELECT host_id FROM chargers WHERE id = $1', [req.params.id]);
  if (!owner.rows[0]) return res.status(404).json({ error: 'Charger not found.' });
  const result = await pool.query(
    `UPDATE chargers SET status = 'active', verification_status = 'verified', approved_at = now(), updated_at = now() WHERE id = $1 AND verification_status = 'pending' RETURNING id`,
    [req.params.id],
  );
  if (!result.rows[0]) return res.status(404).json({ error: 'Charger not found or cannot be approved (not pending).' });
  return res.json({ approved: true });
});

router.patch('/chargers/:id/reject', requireAuth, async (req, res) => {
  const user = authUser(res);
  if (user.role !== 'admin') return res.status(403).json({ error: 'Admin access required.' });
  const owner = await pool.query<{ host_id: string }>('SELECT host_id FROM chargers WHERE id = $1', [req.params.id]);
  if (!owner.rows[0]) return res.status(404).json({ error: 'Charger not found.' });
  const result = await pool.query(
    `UPDATE chargers SET status = 'rejected', verification_status = 'rejected', updated_at = now() WHERE id = $1 AND verification_status = 'pending' RETURNING id`,
    [req.params.id],
  );
  if (!result.rows[0]) return res.status(404).json({ error: 'Charger not found or cannot be rejected (not pending).' });
  return res.json({ rejected: true });
});

router.get('/public-stations', (_req, res) => res.status(503).json({ error: 'Public station integration is pending provider configuration.' }));

router.patch('/chargers/:id', requireAuth, async (req, res) => {
  const user = authUser(res);
  const parsed = z.object({
    title: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(2000).optional(),
    status: z.enum(['draft', 'pending_verification', 'suspended']).optional(),
    category: z.enum(['private', 'commercial']).optional(),
    chargingType: z.enum(['AC', 'DC']).optional(),
    pricingModel: z.enum(['per_kwh', 'per_hour', 'fixed', 'free']).optional(),
    connectorType: z.string().trim().min(1).max(50).optional(),
    powerKw: z.number().positive().max(1000).optional(),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
    pricePerKwhPaise: z.number().int().nonnegative().optional(),
    pricePerHourPaise: z.number().int().nonnegative().optional(),
    fixedFeePaise: z.number().int().nonnegative().optional(),
  }).strict().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid charger update.', details: parsed.error.flatten().fieldErrors });
  const data = parsed.data;
  const owner = await pool.query<{ host_id: string }>('SELECT host_id FROM chargers WHERE id = $1', [req.params.id]);
  if (!owner.rows[0]) return res.status(404).json({ error: 'Charger not found.' });
  if (owner.rows[0].host_id !== user.id && user.role !== 'admin') return res.status(403).json({ error: 'Not authorized.' });
  const updateFields: string[] = ['updated_at = now()'];
  const params: unknown[] = [req.params.id];
  let idx = 2;
  if (data.title !== undefined) { updateFields.push(`title = COALESCE($${idx}, title)`); params.push(data.title); idx++; }
  if (data.description !== undefined) { updateFields.push(`description = COALESCE($${idx}, description)`); params.push(data.description); idx++; }
  if (data.status !== undefined) { updateFields.push(`status = COALESCE($${idx}, status)`); params.push(data.status); idx++; }
  if (data.category !== undefined) { updateFields.push(`category = COALESCE($${idx}, category)`); params.push(data.category); idx++; }
  if (data.chargingType !== undefined) { updateFields.push(`charging_type = COALESCE($${idx}, charging_type)`); params.push(data.chargingType); idx++; }
  if (data.pricingModel !== undefined) { updateFields.push(`pricing_model = COALESCE($${idx}, pricing_model)`); params.push(data.pricingModel); idx++; }
  if (data.connectorType !== undefined) { updateFields.push(`connector_type = COALESCE($${idx}, connector_type)`); params.push(data.connectorType); idx++; }
  if (data.powerKw !== undefined) { updateFields.push(`power_kw = COALESCE($${idx}, power_kw)`); params.push(data.powerKw); idx++; }
  if (data.latitude !== undefined) { updateFields.push(`latitude = COALESCE($${idx}, latitude), approximate_latitude = COALESCE($${idx}, approximate_latitude)`); params.push(data.latitude); idx++; }
  if (data.longitude !== undefined) { updateFields.push(`longitude = COALESCE($${idx}, longitude), approximate_longitude = COALESCE($${idx}, approximate_longitude)`); params.push(data.longitude); idx++; }
  if (data.pricePerKwhPaise !== undefined) { updateFields.push(`price_per_kwh_paise = COALESCE($${idx}, pricePerKwhPaise)`); params.push(data.pricePerKwhPaise); idx++; }
  if (data.pricePerHourPaise !== undefined) { updateFields.push(`price_per_hour_paise = COALESCE($${idx}, pricePerHourPaise)`); params.push(data.pricePerHourPaise); idx++; }
  if (data.fixedFeePaise !== undefined) { updateFields.push(`fixed_fee_paise = COALESCE($${idx}, fixedFeePaise)`); params.push(data.fixedFeePaise); idx++; }
  const result = await pool.query(
    `UPDATE chargers SET ${updateFields.join(', ')} WHERE id = $1 RETURNING id`,
    params,
  );
  if (result.rowCount === 0) return res.status(404).json({ error: 'Charger not found.' });
  const charger = await pool.query(`${chargerSelect} WHERE id = $1`, [req.params.id]);
  return res.json({ charger: charger.rows[0] });
});

router.delete('/chargers/:id', requireAuth, async (req, res) => {
  const user = authUser(res);
  const owner = await pool.query<{ host_id: string }>('SELECT host_id FROM chargers WHERE id = $1', [req.params.id]);
  if (!owner.rows[0]) return res.status(404).json({ error: 'Charger not found.' });
  if (owner.rows[0].host_id !== user.id && user.role !== 'admin') return res.status(403).json({ error: 'Not authorized.' });
  await pool.query(`UPDATE chargers SET status = 'suspended', updated_at = now() WHERE id = $1`, [req.params.id]);
  return res.status(204).send();
});

const blockingStatuses = ['requested', 'awaiting_host_approval', 'payment_pending', 'confirmed', 'in_progress'];
const bookingSelect = `
  SELECT b.id, b.charger_id AS "chargerId", b.driver_id AS "driverId", c.host_id AS "hostId",
    c.title, b.starts_at AS "startsAt", b.ends_at AS "endsAt", b.status,
    b.payment_status AS "paymentStatus", b.price_breakdown AS "priceBreakdown",
    b.check_in_pin AS "checkInPin", b.checked_in_at AS "checkedInAt",
    b.created_at AS "createdAt", b.cancelled_at AS "cancelledAt"
  FROM bookings b JOIN chargers c ON c.id = b.charger_id
`;

const transitionMap: Record<string, string[]> = {
  requested: ['awaiting_host_approval', 'confirmed', 'rejected', 'cancelled'],
  awaiting_host_approval: ['confirmed', 'rejected', 'cancelled'],
  payment_pending: ['confirmed', 'cancelled'],
  confirmed: ['in_progress', 'cancelled', 'refund_pending', 'disputed'],
  in_progress: ['completed', 'disputed'],
  completed: ['disputed'],
  cancelled: ['refund_pending'],
  refund_pending: ['refunded'],
  rejected: [],
  refunded: [],
  disputed: [],
};

const durationMinutes = (startsAt: Date, endsAt: Date) => Math.round((endsAt.getTime() - startsAt.getTime()) / 60_000);

const assertAvailability = async (client: import('pg').PoolClient, chargerId: string, startsAt: Date, endsAt: Date) => {
  const charger = await client.query<{
    approval_required: boolean; pricing_model: 'per_kwh' | 'per_hour' | 'fixed' | 'free';
    price_per_kwh_paise: number | null; price_per_hour_paise: number | null; fixed_fee_paise: number | null;
    host_service_fee_percent: number; minimum_booking_minutes: number | null; maximum_booking_minutes: number | null;
    booking_lead_minutes: number; buffer_minutes: number;
  }>(
    `SELECT approval_required, pricing_model, price_per_kwh_paise, price_per_hour_paise, fixed_fee_paise,
      host_service_fee_percent, minimum_booking_minutes, maximum_booking_minutes, booking_lead_minutes, buffer_minutes
     FROM chargers WHERE id = $1 AND status = 'active'`,
    [chargerId],
  );
  const row = charger.rows[0];
  if (!row) throw Object.assign(new Error('Active charger not found.'), { status: 404 });
  const minutes = durationMinutes(startsAt, endsAt);
  if (row.minimum_booking_minutes && minutes < row.minimum_booking_minutes) throw Object.assign(new Error('Booking duration is below the minimum.'), { status: 400 });
  if (row.maximum_booking_minutes && minutes > row.maximum_booking_minutes) throw Object.assign(new Error('Booking duration exceeds the maximum.'), { status: 400 });
  if (startsAt.getTime() < Date.now() + row.booking_lead_minutes * 60_000) {
    const lead = row.booking_lead_minutes;
    throw Object.assign(new Error(lead > 0 ? `This charger requires at least ${lead} minutes of lead time.` : 'The start time must be in the future.'), { status: 400 });
  }
  const availability = await client.query(
    `SELECT 1 FROM charger_availability WHERE charger_id = $1 AND day_of_week = EXTRACT(DOW FROM $2::timestamptz)
     AND starts_at <= ($2 AT TIME ZONE timezone)::time AND ends_at >= ($3 AT TIME ZONE timezone)::time LIMIT 1`,
    [chargerId, startsAt, endsAt],
  );
  const hasConfiguredHours = await client.query('SELECT 1 FROM charger_availability WHERE charger_id = $1 LIMIT 1', [chargerId]);
  if (hasConfiguredHours.rowCount && !availability.rowCount) throw Object.assign(new Error('The requested time is outside charger availability.'), { status: 409 });
  const blocked = await client.query(
    `SELECT 1 FROM charger_blocked_periods WHERE charger_id = $1 AND starts_at < $3 AND ends_at > $2 LIMIT 1`,
    [chargerId, startsAt, endsAt],
  );
  if (blocked.rowCount) throw Object.assign(new Error('The requested time is blocked.'), { status: 409 });
  const overlap = await client.query(
    `SELECT 1 FROM bookings WHERE charger_id = $1 AND status = ANY($4::booking_status[])
      AND starts_at < ($3::timestamptz + make_interval(mins => $5::int)) AND ends_at > ($2::timestamptz - make_interval(mins => $5::int)) LIMIT 1`,
    [chargerId, startsAt, endsAt, blockingStatuses, row.buffer_minutes],
  );
  if (overlap.rowCount) throw Object.assign(new Error('The charger is already booked for that time.'), { status: 409 });
  return { ...row, duration: minutes };
};

router.post('/bookings', requireAuth, async (req, res) => {
  const user = authUser(res);
  const parsed = bookingInput.safeParse(req.body);
  if (!parsed.success || parsed.data.endsAt <= parsed.data.startsAt) return res.status(400).json({ error: 'Invalid booking window.' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [parsed.data.chargerId]);
    const existing = await client.query(`${bookingSelect} WHERE b.driver_id = $1 AND b.idempotency_key = $2`, [user.id, parsed.data.idempotencyKey]);
    if (existing.rows[0]) { await client.query('COMMIT'); return res.status(200).json({ booking: existing.rows[0] }); }
    const charger = await assertAvailability(client, parsed.data.chargerId, parsed.data.startsAt, parsed.data.endsAt);
    if (charger.pricing_model === 'per_kwh' && parsed.data.estimatedKwh === undefined) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Enter the estimated energy (kWh) for this per-kWh charger.' });
    }
    const priceBreakdown = calculatePrice({
      pricingModel: charger.pricing_model,
      pricePerKwhPaise: charger.price_per_kwh_paise,
      pricePerHourPaise: charger.price_per_hour_paise,
      fixedFeePaise: charger.fixed_fee_paise,
      hostServiceFeePercent: Number(charger.host_service_fee_percent),
      durationMinutes: charger.duration,
      estimatedKwh: parsed.data.estimatedKwh,
    });
    const status = charger.approval_required ? 'awaiting_host_approval' : 'confirmed';
    const checkInPin = status === 'confirmed' ? generateCheckInPin((max) => crypto.randomInt(max)) : null;
    const result = await client.query(
      `INSERT INTO bookings (charger_id, driver_id, starts_at, ends_at, status, idempotency_key, payment_status, price_breakdown, check_in_pin)
       VALUES ($1, $2, $3, $4, $5, $6, 'not_required', $7, $8)
       RETURNING id`,
      [parsed.data.chargerId, user.id, parsed.data.startsAt, parsed.data.endsAt, status, parsed.data.idempotencyKey, priceBreakdown, checkInPin],
    );
    const bookingId = result.rows[0].id;
    await client.query(`INSERT INTO booking_status_history (booking_id, to_status, changed_by) VALUES ($1, $2, $3)`, [bookingId, status, user.id]);
    const chargerOwner = await client.query<{ host_id: string }>('SELECT host_id FROM chargers WHERE id = $1', [parsed.data.chargerId]);
    await client.query(`INSERT INTO notifications (user_id, kind, booking_id, message) VALUES ($1, 'booking_requested', $2, $3)`, [chargerOwner.rows[0].host_id, bookingId, 'A new booking request was created.']);
    await client.query('COMMIT');
    const booking = await pool.query(`${bookingSelect} WHERE b.id = $1`, [bookingId]);
    return res.status(201).json({ booking: booking.rows[0] });
  } catch (error: unknown) {
    await client.query('ROLLBACK').catch(() => undefined);
    const status = error && typeof error === 'object' && 'status' in error ? Number(error.status) : 500;
    if (status !== 500) return res.status(status).json({ error: error instanceof Error ? error.message : 'Booking request failed.' });
    throw error;
  } finally { client.release(); }
});

router.get('/me/bookings', requireAuth, async (req, res) => {
  const result = await pool.query(`${bookingSelect} WHERE b.driver_id = $1 ORDER BY b.starts_at DESC LIMIT 100`, [authUser(res).id]);
  return res.json({ bookings: result.rows });
});

router.get('/host/bookings', requireAuth, async (req, res) => {
  // Ownership-scoped: the query itself filters by host_id, so the token's stored role is irrelevant.
  const result = await pool.query(`${bookingSelect} WHERE c.host_id = $1 ORDER BY b.starts_at DESC LIMIT 100`, [authUser(res).id]);
  return res.json({ bookings: result.rows });
});

router.get('/bookings/:id', requireAuth, async (req, res) => {
  const result = await pool.query(`${bookingSelect} WHERE b.id = $1 AND (b.driver_id = $2 OR c.host_id = $2)`, [req.params.id, authUser(res).id]);
  if (!result.rows[0]) return res.status(404).json({ error: 'Booking not found.' });
  return res.json({ booking: result.rows[0] });
});

const hostTransition = async (req: express.Request, res: express.Response, next: express.NextFunction, nextStatus: 'confirmed' | 'rejected') => {
  const user = authUser(res);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query<{ status: string; driver_id: string; charger_id: string }>(
      `SELECT b.status, b.driver_id, b.charger_id FROM bookings b JOIN chargers c ON c.id = b.charger_id WHERE b.id = $1 AND c.host_id = $2 FOR UPDATE`,
      [req.params.id, user.id],
    );
    const booking = result.rows[0];
    if (!booking) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Booking not found.' }); }
    if (!transitionMap[booking.status]?.includes(nextStatus)) { await client.query('ROLLBACK'); return res.status(409).json({ error: `Cannot transition ${booking.status} to ${nextStatus}.` }); }
    const checkInPin = nextStatus === 'confirmed' ? generateCheckInPin((max) => crypto.randomInt(max)) : null;
    await client.query(`UPDATE bookings SET status = $2, approved_at = CASE WHEN $2 = 'confirmed' THEN now() ELSE approved_at END, check_in_pin = COALESCE($3, check_in_pin), updated_at = now(), last_operational_status = $2 WHERE id = $1`, [req.params.id, nextStatus, checkInPin]);
    await client.query(`INSERT INTO booking_status_history (booking_id, from_status, to_status, changed_by) VALUES ($1, $2, $3, $4)`, [req.params.id, booking.status, nextStatus, user.id]);
    await client.query(`INSERT INTO notifications (user_id, kind, booking_id, message) VALUES ($1, 'booking_status_changed', $2, $3)`, [booking.driver_id, req.params.id, `Your booking was ${nextStatus}.`]);
    await client.query('COMMIT');
    return res.json({ status: nextStatus });
  } catch (error) { await client.query('ROLLBACK').catch(() => undefined); return next(error); } finally { client.release(); }
};

router.patch('/bookings/:id/approve', requireAuth, (req, res, next) => hostTransition(req, res, next, 'confirmed').catch(next));
router.patch('/bookings/:id/reject', requireAuth, (req, res, next) => hostTransition(req, res, next, 'rejected').catch(next));

router.patch('/bookings/:id/cancel', requireAuth, async (req, res) => {
  const user = authUser(res);
  const result = await pool.query(
    `UPDATE bookings SET status = 'cancelled', cancelled_at = now(), cancellation_reason = $3, updated_at = now(), last_operational_status = 'cancelled'
     WHERE id = $1 AND driver_id = $2 AND status IN ('requested', 'awaiting_host_approval', 'payment_pending', 'confirmed') AND starts_at > now()
     RETURNING id, status, cancellation_reason, last_operational_status`,
    [req.params.id, user.id, typeof req.body?.reason === 'string' ? req.body.reason.slice(0, 500) : null],
  );
  if (!result.rows[0]) return res.status(409).json({ error: 'Booking cannot be cancelled under the current policy.' });
  await pool.query(`INSERT INTO booking_status_history (booking_id, from_status, to_status, changed_by) VALUES ($1, 'confirmed', 'cancelled', $2)`, [req.params.id, user.id]);
  return res.json({ booking: result.rows[0] });
});

router.get('/bookings/:id/history', requireAuth, async (req, res) => {
  const access = await pool.query(`${bookingSelect} WHERE b.id = $1 AND (b.driver_id = $2 OR c.host_id = $2)`, [req.params.id, authUser(res).id]);
  if (!access.rows[0]) return res.status(404).json({ error: 'Booking not found.' });
  const history = await pool.query(`SELECT from_status AS "fromStatus", to_status AS "toStatus", note, created_at AS "createdAt" FROM booking_status_history WHERE booking_id = $1 ORDER BY created_at`, [req.params.id]);
  return res.json({ history: history.rows });
});

router.get('/chargers/:id/availability', async (req, res) => {
  const availability = await pool.query(`SELECT day_of_week AS "dayOfWeek", starts_at AS "startsAt", ends_at AS "endsAt", timezone FROM charger_availability WHERE charger_id = $1 ORDER BY day_of_week, starts_at`, [req.params.id]);
  const blocked = await pool.query(`SELECT starts_at AS "startsAt", ends_at AS "endsAt", reason FROM charger_blocked_periods WHERE charger_id = $1 AND ends_at > now() ORDER BY starts_at`, [req.params.id]);
  return res.json({ availability: availability.rows, blockedPeriods: blocked.rows });
});

router.put('/chargers/:id/availability', requireAuth, async (req, res) => {
  const parsed = z.object({
    slots: z.array(z.object({ dayOfWeek: z.number().int().min(0).max(6), startsAt: z.string(), endsAt: z.string(), timezone: z.string().min(1).max(80) })),
    blockedPeriods: z.array(z.object({ startsAt: z.coerce.date(), endsAt: z.coerce.date(), reason: z.string().max(500).optional() })).default([]),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid availability settings.' });
  const owner = await pool.query('SELECT 1 FROM chargers WHERE id = $1 AND host_id = $2', [req.params.id, authUser(res).id]);
  if (!owner.rowCount) return res.status(403).json({ error: 'Not authorized.' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM charger_availability WHERE charger_id = $1', [req.params.id]);
    await client.query('DELETE FROM charger_blocked_periods WHERE charger_id = $1', [req.params.id]);
    for (const slot of parsed.data.slots) await client.query('INSERT INTO charger_availability (charger_id, day_of_week, starts_at, ends_at, timezone) VALUES ($1, $2, $3, $4, $5)', [req.params.id, slot.dayOfWeek, slot.startsAt, slot.endsAt, slot.timezone]);
    for (const period of parsed.data.blockedPeriods) {
      if (period.endsAt <= period.startsAt) throw new Error('Blocked period ends before it starts.');
      await client.query('INSERT INTO charger_blocked_periods (charger_id, starts_at, ends_at, reason) VALUES ($1, $2, $3, $4)', [req.params.id, period.startsAt, period.endsAt, period.reason ?? null]);
    }
    await client.query('COMMIT');
    return res.json({ saved: true });
  } catch (error) { await client.query('ROLLBACK').catch(() => undefined); return res.status(400).json({ error: error instanceof Error ? error.message : 'Unable to save availability.' }); } finally { client.release(); }
});

router.post('/paymentorders', requireAuth, async (req, res) => {
  try {
    const user = authUser(res);
    const order = await paymentService.createPaymentOrder({
      bookingId: req.body.bookingId,
      userId: user.id,
      amount: req.body.amount,
      currency: req.body.currency,
      metadata: req.body.metadata,
    });

    res.json({
      orderId: order.orderId,
      providerOrderId: order.providerOrderId,
      amount: order.amount,
      currency: order.currency,
      status: order.status,
    });
  } catch (error: unknown) {
    const status = error && typeof error === 'object' && 'status' in error ? Number(error.status) : 500;
    res.status(status).json({ error: error instanceof Error ? error.message : 'Payment order creation failed.' });
  }
});

router.post('/paymentverification', async (req, res) => {
  try {
    const verification = await paymentService.verifyPayment({
      providerOrderId: req.body.providerOrderId,
      providerPaymentId: req.body.providerPaymentId,
      providerSignature: req.body.providerSignature,
      bookingId: req.body.bookingId,
    });

    res.json({
      status: verification.status,
      paymentId: verification.paymentId,
      amount: verification.amount,
      bookingId: verification.bookingId,
    });
  } catch (error: unknown) {
    const status = error && typeof error === 'object' && 'status' in error ? Number(error.status) : 500;
    res.status(status).json({ error: error instanceof Error ? error.message : 'Payment verification failed.' });
  }
});

/**
 * POST /api/v1/paymentwebhook
 * Provider webhook endpoint for payment provider events (e.g. Razorpay payment callbacks).
 * 
 * Requirements:
 * - Verify provider signature against raw request body
 * - Deduplicate events using provider event ID
 * - Update payment and booking state only after authenticating the event
 * - Use database transactions for related updates
 * - Return appropriate status codes for provider retry
 * - Avoid logging secrets or sensitive payloads
 */
router.post('/paymentwebhook', async (req, res) => {
  const { providerOrderId, providerPaymentId, providerSignature } = req.body;

  if (!providerOrderId || !providerSignature) {
    return res.status(400).json({ error: 'Missing required webhook fields: providerOrderId and providerSignature' });
  }

  // Verify signature using the configured webhook secret
  // Razorpay signature format: sha256(secret + "|" + orderId + "|" + paymentId)
  if (config.webhook_secret) {
    try {
      const expectedSignature = crypto
        .createHmac('sha256', config.webhook_secret)
        .update(`${providerOrderId}|${providerPaymentId}`)
        .digest('hex');

      const signatureMatch = expectedSignature === providerSignature;

      if (!signatureMatch) {
        console.warn(`Invalid webhook signature received for order ${providerOrderId}`);
        return res.status(400).json({ error: 'Invalid webhook signature' });
      }
    } catch (sigError) {
      console.error('Webhook signature verification error:', sigError);
      return res.status(500).json({ error: 'Webhook signature verification failed' });
    }
  } else {
    console.warn('Webhook signature verification skipped: PAYMENT_WEBHOOK_SECRET not configured');
  }

  // Deduplicate: check if this provider event has already been processed
  const dedupCheck = await pool.query<
    { id: string; payment_id: string; status: string; updated_at: string }
  >(
    `SELECT id, payment_id, status, updated_at FROM payment_orders WHERE provider_order_id = $1`,
    [providerOrderId]
  );

  if (dedupCheck.rows.length > 0) {
    const existing = dedupCheck.rows[0];
    console.info(`Webhook for already-processed order ${providerOrderId}, status: ${existing.status}`);
    return res.json({
      status: 'already_processed',
      paymentId: existing.payment_id,
      alreadyProcessed: true,
    });
  }

  // Process the webhook inside a transaction
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Find the payment order and update its status
    const orderResult = await client.query<
      { id: string; booking_id: string; status: string; amount: number }
    >(
      `SELECT id, booking_id, status, amount FROM payment_orders WHERE provider_order_id = $1`,
      [providerOrderId]
    );

    if (orderResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Payment order not found' });
    }

    const order = orderResult.rows[0];

    // Update the payment order status based on the webhook event
    const updateResult = await client.query<
      { id: string; status: string }
    >(
      `UPDATE payment_orders SET status = 'verified', provider_payment_id = $1, updated_at = now() WHERE id = $2 RETURNING id, status`,
      [providerPaymentId, order.id]
    );

    // If the booking payment_status is 'not_required', update it to 'verified'
    if (updateResult.rowCount && updateResult.rowCount > 0) {
      await client.query(
        `UPDATE bookings SET payment_status = 'verified', updated_at = now() WHERE id = $1 AND payment_status != 'verified'`,
        [order.booking_id]
      );

      // Record the event processing in audit log
      await client.query(
        `INSERT INTO admin_audit_log (admin_user_id, action, target_type, target_id, details)
         VALUES (NULL, 'payment_verified', 'payment_webhook', NULL, $1)`,
        [JSON.stringify({ providerOrderId, providerPaymentId, bookingId: order.booking_id })]
      );
    }

    await client.query('COMMIT');

    console.info(`Webhook processed successfully for order ${providerOrderId}`);
    return res.json({
      status: 'processed',
      paymentId: providerPaymentId,
      alreadyProcessed: false,
    });
  } catch (error: any) {
    await client.query('ROLLBACK').catch(() => undefined);
    console.error('Webhook processing error:', error);
    return res.status(500).json({ error: 'Webhook processing failed' });
  } finally {
    client.release();
  }
});

router.post('/refunds', requireAuth, async (req, res) => {
  try {
    const user = authUser(res);
    const refund = await paymentService.createRefund({
      paymentOrderId: req.body.paymentOrderId,
      bookingId: req.body.bookingId,
      userId: user.id,
      amount: req.body.amount,
      reason: req.body.reason,
    });

    res.json({
      refundId: refund.refundId,
      refundStatus: refund.refundStatus,
      amount: refund.amount,
      bookingId: refund.bookingId,
      paymentOrderId: refund.paymentOrderId,
    });
  } catch (error: unknown) {
    const status = error && typeof error === 'object' && 'status' in error ? Number(error.status) : 500;
    res.status(status).json({ error: error instanceof Error ? error.message : 'Refund creation failed.' });
  }
});

router.get('/paymentconfig', async (req, res) => {
  try {
    const config = paymentService.getPaymentConfig();
    res.json({
      provider: config.provider,
      mode: config.mode,
      isTestMode: paymentService.isTestMode(),
      isMockMode: paymentService.isMockMode(),
    });
  } catch (error: unknown) {
    res.status(500).json({ error: 'Failed to get payment configuration.' });
  }
});

router.post('/support-requests', requireAuth, async (req, res) => {
  const user = authUser(res);
  const { bookingId, chargerId, category, description, evidence } = req.body;
  if (!description || description.trim().length === 0) {
    return res.status(400).json({ error: 'Description is required.' });
  }
  const result = await pool.query<
    { id: string; status: string; created_at: string }
  >(
    `INSERT INTO support_requests (user_id, booking_id, charger_id, category, description, evidence_url, status)
     VALUES ($1, $2, $3, $4, $5, $6, 'open')
     RETURNING id, status, created_at`,
    [user.id, bookingId ?? null, chargerId ?? null, category ?? 'other', description, evidence ?? null]
  );
  res.status(201).json({ supportRequest: result.rows[0] });
});

router.get('/support-requests', requireAuth, async (req, res) => {
  const user = authUser(res);
  const result = await pool.query<
    { id: string; category: string; status: string; description: string; created_at: string; booking_id: string }
  >(
    `SELECT id, category, status, description, created_at, booking_id FROM support_requests WHERE user_id = $1 ORDER BY created_at DESC`,
    [user.id]
  );
  res.json({ supportRequests: result.rows });
});

router.patch('/support-requests/:id', requireAuth, async (req, res) => {
  const user = authUser(res);
  const { status, resolution_notes } = req.body;
  if (!status) return res.status(400).json({ error: 'Status is required.' });
  const allowedTransitions = ['open', 'in_progress', 'resolved', 'closed'];
  if (!allowedTransitions.includes(status)) return res.status(400).json({ error: 'Invalid status.' });
  const updateFields: string[] = ['status = $1'];
  const params: unknown[] = [status];
  let paramIdx = 2;
  if (status === 'resolved') {
    if (!resolution_notes) return res.status(400).json({ error: 'Resolution notes are required for resolved status.' });
    updateFields.push(`resolved_at = now()`);
    params.push(resolution_notes);
    paramIdx++;
  }
  if (status === 'resolved' || status === 'closed') {
    updateFields.push(`resolved_by = $${paramIdx}`);
    params.push(user.id);
    paramIdx++;
  }
  updateFields.push(`updated_at = now()`);
  params.push(req.params.id);
  const result = await pool.query<
    { id: string; status: string; resolved_at: string | null; resolved_by: string | null }
  >(
    `UPDATE support_requests SET ${updateFields.join(', ')} WHERE id = $${paramIdx} RETURNING id, status, resolved_at, resolved_by`,
    params,
  );
  if (!result.rows[0]) return res.status(404).json({ error: 'Support request not found.' });
  res.json({ supportRequest: result.rows[0] });
});

router.patch('/support-requests/:id/assign', requireAuth, async (req, res) => {
  const user = authUser(res);
  if (user.role !== 'admin') return res.status(403).json({ error: 'Admin access required.' });
  const { assigned_to } = req.body;
  if (!assigned_to) return res.status(400).json({ error: 'assigned_to user_id is required.' });
  const result = await pool.query<
    { id: string; status: string }
>(
  `UPDATE support_requests SET assigned_to = $1, status = 'in_progress', updated_at = now() WHERE id = $2 RETURNING id, status`,
  [assigned_to, req.params.id]
);
  if (!result.rows[0]) return res.status(404).json({ error: 'Support request not found.' });
  res.json({ supportRequest: result.rows[0] });
});

router.patch('/support-requests/:id/resolve', requireAuth, async (req, res) => {
  const user = authUser(res);
  if (user.role !== 'admin') return res.status(403).json({ error: 'Admin access required.' });
  const { resolution_notes } = req.body;
  if (!resolution_notes) return res.status(400).json({ error: 'Resolution notes are required.' });
  const result = await pool.query<
    { id: string; status: string; resolved_at: string | null; resolved_by: string | null }
>(
  `UPDATE support_requests SET status = 'resolved', resolved_at = now(), resolved_by = $1, resolution_notes = $2, updated_at = now() WHERE id = $3 RETURNING id, status, resolved_at, resolved_by`,
  [user.id, resolution_notes, req.params.id]
);
  if (!result.rows[0]) return res.status(404).json({ error: 'Support request not found.' });
  res.json({ supportRequest: result.rows[0] });
});

router.patch('/support-requests/:id/close', requireAuth, async (req, res) => {
  const user = authUser(res);
  if (user.role !== 'admin') return res.status(403).json({ error: 'Admin access required.' });
  const result = await pool.query<
    { id: string; status: string }
>(
  `UPDATE support_requests SET status = 'closed', updated_at = now() WHERE id = $1 RETURNING id, status`,
  [req.params.id]
);
  if (!result.rows[0]) return res.status(404).json({ error: 'Support request not found.' });
  res.json({ supportRequest: result.rows[0] });
});

// ---- Vehicle profiles, favourites, compatibility & charging estimate (Phase 3) ----

const vehicleInput = z.object({
  label: z.string().trim().min(1).max(120),
  brand: z.string().trim().max(80).optional(),
  model: z.string().trim().max(80).optional(),
  variant: z.string().trim().max(80).optional(),
  batteryKwh: z.number().positive().max(200).optional(),
  connectorTypes: z.array(z.string().trim().min(1).max(50)).max(20).default([]),
  maxAcPowerKw: z.number().min(0).max(1000).optional(),
  maxDcPowerKw: z.number().min(0).max(1000).optional(),
  maxChargingRateKw: z.number().min(0).max(1000).optional(),
});

const vehicleSelect = `
  SELECT id, user_id AS "userId", label, brand, model, variant, battery_kwh AS "batteryKwh",
    connector_types AS "connectorTypes", max_ac_power_kw AS "maxAcPowerKw",
    max_dc_power_kw AS "maxDcPowerKw", max_charging_rate_kw AS "maxChargingRateKw",
    created_at AS "createdAt", updated_at AS "updatedAt"
  FROM vehicles
`;

router.get('/me/vehicles', requireAuth, async (req, res) => {
  const result = await pool.query(`${vehicleSelect} WHERE user_id = $1 ORDER BY created_at DESC`, [authUser(res).id]);
  return res.json({ vehicles: result.rows });
});

router.post('/me/vehicles', requireAuth, async (req, res) => {
  const parsed = vehicleInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid vehicle details.', details: parsed.error.flatten().fieldErrors });
  const d = parsed.data;
  const result = await pool.query(
    `INSERT INTO vehicles (user_id, label, brand, model, variant, battery_kwh, connector_types, max_ac_power_kw, max_dc_power_kw, max_charging_rate_kw)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
    [authUser(res).id, d.label, d.brand ?? null, d.model ?? null, d.variant ?? null, d.batteryKwh ?? null, d.connectorTypes, d.maxAcPowerKw ?? null, d.maxDcPowerKw ?? null, d.maxChargingRateKw ?? null],
  );
  const vehicle = await pool.query(`${vehicleSelect} WHERE id = $1`, [result.rows[0].id]);
  return res.status(201).json({ vehicle: vehicle.rows[0] });
});

router.patch('/me/vehicles/:id', requireAuth, async (req, res) => {
  const parsed = vehicleInput.partial().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid vehicle update.' });
  const owner = await pool.query('SELECT 1 FROM vehicles WHERE id = $1 AND user_id = $2', [req.params.id, authUser(res).id]);
  if (!owner.rowCount) return res.status(404).json({ error: 'Vehicle not found.' });
  const d = parsed.data;
  const fields: string[] = ['updated_at = now()'];
  const params: unknown[] = [req.params.id];
  let i = 2;
  const map: Array<[keyof typeof d, string]> = [
    ['label', 'label'], ['brand', 'brand'], ['model', 'model'], ['variant', 'variant'],
    ['batteryKwh', 'battery_kwh'], ['connectorTypes', 'connector_types'],
    ['maxAcPowerKw', 'max_ac_power_kw'], ['maxDcPowerKw', 'max_dc_power_kw'], ['maxChargingRateKw', 'max_charging_rate_kw'],
  ];
  for (const [key, column] of map) {
    if (d[key] !== undefined) { fields.push(`${column} = $${i}`); params.push(d[key]); i++; }
  }
  await pool.query(`UPDATE vehicles SET ${fields.join(', ')} WHERE id = $1`, params);
  const vehicle = await pool.query(`${vehicleSelect} WHERE id = $1`, [req.params.id]);
  return res.json({ vehicle: vehicle.rows[0] });
});

router.delete('/me/vehicles/:id', requireAuth, async (req, res) => {
  const result = await pool.query('DELETE FROM vehicles WHERE id = $1 AND user_id = $2 RETURNING id', [req.params.id, authUser(res).id]);
  if (!result.rowCount) return res.status(404).json({ error: 'Vehicle not found.' });
  return res.status(204).send();
});

router.get('/me/favourites', requireAuth, async (req, res) => {
  const result = await pool.query(
    `SELECT c.id, c.title, c.connector_type AS "connectorType", c.power_kw AS "powerKw",
       c.price_per_kwh_paise AS "pricePerKwhPaise", c.latitude, c.longitude
     FROM favourite_chargers f JOIN chargers c ON c.id = f.charger_id
     WHERE f.user_id = $1 ORDER BY f.created_at DESC`,
    [authUser(res).id],
  );
  return res.json({ favourites: result.rows });
});

router.post('/me/favourites/:chargerId', requireAuth, async (req, res) => {
  const charger = await pool.query('SELECT 1 FROM chargers WHERE id = $1', [req.params.chargerId]);
  if (!charger.rowCount) return res.status(404).json({ error: 'Charger not found.' });
  await pool.query(
    `INSERT INTO favourite_chargers (user_id, charger_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
    [authUser(res).id, req.params.chargerId],
  );
  return res.status(201).json({ saved: true });
});

router.delete('/me/favourites/:chargerId', requireAuth, async (req, res) => {
  await pool.query('DELETE FROM favourite_chargers WHERE user_id = $1 AND charger_id = $2', [authUser(res).id, req.params.chargerId]);
  return res.status(204).send();
});

router.get('/chargers/:id/compatibility', requireAuth, async (req, res) => {
  const vehicleId = typeof req.query.vehicleId === 'string' ? req.query.vehicleId : null;
  if (!vehicleId) return res.status(400).json({ error: 'vehicleId query parameter is required.' });
  const charger = await pool.query<{ connector_type: string; charging_type: 'AC' | 'DC'; power_kw: number }>(
    `SELECT connector_type, charging_type, power_kw FROM chargers WHERE id = $1 AND status = 'active'`,
    [req.params.id],
  );
  if (!charger.rows[0]) return res.status(404).json({ error: 'Active charger not found.' });
  const vehicle = await pool.query<{
    connector_types: string[]; max_ac_power_kw: number | null; max_dc_power_kw: number | null; max_charging_rate_kw: number | null;
  }>(
    `SELECT connector_types, max_ac_power_kw, max_dc_power_kw, max_charging_rate_kw FROM vehicles WHERE id = $1 AND user_id = $2`,
    [vehicleId, authUser(res).id],
  );
  if (!vehicle.rows[0]) return res.status(404).json({ error: 'Vehicle not found.' });
  const v = vehicle.rows[0];
  const c = charger.rows[0];
  const verdict = checkCompatibility(
    { connectorTypes: v.connector_types, maxAcPowerKw: v.max_ac_power_kw, maxDcPowerKw: v.max_dc_power_kw, maxChargingRateKw: v.max_charging_rate_kw },
    { connectorType: c.connector_type, chargingType: c.charging_type, powerKw: Number(c.power_kw) },
  );
  return res.json(verdict);
});

router.post('/charging-estimate', requireAuth, async (req, res) => {
  const parsed = z.object({
    currentPercent: z.number().min(0).max(100),
    targetPercent: z.number().min(0).max(100),
    batteryKwh: z.number().positive().max(200),
    chargerPowerKw: z.number().positive().max(1000),
    chargingType: z.enum(['AC', 'DC']).default('AC'),
    pricePerKwhPaise: z.number().int().nonnegative().default(0),
    lossPercent: z.number().min(0).max(50).default(10),
    vehicleId: z.string().uuid().optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid charging estimate input.' });
  let vehicle;
  if (parsed.data.vehicleId) {
    const v = await pool.query<{ max_ac_power_kw: number | null; max_dc_power_kw: number | null; max_charging_rate_kw: number | null }>(
      `SELECT max_ac_power_kw, max_dc_power_kw, max_charging_rate_kw FROM vehicles WHERE id = $1 AND user_id = $2`,
      [parsed.data.vehicleId, authUser(res).id],
    );
    if (v.rows[0]) vehicle = { maxAcPowerKw: v.rows[0].max_ac_power_kw, maxDcPowerKw: v.rows[0].max_dc_power_kw, maxChargingRateKw: v.rows[0].max_charging_rate_kw };
  }
  const { vehicleId: _ignored, ...input } = parsed.data;
  const estimate = estimateCharging(input, vehicle);
  if (!estimate) return res.status(400).json({ error: 'Target charge must be above the current level.' });
  return res.json({ estimate });
});

// ---- Charging session lifecycle & check-in (Phase 4) ----

router.post('/bookings/:id/check-in', requireAuth, async (req, res) => {
  const user = authUser(res);
  const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
  if (!/^\d{6}$/.test(pin)) return res.status(400).json({ error: 'Enter the 6-digit check-in PIN.' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query<{ id: string; status: string; driver_id: string; host_id: string; starts_at: Date; ends_at: Date; check_in_pin: string | null; checked_in_at: Date | null }>(
      `SELECT b.id, b.status, b.driver_id, c.host_id, b.starts_at, b.ends_at, b.check_in_pin, b.checked_in_at
       FROM bookings b JOIN chargers c ON c.id = b.charger_id
       WHERE b.id = $1 AND (b.driver_id = $2 OR c.host_id = $2) FOR UPDATE`,
      [req.params.id, user.id],
    );
    const booking = result.rows[0];
    if (!booking) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Booking not found.' }); }
    if (booking.checked_in_at) { await client.query('ROLLBACK'); return res.status(409).json({ error: 'This booking is already checked in.' }); }
    if (booking.status !== 'confirmed') { await client.query('ROLLBACK'); return res.status(409).json({ error: 'Only confirmed bookings can be checked in.' }); }
    if (!booking.check_in_pin || booking.check_in_pin !== pin) { await client.query('ROLLBACK'); return res.status(400).json({ error: 'Incorrect check-in PIN.' }); }
    if (!isWithinCheckInWindow(booking.starts_at, booking.ends_at)) { await client.query('ROLLBACK'); return res.status(409).json({ error: 'Check-in is only allowed from 30 minutes before the booking until it ends.' }); }

    await client.query(`UPDATE bookings SET status = 'in_progress', checked_in_at = now(), updated_at = now(), last_operational_status = 'in_progress' WHERE id = $1`, [booking.id]);
    await client.query(`INSERT INTO booking_status_history (booking_id, from_status, to_status, changed_by) VALUES ($1, 'confirmed', 'in_progress', $2)`, [booking.id, user.id]);
    const session = await client.query<{ id: string }>(
      `INSERT INTO charging_sessions (booking_id, charger_id, driver_id, status) VALUES ($1, (SELECT charger_id FROM bookings WHERE id = $1), $2, 'in_progress') RETURNING id`,
      [booking.id, booking.driver_id],
    );
    await client.query('COMMIT');
    return res.json({ checkedIn: true, sessionId: session.rows[0].id });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally { client.release(); }
});

router.post('/charging-sessions/:id/complete', requireAuth, async (req, res) => {
  const user = authUser(res);
  const parsed = z.object({ energyKwh: z.number().positive().max(500) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter the energy delivered in kWh.' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query<{
      id: string; status: string; driver_id: string; booking_id: string;
      pricing_model: 'per_kwh' | 'per_hour' | 'fixed' | 'free';
      price_per_kwh_paise: number | null; price_per_hour_paise: number | null; fixed_fee_paise: number | null;
      starts_at: Date; ends_at: Date;
    }>(
      `SELECT s.id, s.status, s.driver_id, s.booking_id, c.pricing_model,
         c.price_per_kwh_paise, c.price_per_hour_paise, c.fixed_fee_paise, b.starts_at, b.ends_at
       FROM charging_sessions s
       JOIN chargers c ON c.id = s.charger_id
       JOIN bookings b ON b.id = s.booking_id
       WHERE s.id = $1 AND s.driver_id = $2 FOR UPDATE`,
      [req.params.id, user.id],
    );
    const session = result.rows[0];
    if (!session) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Charging session not found.' }); }
    if (session.status !== 'in_progress') { await client.query('ROLLBACK'); return res.status(409).json({ error: 'This session is not in progress.' }); }

    const durationMinutes = Math.max(0, Math.round((session.ends_at.getTime() - session.starts_at.getTime()) / 60_000));
    const cost = computeSessionCost(session.pricing_model, parsed.data.energyKwh, {
      pricePerKwhPaise: session.price_per_kwh_paise,
      pricePerHourPaise: session.price_per_hour_paise,
      fixedFeePaise: session.fixed_fee_paise,
      durationMinutes,
    });
    await client.query(`UPDATE charging_sessions SET status = 'completed', ended_at = now(), energy_kwh = $2, final_cost_paise = $3, updated_at = now() WHERE id = $1`, [session.id, parsed.data.energyKwh, cost]);
    await client.query(`UPDATE bookings SET status = 'completed', updated_at = now(), last_operational_status = 'completed' WHERE id = $1 AND status = 'in_progress'`, [session.booking_id]);
    await client.query(`INSERT INTO booking_status_history (booking_id, from_status, to_status, changed_by) VALUES ($1, 'in_progress', 'completed', $2)`, [session.booking_id, user.id]);
    await client.query('COMMIT');
    return res.json({ completed: true, energyKwh: parsed.data.energyKwh, finalCostPaise: cost });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally { client.release(); }
});

router.get('/me/charging-sessions', requireAuth, async (req, res) => {
  const result = await pool.query(
    `SELECT s.id, s.booking_id AS "bookingId", s.charger_id AS "chargerId", c.title,
       s.status, s.started_at AS "startedAt", s.ended_at AS "endedAt",
       s.energy_kwh AS "energyKwh", s.final_cost_paise AS "finalCostPaise"
     FROM charging_sessions s JOIN chargers c ON c.id = s.charger_id
     WHERE s.driver_id = $1 ORDER BY s.started_at DESC LIMIT 100`,
    [authUser(res).id],
  );
  return res.json({ sessions: result.rows });
});

// ---- Reviews & ratings (Phase 5) ----

router.post('/bookings/:id/review', requireAuth, async (req, res) => {
  const user = authUser(res);
  const parsed = z.object({ rating: z.number().int().min(1).max(5), comment: z.string().trim().max(2000).optional() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Provide a rating between 1 and 5.' });
  const booking = await pool.query<{ driver_id: string; host_id: string; charger_id: string; status: string }>(
    `SELECT b.driver_id, c.host_id, b.charger_id, b.status FROM bookings b JOIN chargers c ON c.id = b.charger_id WHERE b.id = $1`,
    [req.params.id],
  );
  const row = booking.rows[0];
  if (!row || row.driver_id !== user.id) return res.status(404).json({ error: 'Booking not found.' });
  if (row.status !== 'completed') return res.status(409).json({ error: 'Only completed bookings can be reviewed.' });
  try {
    const result = await pool.query(
      `INSERT INTO reviews (booking_id, charger_id, driver_id, host_id, rating, comment)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, rating, status`,
      [req.params.id, row.charger_id, user.id, row.host_id, parsed.data.rating, parsed.data.comment ?? null],
    );
    return res.status(201).json({ review: result.rows[0] });
  } catch (error: unknown) {
    if (error && typeof error === 'object' && 'code' in error && error.code === '23505') {
      return res.status(409).json({ error: 'This booking has already been reviewed.' });
    }
    throw error;
  }
});

router.get('/chargers/:id/reviews', async (req, res) => {
  const result = await pool.query(
    `SELECT r.id, r.rating, r.comment, r.created_at AS "createdAt", u.display_name AS "author"
     FROM reviews r LEFT JOIN user_profiles u ON u.user_id = r.driver_id
     WHERE r.charger_id = $1 AND r.status = 'published' ORDER BY r.created_at DESC LIMIT 100`,
    [req.params.id],
  );
  const stats = await pool.query<{ avg_rating: string; count: string }>(
    `SELECT COALESCE(AVG(rating), 0) AS avg_rating, COUNT(*) AS count FROM reviews WHERE charger_id = $1 AND status = 'published'`,
    [req.params.id],
  );
  return res.json({ reviews: result.rows, averageRating: Number(stats.rows[0].avg_rating), count: Number(stats.rows[0].count) });
});

router.post('/reviews/:id/report', requireAuth, async (req, res) => {
  const parsed = z.object({ category: z.string().trim().min(1).max(60), description: z.string().trim().min(1).max(2000) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'A category and description are required.' });
  const review = await pool.query<{ charger_id: string }>('SELECT charger_id FROM reviews WHERE id = $1', [req.params.id]);
  if (!review.rows[0]) return res.status(404).json({ error: 'Review not found.' });
  const result = await pool.query(
    `INSERT INTO reports (reporter_id, charger_id, review_id, category, description) VALUES ($1, $2, $3, $4, $5) RETURNING id, status`,
    [authUser(res).id, review.rows[0].charger_id, req.params.id, parsed.data.category, parsed.data.description],
  );
  return res.status(201).json({ report: result.rows[0] });
});

// ---- Host analytics & admin dashboard (Phase 6) ----

const requireAdmin = (req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (authUser(res).role !== 'admin') return res.status(403).json({ error: 'Admin access required.' });
  return next();
};

router.get('/me/analytics', requireAuth, async (req, res) => {
  const hostId = authUser(res).id;
  const [statusCounts, earnings, sessions, ratings, popular, cancellations] = await Promise.all([
    pool.query<{ status: string; count: string }>(
      `SELECT b.status, COUNT(*) AS count FROM bookings b JOIN chargers c ON c.id = b.charger_id WHERE c.host_id = $1 GROUP BY b.status`,
      [hostId],
    ),
    pool.query<{ total: string; month: string }>(
      `SELECT
         COALESCE(SUM((b.price_breakdown->>'estimatedHostEarningsPaise')::bigint) FILTER (WHERE b.status = 'completed'), 0) AS total,
         COALESCE(SUM((b.price_breakdown->>'estimatedHostEarningsPaise')::bigint) FILTER (WHERE b.status = 'completed' AND date_trunc('month', b.starts_at) = date_trunc('month', now())), 0) AS month
       FROM bookings b JOIN chargers c ON c.id = b.charger_id WHERE c.host_id = $1`,
      [hostId],
    ),
    pool.query<{ count: string; energy: string; minutes: string }>(
      `SELECT COUNT(*) AS count, COALESCE(SUM(s.energy_kwh), 0) AS energy,
         COALESCE(SUM(EXTRACT(EPOCH FROM (s.ended_at - s.started_at)) / 60), 0) AS minutes
       FROM charging_sessions s JOIN chargers c ON c.id = s.charger_id
       WHERE c.host_id = $1 AND s.status = 'completed'`,
      [hostId],
    ),
    pool.query<{ avg_rating: string; count: string }>(
      `SELECT COALESCE(AVG(rating), 0) AS avg_rating, COUNT(*) AS count FROM reviews WHERE host_id = $1 AND status = 'published'`,
      [hostId],
    ),
    pool.query<{ hour: number; count: string }>(
      `SELECT EXTRACT(HOUR FROM b.starts_at)::int AS hour, COUNT(*) AS count
       FROM bookings b JOIN chargers c ON c.id = b.charger_id
       WHERE c.host_id = $1 AND b.starts_at >= now() - INTERVAL '90 days'
       GROUP BY hour ORDER BY count DESC LIMIT 5`,
      [hostId],
    ),
    pool.query<{ total: string; cancelled: string }>(
      `SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE b.status = 'cancelled') AS cancelled
       FROM bookings b JOIN chargers c ON c.id = b.charger_id WHERE c.host_id = $1`,
      [hostId],
    ),
  ]);

  const totalBookings = statusCounts.rows.reduce((sum, r) => sum + Number(r.count), 0);
  const cancelled = Number(cancellations.rows[0]?.cancelled ?? 0);
  const totalForRate = Number(cancellations.rows[0]?.total ?? 0);
  const chargerCount = await pool.query<{ count: string }>(`SELECT COUNT(*) AS count FROM chargers WHERE host_id = $1`, [hostId]);
  const totalSessionMinutes = Number(sessions.rows[0]?.minutes ?? 0);
  const availableMinutes = Math.max(1, Number(chargerCount.rows[0].count) * 30 * 24 * 60);
  const monthly = await pool.query<{ month: string; total: string }>(
    `SELECT to_char(date_trunc('month', b.starts_at), 'YYYY-MM') AS month,
       COALESCE(SUM((b.price_breakdown->>'estimatedHostEarningsPaise')::bigint), 0) AS total
     FROM bookings b JOIN chargers c ON c.id = b.charger_id
     WHERE c.host_id = $1 AND b.status = 'completed' AND b.starts_at >= date_trunc('month', now()) - INTERVAL '5 months'
     GROUP BY 1 ORDER BY 1`,
    [hostId],
  );

  return res.json({
    totalBookings,
    statusCounts: statusCounts.rows,
    earningsPaise: { total: Number(earnings.rows[0].total), thisMonth: Number(earnings.rows[0].month) },
    earningsByMonth: monthly.rows.map((r) => ({ month: r.month, total: Number(r.total) })),
    sessions: { count: Number(sessions.rows[0].count), energyKwh: Number(sessions.rows[0].energy), minutes: Math.round(totalSessionMinutes) },
    utilizationPercent: Math.round((totalSessionMinutes / availableMinutes) * 10000) / 100,
    cancellationRatePercent: totalForRate ? Math.round((cancelled / totalForRate) * 10000) / 100 : 0,
    averageRating: Math.round(Number(ratings.rows[0].avg_rating) * 100) / 100,
    reviewCount: Number(ratings.rows[0].count),
    popularBookingHours: popular.rows,
  });
});

router.get('/admin/users', requireAuth, requireAdmin, async (_req, res) => {
  const result = await pool.query(
    `SELECT u.id, u.email, u.role, u.suspended_at AS "suspendedAt", u.created_at AS "createdAt",
       p.display_name AS "displayName"
     FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id
     ORDER BY u.created_at DESC LIMIT 500`,
  );
  return res.json({ users: result.rows });
});

router.patch('/admin/users/:id', requireAuth, requireAdmin, async (req, res) => {
  const parsed = z.object({ role: z.enum(['driver', 'host', 'admin']).optional(), suspended: z.boolean().optional() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid user update.' });
  const fields: string[] = ['updated_at = now()'];
  const params: unknown[] = [req.params.id];
  if (parsed.data.role) { params.push(parsed.data.role); fields.push(`role = $${params.length}`); }
  if (parsed.data.suspended !== undefined) { params.push(parsed.data.suspended ? new Date().toISOString() : null); fields.push(`suspended_at = $${params.length}`); }
  const result = await pool.query(`UPDATE users SET ${fields.join(', ')} WHERE id = $1 RETURNING id, role, suspended_at AS "suspendedAt"`, params);
  if (!result.rows[0]) return res.status(404).json({ error: 'User not found.' });
  return res.json({ user: result.rows[0] });
});

router.get('/admin/chargers', requireAuth, requireAdmin, async (_req, res) => {
  const result = await pool.query(
    `SELECT id, title, host_id AS "hostId", status, verification_status AS "verificationStatus", created_at AS "createdAt"
     FROM chargers ORDER BY created_at DESC LIMIT 500`,
  );
  return res.json({ chargers: result.rows });
});

router.get('/admin/verifications', requireAuth, requireAdmin, async (_req, res) => {
  const result = await pool.query(
    `SELECT id, title, host_id AS "hostId", verification_status AS "verificationStatus"
     FROM chargers WHERE verification_status = 'pending' ORDER BY created_at`,
  );
  return res.json({ verifications: result.rows });
});

router.get('/admin/reports', requireAuth, requireAdmin, async (_req, res) => {
  const result = await pool.query(
    `SELECT id, charger_id AS "chargerId", review_id AS "reviewId", category, description, status, created_at AS "createdAt"
     FROM reports ORDER BY created_at DESC LIMIT 500`,
  );
  return res.json({ reports: result.rows });
});

router.patch('/admin/reports/:id', requireAuth, requireAdmin, async (req, res) => {
  const parsed = z.object({ status: z.enum(['open', 'in_progress', 'resolved', 'closed']) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid status.' });
  const result = await pool.query(`UPDATE reports SET status = $2 WHERE id = $1 RETURNING id, status`, [req.params.id, parsed.data.status]);
  if (!result.rows[0]) return res.status(404).json({ error: 'Report not found.' });
  return res.json({ report: result.rows[0] });
});

router.get('/admin/bookings', requireAuth, requireAdmin, async (_req, res) => {
  const result = await pool.query(`${bookingSelect} ORDER BY b.starts_at DESC LIMIT 500`);
  return res.json({ bookings: result.rows });
});

router.get('/admin/analytics', requireAuth, requireAdmin, async (_req, res) => {
  const [users, chargers, bookings, revenue] = await Promise.all([
    pool.query<{ count: string }>(`SELECT COUNT(*) AS count FROM users`),
    pool.query<{ count: string }>(`SELECT COUNT(*) AS count FROM chargers`),
    pool.query<{ status: string; count: string }>(`SELECT status, COUNT(*) AS count FROM bookings GROUP BY status`),
    pool.query<{ total: string }>(
      `SELECT COALESCE(SUM((price_breakdown->>'totalDriverCostPaise')::bigint) FILTER (WHERE status = 'completed'), 0) AS total FROM bookings`,
    ),
  ]);
  return res.json({
    totalUsers: Number(users.rows[0].count),
    totalChargers: Number(chargers.rows[0].count),
    bookingsByStatus: bookings.rows,
    grossRevenuePaise: Number(revenue.rows[0].total),
  });
});

router.get('/admin/settings', requireAuth, requireAdmin, async (_req, res) => {
  const result = await pool.query<{ platform_commission_percent: string }>(`SELECT platform_commission_percent FROM platform_settings WHERE id = true`);
  return res.json({ platformCommissionPercent: Number(result.rows[0]?.platform_commission_percent ?? 0) });
});

router.put('/admin/settings', requireAuth, requireAdmin, async (req, res) => {
  const parsed = z.object({ platformCommissionPercent: z.number().min(0).max(100) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Commission must be between 0 and 100.' });
  await pool.query(`UPDATE platform_settings SET platform_commission_percent = $1, updated_at = now() WHERE id = true`, [parsed.data.platformCommissionPercent]);
  return res.json({ platformCommissionPercent: parsed.data.platformCommissionPercent });
});

// ---- Recommendations (Phase 7, non-AI fallback over real data) ----

router.get('/recommendations', async (req, res) => {
  const latitude = Number(req.query.latitude);
  const longitude = Number(req.query.longitude);
  const radiusKm = Number(req.query.radiusKm ?? 25);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
      !Number.isFinite(longitude) || longitude < -180 || longitude > 180 ||
      !Number.isFinite(radiusKm) || radiusKm <= 0 || radiusKm > 100) {
    return res.status(400).json({ error: 'Valid latitude, longitude and radiusKm are required.' });
  }
  const latFactor = 111.0;
  const lonFactor = 111.0 * Math.cos((latitude * Math.PI) / 180);
  const result = await pool.query<RecommendationCandidate>(
    `SELECT id, title, latitude, longitude, connector_type AS "connectorType", charging_type AS "chargingType",
       power_kw AS "powerKw", price_per_kwh_paise AS "pricePerKwhPaise",
       SQRT(POW(latitude - $1, 2) * POW($2, 2) + POW(longitude - $3, 2) * POW($4, 2)) AS "distanceKm"
     FROM chargers
     WHERE status = 'active'
       AND SQRT(POW(latitude - $1, 2) * POW($2, 2) + POW(longitude - $3, 2) * POW($4, 2)) <= $5
     ORDER BY "distanceKm"
     LIMIT 100`,
    [latitude, latFactor, longitude, lonFactor, radiusKm],
  );

  let vehicle;
  const vehicleId = typeof req.query.vehicleId === 'string' ? req.query.vehicleId : null;
  if (vehicleId) {
    const auth = req.header('authorization');
    if (!auth?.startsWith('Bearer ')) return res.status(401).json({ error: 'Authentication required to use a vehicle profile.' });
    try {
      const tokenUser = readToken(auth.slice(7));
      const v = await pool.query<{ connector_types: string[]; max_ac_power_kw: number | null; max_dc_power_kw: number | null; max_charging_rate_kw: number | null }>(
        `SELECT connector_types, max_ac_power_kw, max_dc_power_kw, max_charging_rate_kw FROM vehicles WHERE id = $1 AND user_id = $2`,
        [vehicleId, tokenUser.id],
      );
      if (v.rows[0]) vehicle = { connectorTypes: v.rows[0].connector_types, maxAcPowerKw: v.rows[0].max_ac_power_kw, maxDcPowerKw: v.rows[0].max_dc_power_kw, maxChargingRateKw: v.rows[0].max_charging_rate_kw };
    } catch {
      return res.status(401).json({ error: 'Authentication required to use a vehicle profile.' });
    }
  }

  const ranked = rankRecommendations(result.rows, vehicle).slice(0, 20);
  return res.json({ recommendations: ranked, source: 'live' });
});

// ---- Notifications & charger photos (UI wiring) ----

router.get('/notifications', requireAuth, async (_req, res) => {
  const result = await pool.query(
    `SELECT id, kind, booking_id AS "bookingId", message, read_at AS "readAt", created_at AS "createdAt"
     FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
    [authUser(res).id],
  );
  return res.json({ notifications: result.rows });
});

router.patch('/notifications/:id/read', requireAuth, async (req, res) => {
  await pool.query('UPDATE notifications SET read_at = now() WHERE id = $1 AND user_id = $2', [req.params.id, authUser(res).id]);
  return res.status(204).send();
});

router.post('/chargers/:id/photos', requireAuth, async (req, res) => {
  const user = authUser(res);
  const parsed = z.object({ url: z.string().max(2_000_000).refine((v) => /^https?:\/\//.test(v) || /^data:image\//.test(v), 'Enter a valid image URL or upload a file.'), caption: z.string().max(200).optional() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'A valid image URL is required.' });
  const owner = await pool.query<{ host_id: string }>('SELECT host_id FROM chargers WHERE id = $1', [req.params.id]);
  if (!owner.rows[0]) return res.status(404).json({ error: 'Charger not found.' });
  if (owner.rows[0].host_id !== user.id) return res.status(403).json({ error: 'Only the host can add photos.' });
  const result = await pool.query(
    `INSERT INTO charger_photos (charger_id, url, caption) VALUES ($1, $2, $3) RETURNING id, url, caption, sort_order AS "sortOrder"`,
    [req.params.id, parsed.data.url, parsed.data.caption ?? null],
  );
  return res.status(201).json({ photo: result.rows[0] });
});

router.delete('/chargers/:id/photos/:photoId', requireAuth, async (req, res) => {
  const user = authUser(res);
  const owner = await pool.query<{ host_id: string }>('SELECT host_id FROM chargers WHERE id = $1', [req.params.id]);
  if (!owner.rows[0]) return res.status(404).json({ error: 'Charger not found.' });
  if (owner.rows[0].host_id !== user.id) return res.status(403).json({ error: 'Only the host can remove photos.' });
  await pool.query('DELETE FROM charger_photos WHERE id = $1 AND charger_id = $2', [req.params.photoId, req.params.id]);
  return res.status(204).send();
});

// ---- Google OAuth sign-in (uses real Google endpoints; no-op without creds) ----

const googleConfigured = () => Boolean(config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET && config.GOOGLE_REDIRECT_URI);
const googleRedirectUri = () => config.GOOGLE_REDIRECT_URI ?? `${config.WEB_ORIGIN}/api/v1/auth/google/callback`;

router.get('/auth/google', (_req, res) => {
  if (!googleConfigured()) return res.status(503).json({ error: 'Google sign-in is not configured. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI.' });
  const params = new URLSearchParams({
    client_id: config.GOOGLE_CLIENT_ID!,
    redirect_uri: googleRedirectUri(),
    response_type: 'code',
    scope: 'openid email profile',
    prompt: 'select_account',
  });
  return res.redirect(`https://accounts.google.com/g/o/oauth2/v2/auth?${params.toString()}`);
});

router.get('/auth/google/callback', async (req, res) => {
  if (!googleConfigured()) return res.status(503).json({ error: 'Google sign-in is not configured.' });
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  if (!code) return res.status(400).json({ error: 'Missing authorization code.' });
  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: config.GOOGLE_CLIENT_ID!, client_secret: config.GOOGLE_CLIENT_SECRET!, redirect_uri: googleRedirectUri(), grant_type: 'authorization_code' }),
    });
    if (!tokenRes.ok) return res.redirect(`${config.WEB_ORIGIN}/login?error=google`);
    const tokenJson = await tokenRes.json() as { access_token: string };
    const infoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { authorization: `Bearer ${tokenJson.access_token}` } });
    if (!infoRes.ok) return res.redirect(`${config.WEB_ORIGIN}/login?error=google`);
    const info = await infoRes.json() as { email?: string; email_verified?: boolean; name?: string };
    if (!info.email) return res.redirect(`${config.WEB_ORIGIN}/login?error=google`);

    const existing = await pool.query<{ id: string; email: string; role: UserRole }>('SELECT id, email, role FROM users WHERE email = $1', [info.email]);
    let user = existing.rows[0];
    if (!user) {
      const insert = await pool.query<{ id: string; email: string; role: UserRole }>(
        `INSERT INTO users (email, password_hash, role, email_verified_at) VALUES ($1, $2, 'driver', now()) RETURNING id, email, role`,
        [info.email, await hashPassword(crypto.randomUUID() + crypto.randomUUID())],
      );
      user = insert.rows[0];
      await pool.query(`INSERT INTO user_profiles (user_id, display_name) VALUES ($1, $2) ON CONFLICT (user_id) DO NOTHING`, [user.id, info.name ?? info.email]);
    }
    const token = createToken({ id: user.id, email: user.email, role: user.role });
    return res.redirect(`${config.WEB_ORIGIN}/auth/google?token=${token}`);
  } catch {
    return res.redirect(`${config.WEB_ORIGIN}/login?error=google`);
  }
});

app.use('/api/v1', router);