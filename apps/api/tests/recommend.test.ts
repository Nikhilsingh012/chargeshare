import { describe, expect, it } from 'vitest';
import { rankRecommendations, type RecommendationCandidate } from '../src/recommend.js';

const base: RecommendationCandidate = {
  id: 'a', title: 'A', latitude: 0, longitude: 0, connectorType: 'Type 2',
  chargingType: 'AC', powerKw: 7.4, pricePerKwhPaise: 1000, distanceKm: 5,
};

describe('recommendation ranking', () => {
  it('puts compatible chargers ahead of incompatible ones', () => {
    const incompatible = { ...base, id: 'b', connectorType: 'CCS2', chargingType: 'DC' as const, powerKw: 50, pricePerKwhPaise: 500, distanceKm: 1 };
    const ranked = rankRecommendations([incompatible, base], { connectorTypes: ['Type 2'] });
    expect(ranked[0].id).toBe('a');
    expect(ranked[0].compatible).toBe(true);
    expect(ranked[1].compatible).toBe(false);
  });

  it('prefers cheaper, then closer, among compatible chargers', () => {
    const cheaper = { ...base, id: 'cheap', pricePerKwhPaise: 800 };
    const closer = { ...base, id: 'close', distanceKm: 1 };
    const ranked = rankRecommendations([base, cheaper, closer]);
    expect(ranked[0].id).toBe('cheap');
  });

  it('always returns a reason list', () => {
    const ranked = rankRecommendations([base]);
    expect(ranked[0].reasons.length).toBeGreaterThan(0);
  });
});