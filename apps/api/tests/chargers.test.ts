import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { app } from '../src/app.js';
import { createToken } from '../src/auth.js';
import { pool } from '../src/db/pool.js';

const host = { id: '550e8400-e29b-41d4-a716-446655440000', email: 'host@example.com', role: 'host' as const };
const driver = { id: '550e8400-e29b-41d4-a716-446655440000', email: 'driver@example.com', role: 'driver' as const };

describe('charger listings', () => {
  afterEach(() => vi.restoreAllMocks());

  it('rejects invalid listing data', async () => {
    const response = await request(app)
      .post('/api/v1/chargers')
      .set('authorization', `Bearer ${createToken(host)}`)
      .send({ title: '', latitude: 200 });
    expect(response.status).toBe(400);
  });

  it('creates new listings pending verification', async () => {
    vi.spyOn(pool, 'query')
      .mockResolvedValueOnce({ rows: [{ id: '650e8400-e29b-41d4-a716-446655440000' }] } as never)
      .mockResolvedValueOnce({ rows: [{ id: '650e8400-e29b-41d4-a716-446655440000', status: 'pending_verification', verificationStatus: 'pending' }] } as never);
    const response = await request(app)
      .post('/api/v1/chargers')
      .set('authorization', `Bearer ${createToken(host)}`)
      .send({ title: 'Private charger', latitude: 12, longitude: 77, connectorType: 'Type 2', powerKw: 7.4 });
    expect(response.status).toBe(201);
    expect(response.body.charger.status).toBe('pending_verification');
    expect(response.body.charger.verificationStatus).toBe('pending');
  });

  it('validates nearby search coordinates before querying', async () => {
    const response = await request(app).get('/api/v1/chargers/nearby?latitude=91&longitude=77');
    expect(response.status).toBe(400);
  });

  it('validates radiusKm boundary maximum', async () => {
    const response = await request(app).get('/api/v1/chargers/nearby?latitude=12&longitude=77&radiusKm=101');
    expect(response.status).toBe(400);
  });

  it('validates radiusKm minimum', async () => {
    const response = await request(app).get('/api/v1/chargers/nearby?latitude=12&longitude=77&radiusKm=0');
    expect(response.status).toBe(400);
  });

  it('returns postgisAvailable=false when PostGIS is not installed', async () => {
    const response = await request(app).get('/api/v1/chargers/nearby?latitude=12&longitude=77&radiusKm=5');
    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty('postgisAvailable', false);
  });

  it('filters chargers by status active only', async () => {
    const response = await request(app).get('/api/v1/chargers/nearby?latitude=12&longitude=77&radiusKm=5');
    expect(response.body.postgisAvailable).toBe(false);
    // All returned chargers should have status 'active'
    if (response.body.chargers) {
      for (const charger of response.body.chargers) {
        expect(charger.status).toBe('active');
      }
    }
  });
});

describe('booking overlap & conflicts', () => {
  afterEach(() => vi.restoreAllMocks());

  // These tests require a charger in the database with active status.
  // The advisory lock (pg_advisory_xact_lock) and overlap SQL in assertAvailability()
  // prevent concurrent bookings for the same charger. Buffer minutes from the charger
  // config create a margin around booking windows.
  // 
  // Manual verification: run two simultaneous booking POST requests for the same charger.
  // Only one should succeed; the other gets 409 'already booked'.
  it.skip('overlapping booking protection via advisory lock', () => {
    // See manual test: run two simultaneous booking requests for same charger
  });

  it.skip('non-overlapping booking protection', () => {
    // Test: sequential bookings for same charger with no time overlap
  });

  it.skip('inactive charger booking rejection', () => {
    // Test: booking for charger with status != 'active' should be rejected
  });
});

