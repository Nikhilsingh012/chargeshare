import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

dotenv.config({ path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../.env'), quiet: true });

const environment = process.env.NODE_ENV === 'test'
  ? { ...process.env, DATABASE_URL: process.env.DATABASE_URL ?? 'postgres://test', JWT_SECRET: process.env.JWT_SECRET ?? 'test-secret-that-is-at-least-32-characters' }
  : process.env;

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().positive().default(Number(process.env.PORT) || 4000),
  WEB_ORIGIN: z.string().url().default('http://localhost:5173'),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32),
  VITE_MAP_PROVIDER: z.enum(['openstreetmap', 'google']).default('openstreetmap'),
  VITE_MAP_TOKEN: z.string().optional(),
  webhook_secret: z.string().optional(),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USERNAME: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_FROM: z.string().optional(),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_REDIRECT_URI: z.string().optional(),
});

export const config = schema.parse(environment);