import { describe, expect, it } from 'vitest';
import { calculatePrice } from '../src/pricing.js';

describe('pricing engine', () => {
  it('calculates per-kWh pricing with integer paise rounding', () => {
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

  it('rounds per-hour sessions up to a full billed hour', () => {
    expect(calculatePrice({
      pricingModel: 'per_hour',
      pricePerKwhPaise: null,
      pricePerHourPaise: 1000,
      fixedFeePaise: null,
      durationMinutes: 61,
    }).basePaise).toBe(2000);
  });

  it('rejects missing configured pricing', () => {
    expect(() => calculatePrice({
      pricingModel: 'per_kwh',
      pricePerKwhPaise: null,
      pricePerHourPaise: null,
      fixedFeePaise: null,
      durationMinutes: 30,
    })).toThrow();
  });
});
