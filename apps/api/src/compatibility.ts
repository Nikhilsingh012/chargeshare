import { z } from 'zod';

/**
 * Vehicle <-> charger compatibility and charging estimation.
 * Pure functions only: no database, no network. All results are estimates.
 */

export type ChargingType = 'AC' | 'DC';

/** Canonical connector families. */
export type ConnectorFamily = 'type2' | 'type1' | 'ccs2' | 'ccs1' | 'chademo' | 'tesla' | 'gbt';

const CONNECTOR_ALIASES: Record<string, ConnectorFamily> = {
  type2: 'type2',
  'type 2': 'type2',
  tesla: 'tesla',
  tesla_type2: 'tesla',
  ccs2: 'ccs2',
  'ccs 2': 'ccs2',
  ccs: 'ccs2',
  ccs1: 'ccs1',
  'ccs 1': 'ccs1',
  chademo: 'chademo',
  gbt: 'gbt',
  'gb/t': 'gbt',
  type1: 'type1',
  'type 1': 'type1',
};

/** Reduce a free-form connector string to a canonical family (or null). */
export function normalizeConnector(value: string): ConnectorFamily | null {
  const key = value.trim().toLowerCase();
  return CONNECTOR_ALIASES[key] ?? null;
}

/** A charger is connector-compatible when the vehicle lists the same family. */
export function isConnectorCompatible(vehicleConnectors: string[], chargerConnector: string): boolean {
  const charger = normalizeConnector(chargerConnector);
  if (!charger) return false;
  return vehicleConnectors.some((connector) => normalizeConnector(connector) === charger);
}

export type VehicleLimits = {
  batteryKwh?: number | null;
  connectorTypes?: string[];
  maxAcPowerKw?: number | null;
  maxDcPowerKw?: number | null;
  maxChargingRateKw?: number | null;
};

/** Effective power = min(charger, vehicle AC/DC limit, vehicle global limit). */
export function effectivePowerKw(
  chargerPowerKw: number,
  chargingType: ChargingType,
  vehicle?: VehicleLimits,
): number {
  let power = Math.max(0, chargerPowerKw);
  if (vehicle) {
    const typeLimit = chargingType === 'AC' ? vehicle.maxAcPowerKw : vehicle.maxDcPowerKw;
    if (typeof typeLimit === 'number' && typeLimit > 0) power = Math.min(power, typeLimit);
    if (typeof vehicle.maxChargingRateKw === 'number' && vehicle.maxChargingRateKw > 0) {
      power = Math.min(power, vehicle.maxChargingRateKw);
    }
  }
  return Math.round(power * 100) / 100;
}

/** Full compatibility verdict for a vehicle against a charger. */
export function checkCompatibility(
  vehicle: VehicleLimits,
  charger: { connectorType: string; chargingType: ChargingType; powerKw: number },
): { compatible: boolean; reason: string; effectivePowerKw: number } {
  const connectors = vehicle.connectorTypes ?? [];
  if (connectors.length === 0) {
    return { compatible: false, reason: 'Vehicle has no connector types recorded.', effectivePowerKw: 0 };
  }
  if (!isConnectorCompatible(connectors, charger.connectorType)) {
    return { compatible: false, reason: 'Connector type does not match the vehicle.', effectivePowerKw: 0 };
  }
  const power = effectivePowerKw(charger.powerKw, charger.chargingType, vehicle);
  if (power <= 0) {
    return { compatible: false, reason: 'Vehicle or charger power limit is zero.', effectivePowerKw: 0 };
  }
  return { compatible: true, reason: 'Compatible', effectivePowerKw: power };
}

export const chargingInput = z.object({
  currentPercent: z.number().min(0).max(100),
  targetPercent: z.number().min(0).max(100),
  batteryKwh: z.number().positive().max(200),
  chargerPowerKw: z.number().positive().max(1000),
  chargingType: z.enum(['AC', 'DC']).default('AC'),
  pricePerKwhPaise: z.number().int().nonnegative().default(0),
  lossPercent: z.number().min(0).max(50).default(10),
});

export type ChargingInput = z.infer<typeof chargingInput>;

export type ChargingEstimate = {
  energyKwh: number;
  energyWithLossesKwh: number;
  durationMinutes: number;
  effectivePowerKw: number;
  costPaise: number;
  isEstimate: true;
};

/**
 * Estimate energy, duration and cost. Accounts for charging losses and the
 * effective power limit. Returns null when the target is below the current
 * level (nothing to charge).
 */
export function estimateCharging(input: z.input<typeof chargingInput>, vehicle?: VehicleLimits): ChargingEstimate | null {
  const data = chargingInput.parse(input);
  if (data.targetPercent <= data.currentPercent) return null;

  const addedPercent = data.targetPercent - data.currentPercent;
  const energyKwh = (data.batteryKwh * addedPercent) / 100;
  const lossFactor = 1 + data.lossPercent / 100;
  const energyWithLossesKwh = energyKwh * lossFactor;

  const power = effectivePowerKw(data.chargerPowerKw, data.chargingType, vehicle);
  const effective = power > 0 ? power : data.chargerPowerKw;
  const durationMinutes = Math.round((energyWithLossesKwh / effective) * 60);
  const costPaise = Math.round(energyWithLossesKwh * data.pricePerKwhPaise);

  return {
    energyKwh: Math.round(energyKwh * 1000) / 1000,
    energyWithLossesKwh: Math.round(energyWithLossesKwh * 1000) / 1000,
    durationMinutes,
    effectivePowerKw: effective,
    costPaise,
    isEstimate: true,
  };
}