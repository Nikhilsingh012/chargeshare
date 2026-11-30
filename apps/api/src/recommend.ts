import { checkCompatibility, type VehicleLimits } from './compatibility.js';

/** Pure ranking for route/nearby recommendations. No network, no invented data. */

export type RecommendationCandidate = {
  id: string;
  title: string;
  latitude: number;
  longitude: number;
  connectorType: string;
  chargingType: 'AC' | 'DC';
  powerKw: number;
  pricePerKwhPaise: number | null;
  distanceKm: number;
};

export type RankedCandidate = RecommendationCandidate & {
  compatible: boolean;
  score: number;
  reasons: string[];
};

/**
 * Rank candidates: compatible first, then cheaper, then higher power, then closer.
 * Score is a higher-is-better heuristic; ties break deterministically.
 */
export function rankRecommendations(
  candidates: RecommendationCandidate[],
  vehicle?: VehicleLimits,
): RankedCandidate[] {
  const ranked = candidates.map((c) => {
    const reasons: string[] = [];
    let compatible = true;
    if (vehicle && (vehicle.connectorTypes?.length ?? 0) > 0) {
      const verdict = checkCompatibility(vehicle, {
        connectorType: c.connectorType,
        chargingType: c.chargingType,
        powerKw: c.powerKw,
      });
      compatible = verdict.compatible;
      if (compatible) reasons.push(`Compatible at ${verdict.effectivePowerKw} kW`);
      else reasons.push('Connector not compatible with your vehicle');
    }
    const price = c.pricePerKwhPaise ?? 0;
    if (price === 0) reasons.push('Free to charge');
    else reasons.push(`₹${(price / 100).toFixed(2)}/kWh`);
    if (c.distanceKm <= 2) reasons.push('Very close by');

    // Higher score is better. Compatibility dominates, then price, then power, then proximity.
    const score =
      (compatible ? 100000 : 0) +
      Math.max(0, 100000 - price) +
      c.powerKw * 10 -
      c.distanceKm * 10;

    return { ...c, compatible, score: Math.round(score * 100) / 100, reasons };
  });

  return ranked.sort((a, b) => b.score - a.score || a.distanceKm - b.distanceKm);
}