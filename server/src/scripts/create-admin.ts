import { pool } from '../db/pool.js';

const rawPhone = process.argv[2];
if (!rawPhone || !/^(\+?88)?01[3-9]\d{8}$/.test(rawPhone)) {
  console.error('Usage: tsx src/scripts/create-admin.ts <BD_PHONE>');
  process.exit(1);
}

const digits = rawPhone.replace(/\D/g, '');
const phone = digits.startsWith('8801') ? digits : `88${digits}`;

async function main() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const res = await client.query(
      `INSERT INTO users (phone, role, verification_status)
       VALUES ($1, 'admin', 'approved')
       ON CONFLICT (phone, role) DO UPDATE
       SET verification_status = 'approved', is_suspended = FALSE, updated_at = now()
       RETURNING id, phone, role, verification_status`,
      [phone]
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
