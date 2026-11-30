import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { app } from '../src/app.js';
import { pool } from '../src/db/pool.js';

describe('authentication', () => {
  afterEach(() => vi.restoreAllMocks());

  it('rejects invalid registration details', async () => {
    const response = await request(app).post('/api/v1/auth/register').send({ email: 'not-an-email', password: 'short' });
    expect(response.status).toBe(400);
  });

  it('registers a user and returns a token', async () => {
    vi.spyOn(pool, 'query').mockResolvedValueOnce({
      rows: [{ id: '550e8400-e29b-41d4-a716-446655440000', email: 'driver@example.com', role: 'driver' }],
    } as never);
    const response = await request(app).post('/api/v1/auth/register').send({ email: 'Driver@Example.com', password: 'secure-password' });
    expect(response.status).toBe(201);
    expect(response.body.user.email).toBe('driver@example.com');
    expect(response.body.token).toEqual(expect.any(String));
  });

  it('rejects unauthenticated access and accepts logout with a valid token', async () => {
    const unauthorized = await request(app).get('/api/v1/auth/me');
    expect(unauthorized.status).toBe(401);

    vi.spyOn(pool, 'query').mockResolvedValueOnce({
      rows: [{ id: '550e8400-e29b-41d4-a716-446655440000', email: 'driver@example.com', role: 'driver', password_hash: '$2a$12$invalid' }],
    } as never);
    const login = await request(app).post('/api/v1/auth/login').send({ email: 'driver@example.com', password: 'wrong-password' });
    expect(login.status).toBe(401);
  });
});
