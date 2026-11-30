import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { app } from '../src/app.js';
import { createToken } from '../src/auth.js';
import { pool } from '../src/db/pool.js';

const admin = { id: '550e8400-e29b-41d4-a716-446655440001', email: 'admin@example.com', role: 'admin' as const };
const driver = { id: '550e8400-e29b-41d4-a716-446655440002', email: 'driver@example.com', role: 'driver' as const };

describe('admin authorization', () => {
  afterEach(() => vi.restoreAllMocks());

  it('rejects non-admin users with 403', async () => {
    const response = await request(app)
      .get('/api/v1/admin/users')
      .set('authorization', `Bearer ${createToken(driver)}`);
    expect(response.status).toBe(403);
  });

  it('requires authentication', async () => {
    const response = await request(app).get('/api/v1/admin/users');
    expect(response.status).toBe(401);
  });

  it('allows admin users', async () => {
    vi.spyOn(pool, 'query').mockResolvedValueOnce({ rows: [] } as never);
    const response = await request(app)
      .get('/api/v1/admin/users')
      .set('authorization', `Bearer ${createToken(admin)}`);
    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty('users');
  });

  it('validates commission bounds on settings update', async () => {
    const response = await request(app)
      .put('/api/v1/admin/settings')
      .set('authorization', `Bearer ${createToken(admin)}`)
      .send({ platformCommissionPercent: 150 });
    expect(response.status).toBe(400);
  });
});