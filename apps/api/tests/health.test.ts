import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { app } from '../src/app.js';
import { pool } from '../src/db/pool.js';

describe('health check', () => {
  afterEach(() => vi.restoreAllMocks());

  it('reports the API as healthy', async () => {
    vi.spyOn(pool, 'query').mockResolvedValueOnce({ rows: [{ database: 'ev_station' }] } as never);
    const response = await request(app).get('/health');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ connected: true, database: 'ev_station' });
  });
});