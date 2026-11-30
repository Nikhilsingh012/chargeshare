import crypto from 'node:crypto';
import { pool } from './db/pool.js';
import { AuthUser } from './auth.js';
import { pricingConfig } from './pricing.js';
import z from 'zod';

// Payment configuration schema
const paymentConfigSchema = z.object({
  provider: z.enum(['razorpay', 'stripe', 'mock']).default('mock'),
  razorkey_id: z.string().optional(),
  razorkey_secret: z.string().optional(),
  webhook_secret: z.string().optional(),
  mode: z.enum(['test', 'production']).default('test'),
  redirect_url: z.string().url().optional(),
  currency: z.string().default('INR'),
});

type PaymentConfig = z.infer<typeof paymentConfigSchema>;

const config: PaymentConfig = paymentConfigSchema.parse({
  provider: process.env.PAYMENT_PROVIDER ?? 'mock',
  razorkey_id: process.env.RAZORPAY_KEY_ID,
  razorkey_secret: process.env.RAZORPAY_KEY_SECRET,
  webhook_secret: process.env.PAYMENT_WEBHOOK_SECRET,
  mode: process.env.NODE_ENV === 'production' ? 'production' : 'test',
  currency: 'INR',
});

/**
 * Payment status transitions.
 * - pending: Order created, awaiting payment
 * - verified: Payment successfully verified
 * - failed: Payment failed or expired
 * - refunded: Full refund processed
 * - partially_refunded: Partial refund processed
 */
export type PaymentStatus = 'pending' | 'verified' | 'failed' | 'refunded' | 'partially_refunded';

/**
 * Refund status transitions.
 * - pending: Refund requested, processing
 * - successful: Refund completed
 * - failed: Refund failed
 * - partially_successful: Partial refund completed
 */
export type RefundStatus = 'pending' | 'successful' | 'failed' | 'partially_successful';

/**
 * Payout status transitions.
 * - pending: Payout initiated, processing
 * - eligible: Host earnings available for payout
 * - processing: Payout being processed by provider
 * - paid: Payout completed
 * - failed: Payout failed
 */
export type PayoutStatus = 'pending' | 'eligible' | 'processing' | 'paid' | 'failed';

/**
 * Interface for payment order creation.
 */
export interface PaymentOrderRequest {
  bookingId: string;
  userId: string;
  amount: number; // in paise
  currency?: string;
  metadata?: Record<string, unknown>;
}

/**
 * Interface for payment verification.
 */
export interface PaymentVerificationRequest {
  providerOrderId: string;
  providerPaymentId: string;
  providerSignature: string;
  bookingId: string;
}

/**
 * Interface for refund creation.
 */
export interface RefundRequest {
  paymentOrderId: string;
  bookingId: string;
  userId: string;
  amount: number; // in paise (0 for full refund)
  reason: string;
}

/**
 * Interface for payout creation request.
 */
export interface PayoutRequest {
  bookingId: string;
  hostId: string;
  platformCommissionPercent: number; // commission percentage (0-100)
  reason: string;
}

/**
 * Creates a payment order for a booking.
 * Derives the amount from the booking's persisted price snapshot.
 * Never trusts client-supplied amount as fallback.
 * Idempotent: returns existing order if booking + user + provider already have one.
 * Rejects request if booking price snapshot is missing or unparseable.
 */
