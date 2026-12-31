import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  DATABASE_URL: z.string().min(1),
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  OTP_HMAC_SECRET: z.string().min(32),
  NID_HMAC_SECRET: z.string().min(32),
  NID_AES_KEY: z.string().length(64),
  SMS_API_URL: z.string().url(),
  SMS_API_KEY: z.string().min(1),
  SMS_SENDER_ID: z.string().min(1),
});

export const env = envSchema.parse(process.env);