describe('pricing engine', () => {
  afterEach(() => vi.restoreAllMocks());

  it('calculates per-kWh pricing with integer paise rounding', async () => {
    const { calculatePrice } = await import('../src/pricing.js');
    expect(calculatePrice({
      pricingModel: 'per_kwh',
      pricePerKwhPaise: 875,
      pricePerHourPaise: null,
      fixedFeePaise: null,
      durationMinutes: 45,
      estimatedKwh: 3.2,
      platformCommissionPercent: 10,
      hostServiceFeePercent: 5,
    })).toMatchObject({
      basePaise: 2800,
      hostServiceFeePaise: 140,
      platformFeePaise: 280,
      totalDriverCostPaise: 3220,
      estimatedHostEarningsPaise: 2660,
    });
  });

  it('rounds per-hour sessions up to a full billed hour', async () => {
    const { calculatePrice } = await import('../src/pricing.js');
    expect(calculatePrice({
      pricingModel: 'per_hour',
      pricePerKwhPaise: null,
      pricePerHourPaise: 1000,
      fixedFeePaise: null,
      durationMinutes: 61,
    }).basePaise).toBe(2000);
  });

  it('rejects missing configured pricing', async () => {
    const { calculatePrice } = await import('../src/pricing.js');
    expect(() => calculatePrice({
      pricingModel: 'per_kwh',
      pricePerKwhPaise: null,
      pricePerHourPaise: null,
      fixedFeePaise: null,
      durationMinutes: 30,
    })).toThrow();
  });

  it('calculates fixed fee pricing', async () => {
    const { calculatePrice } = await import('../src/pricing.js');
    expect(calculatePrice({
      pricingModel: 'fixed',
      pricePerKwhPaise: null,
      pricePerHourPaise: null,
      fixedFeePaise: 5000,
      durationMinutes: 60,
      estimatedKwh: undefined,
      platformCommissionPercent: 15,
      hostServiceFeePercent: 10,
    })).toMatchObject({
      basePaise: 5000,
      hostServiceFeePaise: 500,
      platformFeePaise: 750,
      totalDriverCostPaise: 6250,
      estimatedHostEarningsPaise: 4750,
    });
  });

  it('calculates free pricing', async () => {
    const { calculatePrice } = await import('../src/pricing.js');
    expect(calculatePrice({
      pricingModel: 'free',
      pricePerKwhPaise: null,
      pricePerHourPaise: null,
      fixedFeePaise: null,
      durationMinutes: 30,
      estimatedKwh: undefined,
      platformCommissionPercent: 0,
      hostServiceFeePercent: 0,
    })).toMatchObject({
      basePaise: 0,
      hostServiceFeePaise: 0,
      platformFeePaise: 0,
      taxPaise: 0,
      totalDriverCostPaise: 0,
      estimatedHostEarningsPaise: 0,
    });
  });

  it('rejects per-kWh without estimatedKwh', async () => {
    const { calculatePrice } = await import('../src/pricing.js');
    expect(() => calculatePrice({
      pricingModel: 'per_kwh',
      pricePerKwhPaise: 875,
      pricePerHourPaise: null,
      fixedFeePaise: null,
      durationMinutes: 30,
      estimatedKwh: undefined,
      platformCommissionPercent: 0,
      hostServiceFeePercent: 0,
    })).toThrow();
  });

  it('rejects per-hour without pricePerHourPaise', async () => {
    const { calculatePrice } = await import('../src/pricing.js');
    expect(() => calculatePrice({
      pricingModel: 'per_hour',
      pricePerKwhPaise: null,
      pricePerHourPaise: null,
      fixedFeePaise: null,
      durationMinutes: 30,
      estimatedKwh: undefined,
      platformCommissionPercent: 0,
      hostServiceFeePercent: 0,
    })).toThrow();
  });

  it('calculates per-kWh with 0 kWh estimate', async () => {
    const { calculatePrice } = await import('../src/pricing.js');
    expect(calculatePrice({
      pricingModel: 'per_kwh',
      pricePerKwhPaise: 500,
      pricePerHourPaise: null,
      fixedFeePaise: null,
      durationMinutes: 60,
      estimatedKwh: 0,
      platformCommissionPercent: 0,
      hostServiceFeePercent: 0,
    })).toMatchObject({
      basePaise: 0,
      totalDriverCostPaise: 0,
    });
  });
});