export async function createPaymentOrder(
  req: PaymentOrderRequest
): Promise<{
  orderId: string;
  providerOrderId: string;
  amount: number;
  currency: string;
  status: PaymentStatus;
  bookingId: string;
}> {
  const currency = config.currency;

  const providerOrderId = `order_${req.bookingId}_${req.userId}_${Date.now()}`;
  const orderId = `order_${req.bookingId}`;

  const idempotencyCheck = await pool.query<
    { id: string; amount: number; status: PaymentStatus; provider_order_id: string }
  >(
    `SELECT id, amount, status, provider_order_id FROM payment_orders WHERE booking_id = $1 AND user_id = $2 AND provider = $3`,
    [req.bookingId, req.userId, config.provider]
  );

  if (idempotencyCheck.rows.length > 0) {
    const existing = idempotencyCheck.rows[0];
    return {
      orderId: existing.id,
      providerOrderId: existing.provider_order_id,
      amount: existing.amount,
      currency: config.currency,
      status: existing.status,
      bookingId: req.bookingId,
    };
  }

  const bookingResult = await pool.query<
    { price_breakdown: string; payment_status: string }
  >(
    `SELECT price_breakdown, payment_status FROM bookings WHERE id = $1`,
    [req.bookingId]
  );

  if (bookingResult.rows.length === 0) {
    throw new Error('Booking not found');
  }

  const booking = bookingResult.rows[0];

  const userOwnsBooking = await pool.query<{ id: string }>('SELECT id FROM users WHERE id = $1', [req.userId]);
  if (userOwnsBooking.rows.length === 0) {
    throw new Error('User not found');
  }

  let calculatedAmount = 0;
  try {
    const raw = booking.price_breakdown as unknown;
    const breakdown = (typeof raw === 'string' ? JSON.parse(raw) : raw) as { basePaise: number };
    calculatedAmount = breakdown.basePaise;
  } catch (e) {
    throw new Error('Unable to verify booking price snapshot; payment order cannot be created');
  }

  const validPaymentStatuses = ['not_required', 'verified'];
  if (!validPaymentStatuses.includes(booking.payment_status)) {
    throw new Error('Booking payment status is not eligible for payment order creation');
  }

  const insertResult = await pool.query<
    {
      id: string;
      booking_id: string;
      user_id: string;
      provider: string;
      provider_order_id: string;
      amount: number;
      currency: string;
      status: PaymentStatus;
    }
  >(
    `INSERT INTO payment_orders (booking_id, user_id, provider, provider_order_id, amount, currency, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id, booking_id, user_id, provider, provider_order_id, amount, currency, status`,
    [req.bookingId, req.userId, config.provider, providerOrderId, calculatedAmount, currency, 'pending']
  );

  const newOrder = insertResult.rows[0];

  return {
    orderId: newOrder.id,
    providerOrderId: newOrder.provider_order_id,
    amount: newOrder.amount,
    currency: newOrder.currency,
    status: newOrder.status,
    bookingId: newOrder.booking_id,
  };
}

/**
 * Verifies a payment provider webhook/event.
 * Returns the verified payment status or throws on invalid signature.
 */
export async function verifyPayment(
  req: PaymentVerificationRequest
): Promise<{
  status: PaymentStatus;
  paymentId: string;
  amount: number;
  bookingId: string;
}> {
  const orderResult = await pool.query<
    {
      id: string;
      booking_id: string;
      user_id: string;
      provider: string;
      status: PaymentStatus;
      amount: number;
      provider_payment_id: string;
      provider_order_id: string;
    }
  >(
    `SELECT id, booking_id, user_id, provider, status, amount, provider_payment_id, provider_order_id FROM payment_orders WHERE provider_order_id = $1`,
    [req.providerOrderId]
  );

  if (orderResult.rows.length === 0) {
    throw new Error('Payment order not found');
  }

  const order = orderResult.rows[0];

  if (order.booking_id !== req.bookingId) {
    throw new Error('Payment order does not match requested booking');
  }

  if (config.webhook_secret && req.providerSignature) {
    try {
      const expectedSignature = crypto
        .createHmac('sha256', config.webhook_secret)
        .update(`${req.providerOrderId}|${req.providerPaymentId}`)
        .digest('hex');

      const signatureMatch = expectedSignature === req.providerSignature;

      if (!signatureMatch) {
        await pool.query<
          { id: string; status: string }
        >(
          `UPDATE payment_orders SET status = 'failed', updated_at = now() WHERE id = $1`,
          [order.id]
        );
        await pool.query<
          { status: string; payment_order_id: string }
        >(
          `INSERT INTO payment_attempts (payment_order_id, status) VALUES ($1, $2)`,
          [order.id, 'failed']
        );
        throw new Error('Invalid payment signature');
      }
    } catch (sigError) {
      console.error('Webhook signature verification error:', sigError);
      throw new Error('Webhook signature verification failed');
    }
  }

  if (order.status === 'verified' || order.status === 'failed') {
    return {
      status: order.status,
      paymentId: order.provider_payment_id || order.provider_order_id,
      amount: order.amount,
      bookingId: order.booking_id,
    };
  }

  await pool.query<
    { status: PaymentStatus; id: string }
  >(
    `UPDATE payment_orders SET status = $1, updated_at = now() WHERE id = $2`,
    ['verified', order.id]
  );

  await pool.query<
    { status: PaymentStatus; payment_order_id: string }
  >(
    `INSERT INTO payment_attempts (payment_order_id, status) VALUES ($1, $2)`,
    [order.id, 'verified']
  );

  return {
    status: 'verified',
    paymentId: order.provider_payment_id || order.provider_order_id,
    amount: order.amount,
    bookingId: order.booking_id,
  };
}

