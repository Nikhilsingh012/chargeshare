import { z } from 'zod';

export const pricingConfig = z.object({
  pricingModel: z.enum(['per_kwh', 'per_hour', 'fixed', 'free']),
  pricePerKwhPaise: z.number().int().nonnegative().nullable(),
  pricePerHourPaise: z.number().int().nonnegative().nullable(),
  fixedFeePaise: z.number().int().nonnegative().nullable(),
  hostServiceFeePercent: z.number().nonnegative().max(100).default(0),
  platformCommissionPercent: z.number().nonnegative().max(100).default(0),
  taxPercent: z.number().nonnegative().max(100).default(0),
  durationMinutes: z.number().int().positive(),
  estimatedKwh: z.number().nonnegative().optional(),
}).strict();

export type PricingBreakdown = {
  currency: 'INR';
  basePaise: number;
  hostServiceFeePaise: number;
  platformFeePaise: number;
  taxPaise: number;
  totalDriverCostPaise: number;
  estimatedHostEarningsPaise: number;
  durationMinutes: number;
  estimatedKwh?: number;
};

const percentage = (amount: number, rate: number) => Math.round((amount * rate) / 100);

export const calculatePrice = (input: z.input<typeof pricingConfig>): PricingBreakdown => {
  const data = pricingConfig.parse(input);
  let basePaise: number;
  if (data.pricingModel === 'free') basePaise = 0;
  else if (data.pricingModel === 'per_kwh') {
    if (data.pricePerKwhPaise === null || data.estimatedKwh === undefined) throw new Error('An energy estimate and per-kWh price are required.');
    basePaise = Math.round(data.pricePerKwhPaise * data.estimatedKwh);
  } else if (data.pricingModel === 'per_hour') {
    if (data.pricePerHourPaise === null) throw new Error('A per-hour price is required.');
    basePaise = Math.ceil(data.durationMinutes / 60) * data.pricePerHourPaise;
  } else {
    if (data.fixedFeePaise === null) throw new Error('A fixed session fee is required.');
    basePaise = data.fixedFeePaise;
  }
  const hostServiceFeePaise = percentage(basePaise, data.hostServiceFeePercent);
  const platformFeePaise = percentage(basePaise, data.platformCommissionPercent);
  const taxPaise = percentage(basePaise + hostServiceFeePaise + platformFeePaise, data.taxPercent);
  return {
    currency: 'INR',
    basePaise,
    hostServiceFeePaise,
    platformFeePaise,
    taxPaise,
    totalDriverCostPaise: basePaise + hostServiceFeePaise + platformFeePaise + taxPaise,
    estimatedHostEarningsPaise: basePaise + hostServiceFeePaise - platformFeePaise,
    durationMinutes: data.durationMinutes,
    ...(data.estimatedKwh === undefined ? {} : { estimatedKwh: data.estimatedKwh }),
  };
};
