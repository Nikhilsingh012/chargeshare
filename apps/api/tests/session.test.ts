import { describe, expect, it } from 'vitest';
import { computeSessionCost, generateCheckInPin, isWithinCheckInWindow } from '../src/session.js';

describe('check-in PIN', () => {
  it('is a zero-padded 6-digit string', () => {
    expect(generateCheckInPin(() => 42)).toBe('000042');
    expect(generateCheckInPin(() => 999999)).toBe('999999');
  });
});

describe('check-in window', () => {
  const starts = new Date('2026-01-01T10:00:00Z');
  const ends = new Date('2026-01-01T12:00:00Z');

  it('opens 30 minutes before the start', () => {
    expect(isWithinCheckInWindow(starts, ends, new Date('2026-01-01T09:30:00Z'))).toBe(true);
    expect(isWithinCheckInWindow(starts, ends, new Date('2026-01-01T09:29:00Z'))).toBe(false);
  });

  it('closes at the booking end', () => {
    expect(isWithinCheckInWindow(starts, ends, new Date('2026-01-01T12:00:00Z'))).toBe(true);
    expect(isWithinCheckInWindow(starts, ends, new Date('2026-01-01T12:01:00Z'))).toBe(false);
  });
});

describe('session cost', () => {
  it('computes per-kWh cost from energy', () => {
    expect(computeSessionCost('per_kwh', 10, { pricePerKwhPaise: 875 })).toBe(8750);
  });

  it('bills per-hour sessions in full hours', () => {
    expect(computeSessionCost('per_hour', 5, { pricePerHourPaise: 1000, durationMinutes: 61 })).toBe(2000);
  });

  it('uses the fixed fee and zero for free sessions', () => {
    expect(computeSessionCost('fixed', 5, { fixedFeePaise: 5000 })).toBe(5000);
    expect(computeSessionCost('free', 5, {})).toBe(0);
  });
});