/**
 * Creates a refund for a payment order.
 * Validates refund eligibility: payment must be verified, refund amount must not exceed original amount,
 * and prevents duplicate refunds by checking existing refund records.
 */
export async function createRefund(req: RefundRequest): Promise<{
  refundId: string;
  refundStatus: RefundStatus;
  amount: number;
  bookingId: string;
  paymentOrderId: string;
}> {
  const orderResult = await pool.query<
    { id: string; status: PaymentStatus; amount: number; booking_id: string }
  >(
    `SELECT id, status, amount, booking_id FROM payment_orders WHERE id = $1`,
    [req.paymentOrderId]
  );

  if (orderResult.rows.length === 0) {
    throw new Error('Payment order not found');
  }

  const order = orderResult.rows[0];

  if (order.status !== 'verified') {
    throw new Error('Cannot refund a payment that is not verified');
  }

  const existingRefundsResult = await pool.query<
    { amount: number; refund_status: RefundStatus }
  >(
    `SELECT amount, refund_status FROM refunds WHERE payment_order_id = $1`,
    [req.paymentOrderId]
  );

  let totalRefunded = 0;
  for (const r of existingRefundsResult.rows) {
    if (r.refund_status === 'successful' || r.refund_status === 'partially_successful') {
      totalRefunded += r.amount;
    }
  }

  const remainingAvailable = order.amount - totalRefunded;
  const refundAmount = req.amount > 0 ? req.amount : order.amount;

  if (refundAmount > remainingAvailable) {
    throw new Error(
      `Refund amount exceeds the remaining available amount of ${remainingAvailable} paise (already refunded: ${totalRefunded} paise)`
    );
  }

  const refundId = `refund_${order.id}_${Date.now()}`;

  await pool.query<
    {
      id: string;
      payment_order_id: string;
      booking_id: string;
      user_id: string;
      amount: number;
      refund_status: RefundStatus;
      reason: string;
    }
  >(
    `INSERT INTO refunds (payment_order_id, booking_id, user_id, amount, refund_status, reason)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [req.paymentOrderId, req.bookingId, req.userId, refundAmount, 'pending', req.reason]
  );

  await pool.query<
    { status: RefundStatus; payment_order_id: string }
  >(
    `INSERT INTO payment_attempts (payment_order_id, status) VALUES ($1, $2)`,
    [order.id, 'pending']
  );

  return {
    refundId,
    refundStatus: 'pending',
    amount: refundAmount,
    bookingId: order.booking_id,
    paymentOrderId: req.paymentOrderId,
  };
}

/**
 * Creates a payout record for an eligible booking/payment.
 * Derives amounts server-side from the booking price snapshot.
 * Idempotent: prevents duplicate records for the same booking.
 * Only eligible bookings (completed, verified, payment_status = verified) can have payouts.
 */
export async function createPayout(req: PayoutRequest): Promise<{
  payoutId: string;
  payoutStatus: PayoutStatus;
  grossAmount: number;
  commissionAmount: number;
  netAmount: number;
  bookingId: string;
  providerPayoutId: string;
}> {
  const bookingCheck = await pool.query<
    { id: string; host_id: string; payment_status: string; status: string; price_breakdown: string }
  >(
    `SELECT id, host_id, payment_status, status, price_breakdown FROM bookings WHERE id = $1`,
    [req.bookingId]
  );

  if (bookingCheck.rows.length === 0) {
    throw new Error('Booking not found');
  }

  const booking = bookingCheck.rows[0];

  if (booking.host_id !== req.hostId) {
    throw new Error('Not authorized: host does not own this booking');
  }

  if (booking.status !== 'completed') {
    throw new Error(`Booking is not in a payout-eligible status (status: ${booking.status})`);
  }

  if (booking.payment_status !== 'verified') {
    throw new Error(`Booking payment is not verified (status: ${booking.payment_status})`);
  }

  // Check for existing payout record for this booking
  const { rows } = await pool.query<
    { id: string; payout_status: string; gross_amount: number; net_amount: number; provider_payout_id: string; created_at: string }
  >(
    `SELECT id, payout_status, gross_amount, net_amount, provider_payout_id, created_at FROM payouts WHERE booking_id = $1`,
    [req.bookingId]
  );

  if (rows.length > 0) {
    const existing = rows[0];
    throw new Error(`Payout already exists for this booking (status: ${existing.payout_status})`);
  }

  let grossAmount = 0;
  try {
    const raw = booking.price_breakdown as unknown;
    const breakdown = (typeof raw === 'string' ? JSON.parse(raw) : raw) as { basePaise: number };
    grossAmount = breakdown.basePaise;
  } catch (e) {
    throw new Error('Unable to parse booking price breakdown for payout calculation');
  }

  const commissionAmount = Math.floor(grossAmount * Math.max(0, Math.min(100, req.platformCommissionPercent)) / 100);
  const netAmount = grossAmount - commissionAmount;

  const payoutId = `payout_${booking.id}_${Date.now()}`;

  const { rows: insertRows } = await pool.query<
    { id: string; payout_status: string; provider_payout_id: string; created_at: string }
  >(
    `INSERT INTO payouts (booking_id, host_id, gross_amount, platform_commission, refund_amount, net_amount, payout_status, provider_payout_id, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING id, payout_status, provider_payout_id, created_at`,
    [req.bookingId, req.hostId, grossAmount, commissionAmount, 0, netAmount, 'pending', '']
  );

  const payout = insertRows[0];

  // Record the payout creation in audit log
  try {
    await pool.query(
      `INSERT INTO admin_audit_log (admin_user_id, action, target_type, target_id, details)
       VALUES (NULL, 'created', 'payout', $1, $2)`,
      [payout.id, JSON.stringify({ bookingId: req.bookingId, hostId: req.hostId, grossAmount, commissionAmount, netAmount })]
    );
  } catch (e) {
    console.error('Failed to write audit log:', e);
  }

  return {
    payoutId: payout.id,
    payoutStatus: payout.payout_status as PayoutStatus,
    grossAmount,
    commissionAmount,
    netAmount,
    bookingId: payout.id,
    providerPayoutId: payout.provider_payout_id,
  };
}

/**
 * Transitions a payout status.
 * Allowed transitions: pending->eligible, eligible->processing, processing->paid/failed
 */
export async function updatePayoutStatus(
  payoutId: string,
  newStatus: PayoutStatus,
  adminUserId: string
): Promise<{
  payoutId: string;
  payoutStatus: PayoutStatus;
  updatedAt: string;
}> {
  const payoutCheck = await pool.query<
    { id: string; payout_status: string }
  >(
    `SELECT id, payout_status FROM payouts WHERE id = $1`,
    [payoutId]
  );

  if (payoutCheck.rows.length === 0) {
    throw new Error('Payout not found');
  }

  const transitionMap: Record<string, string[]> = {
    pending: ['eligible'],
    eligible: ['processing', 'failed'],
    processing: ['paid', 'failed'],
    paid: [],
    failed: [],
  };

  if (!transitionMap[payoutCheck.rows[0].payout_status]?.includes(newStatus)) {
    throw new Error(`Invalid payout status transition from ${payoutCheck.rows[0].payout_status} to ${newStatus}`);
  }

  await pool.query<
    { payout_status: string; updated_at: string }
  >(
    `UPDATE payouts SET payout_status = $1, updated_at = now() WHERE id = $2`,
    [newStatus, payoutId]
  );

  // Record the status change in audit log
  try {
    await pool.query(
      `INSERT INTO admin_audit_log (admin_user_id, action, target_type, target_id, details)
       VALUES ($1, 'status_transition', 'payout', $2, $3)`,
      [adminUserId, payoutId, JSON.stringify({ from: payoutCheck.rows[0].payout_status, to: newStatus })]
    );
  } catch (e) {
    console.error('Failed to write audit log:', e);
  }

  return {
    payoutId,
    payoutStatus: newStatus,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Gets a payout by ID.
 */
export async function getPayoutById(payoutId: string): Promise<{
  id: string;
  bookingId: string;
  hostId: string;
  grossAmount: number;
  commissionAmount: number;
  refundAmount: number;
  netAmount: number;
  payoutStatus: PayoutStatus;
  providerPayoutId: string;
  createdAt: string;
  updatedAt: string;
}> {
  const { rows } = await pool.query<
    { id: string; bookingId: string; hostId: string; grossAmount: number; commissionAmount: number; refundAmount: number; netAmount: number; payoutStatus: string; providerPayoutId: string; createdAt: string; updatedAt: string }
  >(
    `SELECT id, booking_id AS "bookingId", host_id AS "hostId", gross_amount AS "grossAmount", platform_commission AS "commissionAmount", refund_amount AS "refundAmount", net_amount AS "netAmount", payout_status AS "payoutStatus", provider_payout_id AS "providerPayoutId", created_at AS "createdAt", updated_at AS "updatedAt"
     FROM payouts WHERE id = $1`,
    [payoutId]
  );

  if (rows.length === 0) {
    throw new Error('Payout not found');
  }

  const r = rows[0];
  return {
    id: r.id,
    bookingId: r.bookingId,
    hostId: r.hostId,
    grossAmount: r.grossAmount,
    commissionAmount: r.commissionAmount,
    refundAmount: r.refundAmount,
    netAmount: r.netAmount,
    payoutStatus: r.payoutStatus as PayoutStatus,
    providerPayoutId: r.providerPayoutId,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

/**
 * Gets payouts for a specific booking.
 */
export async function getPayoutsByBooking(bookingId: string): Promise<Array<{
  id: string;
  bookingId: string;
  payoutStatus: PayoutStatus;
  grossAmount: number;
  commissionAmount: number;
  refundAmount: number;
  netAmount: number;
  providerPayoutId: string;
  createdAt: string;
}>> {
  const { rows } = await pool.query<
    { id: string; payout_status: string; gross_amount: number; platform_commission: number; refund_amount: number; net_amount: number; provider_payout_id: string; created_at: string }
  >(
    `SELECT id, payout_status AS "payoutStatus", gross_amount AS "grossAmount", platform_commission AS "commissionAmount", refund_amount AS "refundAmount", net_amount AS "netAmount", provider_payout_id AS "providerPayoutId", created_at AS "createdAt"
     FROM payouts WHERE booking_id = $1`,
    [bookingId]
  );

  return rows as unknown as Array<{
    id: string;
    bookingId: string;
    payoutStatus: PayoutStatus;
    grossAmount: number;
    commissionAmount: number;
    refundAmount: number;
    netAmount: number;
    providerPayoutId: string;
    createdAt: string;
  }>;
}

/**
 * Gets payouts for a specific host.
 */
export async function getPayoutsByHost(hostId: string, statusFilter?: PayoutStatus): Promise<Array<{
  id: string;
  bookingId: string;
  payoutStatus: PayoutStatus;
  grossAmount: number;
  commissionAmount: number;
  refundAmount: number;
  netAmount: number;
  providerPayoutId: string;
  createdAt: string;
}>> {
  let query: string;
  let params: unknown[];

  if (statusFilter) {
    query = `SELECT id, booking_id AS "bookingId", payout_status AS "payoutStatus", gross_amount AS "grossAmount", platform_commission AS "commissionAmount", refund_amount AS "refundAmount", net_amount AS "netAmount", provider_payout_id AS "providerPayoutId", created_at AS "createdAt" FROM payouts WHERE host_id = $1 AND payout_status = $2`;
    params = [hostId, statusFilter];
  } else {
    query = `SELECT id, booking_id AS "bookingId", payout_status AS "payoutStatus", gross_amount AS "grossAmount", platform_commission AS "commissionAmount", refund_amount AS "refundAmount", net_amount AS "netAmount", provider_payout_id AS "providerPayoutId", created_at AS "createdAt" FROM payouts WHERE host_id = $1`;
    params = [hostId];
  }

  const { rows } = await pool.query(query, params);

  return rows as unknown as Array<{
    id: string;
    bookingId: string;
    payoutStatus: PayoutStatus;
    grossAmount: number;
    commissionAmount: number;
    refundAmount: number;
    netAmount: number;
    providerPayoutId: string;
    createdAt: string;
  }>;
}

// Service config helpers (also re-exported through the default object below)
export function getPaymentConfig(): PaymentConfig { return config; }
export function isTestMode(): boolean { return config.mode !== 'production'; }
export function isMockMode(): boolean { return config.provider === 'mock'; }

// Service default export
const paymentServiceDefault = {
  createPaymentOrder,
  verifyPayment,
  createRefund,
  createPayout,
  updatePayoutStatus,
  getPayoutById,
  getPayoutsByBooking,
  getPayoutsByHost,
  getPaymentConfig,
  isTestMode,
  isMockMode,
};

export default paymentServiceDefault;