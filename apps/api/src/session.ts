import { z } from 'zod';

/** Pure helpers for the manual charging-session lifecycle (Phase 4). */

/** A 6-digit numeric check-in PIN as a zero-padded string. */
export function generateCheckInPin(randomInt: (max: number) => number): string {
  return String(randomInt(1_000_000)).padStart(6, '0');
}

/** Check-in is allowed from 30 minutes before the start until the booking ends. */
export function isWithinCheckInWindow(startsAt: Date, endsAt: Date, now: Date = new Date()): boolean {
  const opensAt = startsAt.getTime() - 30 * 60_000;
  return now.getTime() >= opensAt && now.getTime() <= endsAt.getTime();
}

export const sessionCompletionInput = z.object({
  energyKwh: z.number().positive().max(500),
});

export type SessionCompletionInput = z.infer<typeof sessionCompletionInput>;

/**
 * Final session cost from the booking's pricing model.
 * per_kwh -> energy * price; per_hour -> billed hours; fixed -> fixed fee; free -> 0.
 * Returns integer paise.
 */
export function computeSessionCost(
  pricingModel: 'per_kwh' | 'per_hour' | 'fixed' | 'free',
  energyKwh: number,
  params: { pricePerKwhPaise?: number | null; pricePerHourPaise?: number | null; fixedFeePaise?: number | null; durationMinutes?: number },
): number {
  switch (pricingModel) {
    case 'free':
      return 0;
    case 'per_kwh':
      return Math.round((params.pricePerKwhPaise ?? 0) * energyKwh);
    case 'per_hour': {
      const minutes = params.durationMinutes ?? 0;
      return Math.ceil(minutes / 60) * (params.pricePerHourPaise ?? 0);
    }
    case 'fixed':
      return params.fixedFeePaise ?? 0;
    default:
      return 0;
  }
}