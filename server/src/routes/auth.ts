import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { generateOtpCode, hashToken, hmacOtp, timingSafeHexEqual } from '../lib/crypto.js';
import { signAccessToken, signRefreshToken, verifyRefreshToken } from '../lib/jwt.js';
import { sendOtpSms } from '../lib/sms.js';
import { requireAuth, type AuthRequest } from '../middleware/auth.js';

export const authRouter = Router();

const bdPhoneSchema = z
  .string()
  .trim()
  .regex(/^(\+?88)?01[3-9]\d{8}$/, 'Invalid Bangladesh mobile number');

const roleSchema = z.enum(['farmer', 'buyer', 'admin']);

const requestOtpSchema = z.object({
  phone: bdPhoneSchema,
  role: roleSchema,
});

const verifyOtpSchema = z.object({
  phone: bdPhoneSchema,
  role: roleSchema,
  code: z.string().regex(/^\d{6}$/),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(1),
});

const otpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
});

function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.startsWith('8801')) return digits;
  return `88${digits}`;
}

authRouter.post('/otp/request', otpLimiter, async (req, res) => {
  const parsed = requestOtpSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid input' });
    return;
  }
  const phone = normalizePhone(parsed.data.phone);
  const { role } = parsed.data;

  const recent = await pool.query(
    `SELECT created_at FROM otp_codes
     WHERE phone = $1 AND role = $2
       AND created_at > now() - interval '60 seconds'
     ORDER BY created_at DESC LIMIT 1`,
    [phone, role]
  );
  if (recent.rowCount && recent.rowCount > 0) {
    res.status(429).json({ error: 'Wait 60 seconds before requesting another OTP' });
    return;
  }

  const code = generateOtpCode();
  const codeHmac = hmacOtp(phone, role, code);

  await pool.query(
    `INSERT INTO otp_codes (phone, role, code_hmac, expires_at)
     VALUES ($1, $2, $3, now() + interval '5 minutes')`,
    [phone, role, codeHmac]
  );

  try {
    await sendOtpSms(phone, code);
  } catch {
    res.status(502).json({ error: 'Failed to send OTP SMS' });
    return;
  }

  res.status(200).json({ ok: true, expiresInSeconds: 300 });
});

authRouter.post('/otp/verify', otpLimiter, async (req, res) => {
  const parsed = verifyOtpSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid input' });
    return;
  }
  const phone = normalizePhone(parsed.data.phone);
  const { role, code } = parsed.data;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const otpRes = await client.query(
      `SELECT id, code_hmac, attempts, max_attempts, expires_at, consumed_at
       FROM otp_codes
       WHERE phone = $1 AND role = $2
       ORDER BY created_at DESC
       LIMIT 1
       FOR UPDATE`,
      [phone, role]
    );
    const otp = otpRes.rows[0];
    if (!otp || otp.consumed_at) {
      await client.query('ROLLBACK');
      res.status(400).json({ error: 'Invalid or already used OTP' });
      return;
    }
    if (new Date(otp.expires_at).getTime() <= Date.now()) {
      await client.query('ROLLBACK');
      res.status(400).json({ error: 'OTP expired' });
      return;
    }
    if (otp.attempts >= otp.max_attempts) {
      await client.query('ROLLBACK');
      res.status(429).json({ error: 'Maximum OTP attempts exceeded' });
      return;
    }

    const expected = hmacOtp(phone, role, code);
    if (!timingSafeHexEqual(otp.code_hmac, expected)) {
      await client.query('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = $1', [otp.id]);
      await client.query('COMMIT');
      res.status(400).json({ error: 'Incorrect OTP' });
      return;
    }

    await client.query('UPDATE otp_codes SET consumed_at = now() WHERE id = $1', [otp.id]);

    const userRes = await client.query(
      `INSERT INTO users (phone, role)
       VALUES ($1, $2)
       ON CONFLICT (phone, role) DO UPDATE SET updated_at = now()
       RETURNING id, role, verification_status, is_suspended`,
      [phone, role]
    );
    const user = userRes.rows[0];
    if (user.is_suspended) {
      await client.query('ROLLBACK');
      res.status(403).json({ error: 'Account suspended' });
      return;
    }

    await client.query(
      `INSERT INTO profiles (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
      [user.id]
    );

    const payload = { sub: user.id as string, role: user.role };
    const accessToken = signAccessToken(payload);
    const refreshToken = signRefreshToken(payload);
    await client.query(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
       VALUES ($1, $2, now() + interval '30 days')`,
      [user.id, hashToken(refreshToken)]
    );

    await client.query('COMMIT');
    res.status(200).json({
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        role: user.role,
        verificationStatus: user.verification_status,
      },
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
});

authRouter.post('/refresh', async (req, res) => {
  const parsed = refreshSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid input' });
    return;
  }
  let payload;
  try {
    payload = verifyRefreshToken(parsed.data.refreshToken);
  } catch {
    res.status(401).json({ error: 'Invalid or expired refresh token' });
    return;
  }

  const oldHash = hashToken(parsed.data.refreshToken);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query(
      `SELECT id, user_id, expires_at, revoked_at
       FROM refresh_tokens WHERE token_hash = $1 FOR UPDATE`,
      [oldHash]
    );
    const row = existing.rows[0];
    if (!row || row.revoked_at || new Date(row.expires_at).getTime() <= Date.now()) {
      await client.query('ROLLBACK');
      res.status(401).json({ error: 'Refresh token revoked or expired' });
      return;
    }

    const newAccess = signAccessToken({ sub: payload.sub, role: payload.role });
    const newRefresh = signRefreshToken({ sub: payload.sub, role: payload.role });
    const inserted = await client.query(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
       VALUES ($1, $2, now() + interval '30 days')
       RETURNING id`,
      [row.user_id, hashToken(newRefresh)]
    );
    await client.query(
      `UPDATE refresh_tokens SET revoked_at = now(), replaced_by = $2 WHERE id = $1`,
      [row.id, inserted.rows[0].id]
    );
    await client.query('COMMIT');
    res.status(200).json({ accessToken: newAccess, refreshToken: newRefresh });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
});

authRouter.post('/logout', async (req, res) => {
  const parsed = refreshSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid input' });
    return;
  }
  await pool.query(
    `UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL`,
    [hashToken(parsed.data.refreshToken)]
  );
  res.status(200).json({ ok: true });
});

authRouter.get('/me', requireAuth, async (req: AuthRequest, res) => {
  const userRes = await pool.query(
    `SELECT id, phone, role, verification_status, is_suspended, created_at
     FROM users WHERE id = $1`,
    [req.user!.sub]
  );
  if (!userRes.rows[0]) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  res.status(200).json(userRes.rows[0]);
});
