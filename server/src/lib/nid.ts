import crypto from 'node:crypto';
import { env } from '../config.js';

export function hmacNid(nidNumber: string): string {
  const normalized = nidNumber.replace(/\D/g, '');
  return crypto
    .createHmac('sha256', env.NID_HMAC_SECRET)
    .update(normalized)
    .digest('hex');
}

export function encryptNid(nidNumber: string): Buffer {
  const key = Buffer.from(env.NID_AES_KEY, 'hex');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const normalized = nidNumber.replace(/\D/g, '');
  const encrypted = Buffer.concat([cipher.update(normalized, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]);
}
