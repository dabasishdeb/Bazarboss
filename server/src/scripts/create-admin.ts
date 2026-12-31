import { pool } from '../db/pool.js';
import { hashPassword } from '../lib/password.js';

const rawPhone = process.argv[2];
const rawPassword = process.argv[3];
if (!rawPhone || !/^(\+?88)?01[3-9]\d{8}$/.test(rawPhone)) {
  console.error('Usage: tsx src/scripts/create-admin.ts <BD_PHONE> [PASSWORD_MIN_8]');
  process.exit(1);
}

const digits = rawPhone.replace(/\D/g, '');
const phone = digits.startsWith('8801') ? digits : `88${digits}`;

async function main() {
  const passwordHash = rawPassword ? await hashPassword(rawPassword) : null;
  if (rawPassword && rawPassword.length < 8) {
    console.error('Password must be at least 8 characters');
    process.exit(1);
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const res = await client.query(
      `INSERT INTO users (phone, role, verification_status, password_hash)
       VALUES ($1, 'admin', 'approved', $2)
       ON CONFLICT (phone, role) DO UPDATE
       SET verification_status = 'approved',
           is_suspended = FALSE,
           password_hash = COALESCE($2, users.password_hash),
           updated_at = now()
       RETURNING id, phone, role, verification_status`,
      [phone, passwordHash]
    );
    await client.query(
      `INSERT INTO profiles (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
      [res.rows[0].id]
    );
    await client.query('COMMIT');
    console.log('Admin ready:', res.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
