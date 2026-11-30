import { describe, expect, it } from 'vitest';
import {
  checkCompatibility,
  effectivePowerKw,
  estimateCharging,
  isConnectorCompatible,
  normalizeConnector,
} from '../src/compatibility.js';

describe('connector normalization', () => {
  it('maps common aliases to canonical families', () => {
    expect(normalizeConnector('Type 2')).toBe('type2');
    expect(normalizeConnector('CCS2')).toBe('ccs2');
    expect(normalizeConnector('ccs')).toBe('ccs2');
    expect(normalizeConnector('GB/T')).toBe('gbt');
    expect(normalizeConnector('unknown')).toBeNull();
  });

  it('checks compatibility by family', () => {
    expect(isConnectorCompatible(['Type 2', 'CCS2'], 'CCS')).toBe(true);
    expect(isConnectorCompatible(['Type 2'], 'CHAdeMO')).toBe(false);
  });
});

describe('effective power', () => {
  it('is limited by the vehicle AC/DC cap', () => {
    expect(effectivePowerKw(22, 'AC', { maxAcPowerKw: 7.4 })).toBe(7.4);
    expect(effectivePowerKw(150, 'DC', { maxDcPowerKw: 50 })).toBe(50);
  });

  it('is limited by the global vehicle charging rate', () => {
    expect(effectivePowerKw(150, 'DC', { maxDcPowerKw: 120, maxChargingRateKw: 90 })).toBe(90);
  });

  it('falls back to charger power without vehicle limits', () => {
    expect(effectivePowerKw(11, 'AC')).toBe(11);
  });
});

describe('compatibility verdict', () => {
  it('rejects mismatched connectors', () => {
    const result = checkCompatibility(
      { connectorTypes: ['Type 2'] },
      { connectorType: 'CCS2', chargingType: 'DC', powerKw: 50 },
    );
    expect(result.compatible).toBe(false);
  });

  it('accepts a matching vehicle and reports effective power', () => {
    const result = checkCompatibility(
      { connectorTypes: ['CCS2'], maxDcPowerKw: 50 },
      { connectorType: 'CCS2', chargingType: 'DC', powerKw: 150 },
    );
    expect(result.compatible).toBe(true);
    expect(result.effectivePowerKw).toBe(50);
  });
});

describe('charging estimate', () => {
  it('computes energy, duration and cost with losses', () => {
    const estimate = estimateCharging({
      currentPercent: 20,
      targetPercent: 80,
      batteryKwh: 50,
      chargerPowerKw: 7.4,
      pricePerKwhPaise: 1000,
      lossPercent: 10,
    });
    expect(estimate).not.toBeNull();
    // 50 kWh * 60% = 30 kWh added; +10% losses = 33 kWh.
    expect(estimate!.energyKwh).toBe(30);
    expect(estimate!.energyWithLossesKwh).toBe(33);
    expect(estimate!.costPaise).toBe(33000);
    expect(estimate!.isEstimate).toBe(true);
  });

  it('returns null when the target is not above the current level', () => {
    expect(estimateCharging({
      currentPercent: 80,
      targetPercent: 80,
      batteryKwh: 50,
      chargerPowerKw: 7.4,
    })).toBeNull();
  });

  it('respects the vehicle power cap in duration', () => {
    const estimate = estimateCharging(
      { currentPercent: 0, targetPercent: 100, batteryKwh: 40, chargerPowerKw: 150, chargingType: 'DC', lossPercent: 0 },
      { maxDcPowerKw: 50 },
    );
    // 40 kWh at 50 kW = 0.8 h = 48 minutes.
    expect(estimate!.durationMinutes).toBe(48);
    expect(estimate!.effectivePowerKw).toBe(50);
  });
});