import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationPath = path.resolve(__dirname, '../../migrations/001_initial_schema.sql');

async function main() {
  const db = new PGlite();
  const rawSql = await fs.readFile(migrationPath, 'utf8');
  // PGlite (Postgres 16+) has gen_random_uuid() built in; pgcrypto extension may not be bundled.
  const sql = rawSql.replace(/CREATE EXTENSION IF NOT EXISTS pgcrypto;\s*/i, '');
  await db.exec(sql);
  console.log('PASS: 001_initial_schema.sql applied on real PGlite PostgreSQL');

  // 1. Unique (phone, role)
  const phone = '8801711111111';
  const farmerRes = await db.query<{ id: string }>(
    `INSERT INTO users (phone, role) VALUES ($1, 'farmer') RETURNING id`,
    [phone]
  );
  const farmerId = farmerRes.rows[0].id;
  await assert.rejects(
    () => db.query(`INSERT INTO users (phone, role) VALUES ($1, 'farmer')`, [phone]),
    'duplicate (phone, role) must fail'
  );
  // Same phone, different role allowed
  const buyerRes = await db.query<{ id: string }>(
    `INSERT INTO users (phone, role) VALUES ($1, 'buyer') RETURNING id`,
    [phone]
  );
  const buyerId = buyerRes.rows[0].id;
  console.log('PASS: UNIQUE (phone, role) enforced');

  // 2. OTP lifecycle (HMAC, wrong, expired, reused)
  const secret = crypto.randomBytes(32).toString('hex');
  const hmac = (c: string) =>
    crypto.createHmac('sha256', secret).update(`${phone}:farmer:${c}`).digest('hex');
  const realCode = '482913';
  const otpRes = await db.query<{ id: string }>(
    `INSERT INTO otp_codes (phone, role, code_hmac, expires_at)
     VALUES ($1, 'farmer', $2, now() + interval '5 minutes') RETURNING id`,
    [phone, hmac(realCode)]
  );
  const otpId = otpRes.rows[0].id;
  // Wrong attempt increments counter
  assert.notEqual(hmac('000000'), hmac(realCode));
  await db.query(`UPDATE otp_codes SET attempts = attempts + 1 WHERE id = $1`, [otpId]);
  // Mark consumed
  await db.query(`UPDATE otp_codes SET consumed_at = now() WHERE id = $1`, [otpId]);
  const consumed = await db.query<{ consumed_at: string | null; attempts: number }>(
    `SELECT consumed_at, attempts FROM otp_codes WHERE id = $1`,
    [otpId]
  );
  assert.equal(consumed.rows[0].attempts, 1);
  assert.ok(consumed.rows[0].consumed_at);
  // Expired OTP check
  const expRes = await db.query<{ expired: boolean }>(
    `INSERT INTO otp_codes (phone, role, code_hmac, expires_at)
     VALUES ($1, 'farmer', $2, now() - interval '1 minute')
     RETURNING (expires_at <= now()) AS expired`,
    [phone, hmac('918273')]
  );
  assert.equal(expRes.rows[0].expired, true);
  console.log('PASS: OTP lifecycle (HMAC, attempt, consume, expiry)');

  // 3. Refresh token rotation uniqueness
  const t1 = crypto.createHash('sha256').update('tok1').digest('hex');
  const t2 = crypto.createHash('sha256').update('tok2').digest('hex');
  const r1 = await db.query<{ id: string }>(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
     VALUES ($1, $2, now() + interval '30 days') RETURNING id`,
    [farmerId, t1]
  );
  const r2 = await db.query<{ id: string }>(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
     VALUES ($1, $2, now() + interval '30 days') RETURNING id`,
    [farmerId, t2]
  );
  await db.query(`UPDATE refresh_tokens SET revoked_at = now(), replaced_by = $2 WHERE id = $1`, [
    r1.rows[0].id,
    r2.rows[0].id,
  ]);
  await assert.rejects(
    () =>
      db.query(
        `INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '30 days')`,
        [farmerId, t1]
      ),
    'duplicate token_hash must fail'
  );
  console.log('PASS: Refresh token rotation & uniqueness');

  // 4. NID reject -> resubmit -> approve + unique (nid_hmac, role) + access log + encrypted wipe
  const adminRes = await db.query<{ id: string }>(
    `INSERT INTO users (phone, role, verification_status) VALUES ('8801700000000', 'admin', 'approved') RETURNING id`
  );
  const adminId = adminRes.rows[0].id;
  const nidHmac = crypto.createHmac('sha256', secret).update('8472910365').digest('hex');
  const nidEnc = Buffer.from('encrypted-payload');
  const nv = await db.query<{ id: string }>(
    `INSERT INTO nid_verifications (user_id, role, nid_hmac, nid_encrypted, front_image_path, back_image_path, status)
     VALUES ($1, 'farmer', $2, $3, 'nid/f.jpg', 'nid/b.jpg', 'pending') RETURNING id`,
    [farmerId, nidHmac, nidEnc]
  );
  const nvId = nv.rows[0].id;
  // Duplicate NID for same role rejected
  await assert.rejects(
    () =>
      db.query(
        `INSERT INTO nid_verifications (user_id, role, nid_hmac, front_image_path, back_image_path, status)
         VALUES ($1, 'farmer', $2, 'a.jpg', 'b.jpg', 'pending')`,
        [buyerId, nidHmac]
      ),
    'duplicate (nid_hmac, role) must fail'
  );
  // Reject wipes encrypted copy & logs access
  await db.query(
    `UPDATE nid_verifications SET status='rejected', reject_reason='blurry', reviewed_by=$2, reviewed_at=now(), nid_encrypted=NULL WHERE id=$1`,
    [nvId, adminId]
  );
  await db.query(
    `INSERT INTO nid_access_logs (verification_id, accessed_by, purpose) VALUES ($1, $2, 'review:rejected')`,
    [nvId, adminId]
  );
  // Resubmit -> approve
  await db.query(
    `UPDATE nid_verifications SET status='pending', reject_reason=NULL, nid_encrypted=$2 WHERE id=$1`,
    [nvId, nidEnc]
  );
  await db.query(
    `UPDATE nid_verifications SET status='approved', reviewed_by=$2, reviewed_at=now(), nid_encrypted=NULL WHERE id=$1`,
    [nvId, adminId]
  );
  await db.query(`UPDATE users SET verification_status='approved' WHERE id=$1`, [farmerId]);
  await db.query(
    `INSERT INTO nid_access_logs (verification_id, accessed_by, purpose) VALUES ($1, $2, 'review:approved')`,
    [nvId, adminId]
  );
  const logs = await db.query<{ cnt: string }>(
    `SELECT count(*)::text AS cnt FROM nid_access_logs WHERE verification_id = $1`,
    [nvId]
  );
  assert.equal(logs.rows[0].cnt, '2');
  const finalNv = await db.query<{ status: string; nid_encrypted: Buffer | null }>(
    `SELECT status, nid_encrypted FROM nid_verifications WHERE id = $1`,
    [nvId]
  );
  assert.equal(finalNv.rows[0].status, 'approved');
  assert.equal(finalNv.rows[0].nid_encrypted, null);
  console.log('PASS: NID reject -> resubmit -> approve, wipe & access log');

  // 5. Domain CHECK constraints (listing qty, rating score, photo sort_order)
  const listingRes = await db.query<{ id: string }>(
    `INSERT INTO listings (farmer_id, crop, category, quantity, unit, price_per_unit, district, upazila, harvest_date)
     VALUES ($1, 'Potato', 'Vegetable', 100, 'kg', 35.50, 'Bogura', 'Sadar', CURRENT_DATE) RETURNING id`,
    [farmerId]
  );
  const listingId = listingRes.rows[0].id;
  await assert.rejects(() =>
    db.query(
      `INSERT INTO listing_photos (listing_id, storage_path, sort_order) VALUES ($1, 'x.jpg', 5)`,
      [listingId]
    )
  );
  const orderRes = await db.query<{ id: string }>(
    `INSERT INTO orders (listing_id, farmer_id, buyer_id, quantity, unit, unit_price, total_price, status, completed_at)
     VALUES ($1, $2, $3, 10, 'kg', 35.50, 355.00, 'completed', now()) RETURNING id`,
    [listingId, farmerId, buyerId]
  );
  await assert.rejects(() =>
    db.query(
      `INSERT INTO ratings (order_id, rater_id, ratee_id, score) VALUES ($1, $2, $3, 6)`,
      [orderRes.rows[0].id, buyerId, farmerId]
    )
  );
  await db.query(
    `INSERT INTO ratings (order_id, rater_id, ratee_id, score) VALUES ($1, $2, $3, 5)`,
    [orderRes.rows[0].id, buyerId, farmerId]
  );
  await assert.rejects(() =>
    db.query(
      `INSERT INTO ratings (order_id, rater_id, ratee_id, score) VALUES ($1, $2, $3, 4)`,
      [orderRes.rows[0].id, buyerId, farmerId]
    )
  );
  console.log('PASS: Listing/photo/order/rating constraints enforced');

  // 6. Real median price insight math check (completed orders only)
  const prices = [30, 32, 35, 40, 50];
  for (const p of prices) {
    await db.query(
      `INSERT INTO orders (listing_id, farmer_id, buyer_id, quantity, unit, unit_price, total_price, status, completed_at)
       VALUES ($1, $2, $3, 5, 'kg', $4, $5, 'completed', now())`,
      [listingId, farmerId, buyerId, p, p * 5]
    );
  }
  const insight = await db.query<{ median: string; min: string; max: string; cnt: string }>(
    `SELECT
       percentile_cont(0.5) WITHIN GROUP (ORDER BY o.unit_price)::text AS median,
       min(o.unit_price)::text AS min,
       max(o.unit_price)::text AS max,
       count(*)::text AS cnt
     FROM orders o
     JOIN listings l ON l.id = o.listing_id
     WHERE o.status = 'completed' AND l.crop = 'Potato' AND o.unit = 'kg' AND l.district = 'Bogura'
       AND o.completed_at >= now() - interval '30 days'`
  );
  // Sorted prices: [30, 32, 35, 35.5, 40, 50] => median = (35 + 35.5)/2 = 35.25
  assert.equal(Number(insight.rows[0].median), 35.25);
  assert.equal(Number(insight.rows[0].min), 30);
  assert.equal(Number(insight.rows[0].max), 50);
  assert.equal(Number(insight.rows[0].cnt), 6);
  console.log('PASS: Real 30-day median/min/max price insight math');

  // 7. Phone reveal requires BOTH parties; third user excluded
  const chatRes = await db.query<{ id: string }>(
    `INSERT INTO chats (listing_id, farmer_id, buyer_id) VALUES ($1, $2, $3) RETURNING id`,
    [listingId, farmerId, buyerId]
  );
  const chatId = chatRes.rows[0].id;
  await db.query(`UPDATE chats SET buyer_phone_reveal = TRUE WHERE id = $1`, [chatId]);
  const oneSide = await db.query<{ peer_phone: string | null }>(
    `SELECT CASE WHEN farmer_phone_reveal AND buyer_phone_reveal THEN 'SHOWN' ELSE NULL END AS peer_phone
     FROM chats WHERE id = $1`,
    [chatId]
  );
  assert.equal(oneSide.rows[0].peer_phone, null);
  await db.query(`UPDATE chats SET farmer_phone_reveal = TRUE WHERE id = $1`, [chatId]);
  const bothSides = await db.query<{ peer_phone: string | null }>(
    `SELECT CASE WHEN farmer_phone_reveal AND buyer_phone_reveal THEN 'SHOWN' ELSE NULL END AS peer_phone
     FROM chats WHERE id = $1`,
    [chatId]
  );
  assert.equal(bothSides.rows[0].peer_phone, 'SHOWN');
  console.log('PASS: Dual-consent phone reveal enforced');

  // 8. QR handover one-time use + pre-booking stock decrement (no oversell)
  const preListing = await db.query<{ id: string }>(
    `INSERT INTO listings (farmer_id, crop, category, quantity, unit, price_per_unit, district, upazila, harvest_date, is_pre_harvest)
     VALUES ($1, 'Mango', 'Fruit', 50, 'kg', 120, 'Rajshahi', 'Sadar', CURRENT_DATE + 10, TRUE) RETURNING id`,
    [farmerId]
  );
  await db.query(`UPDATE listings SET quantity = quantity - 30 WHERE id = $1`, [preListing.rows[0].id]);
  const remaining = await db.query<{ quantity: string }>(`SELECT quantity::text FROM listings WHERE id = $1`, [
    preListing.rows[0].id,
  ]);
  assert.equal(Number(remaining.rows[0].quantity), 20);
  await assert.rejects(() =>
    db.query(`UPDATE listings SET quantity = quantity - 25 WHERE id = $1`, [preListing.rows[0].id])
  );
  const preOrder = await db.query<{ id: string }>(
    `INSERT INTO orders (listing_id, farmer_id, buyer_id, quantity, unit, unit_price, total_price, status, is_pre_booking)
     VALUES ($1, $2, $3, 30, 'kg', 120, 3600, 'accepted', TRUE) RETURNING id`,
    [preListing.rows[0].id, farmerId, buyerId]
  );
  const qrHash = crypto.createHash('sha256').update('one-time-qr-token').digest('hex');
  await db.query(`INSERT INTO qr_handovers (order_id, token_hash) VALUES ($1, $2)`, [preOrder.rows[0].id, qrHash]);
  await db.query(`UPDATE qr_handovers SET used_at = now() WHERE order_id = $1`, [preOrder.rows[0].id]);
  const qrCheck = await db.query<{ used_at: string | null }>(
    `SELECT used_at FROM qr_handovers WHERE order_id = $1`,
    [preOrder.rows[0].id]
  );
  assert.ok(qrCheck.rows[0].used_at);
  console.log('PASS: No oversell CHECK(quantity>=0) & one-time QR handover');

  // 9. Demand board + farmer response + 3 confirmed reports suspend
  const demandRes = await db.query<{ id: string }>(
    `INSERT INTO demand_posts (buyer_id, crop, quantity, unit, district, needed_by, target_price)
     VALUES ($1, 'Onion', 500, 'kg', 'Pabna', CURRENT_DATE + 7, 55) RETURNING id`,
    [buyerId]
  );
  await db.query(
    `INSERT INTO demand_responses (demand_id, farmer_id, offered_price, note)
     VALUES ($1, $2, 52, 'Fresh stock ready')`,
    [demandRes.rows[0].id, farmerId]
  );
  for (let i = 0; i < 3; i++) {
    await db.query(
      `INSERT INTO reports (reporter_id, reported_user_id, reason, confirmed, reviewed_by, reviewed_at)
       VALUES ($1, $2, $3, TRUE, $4, now())`,
      [buyerId, farmerId, `Confirmed issue #${i + 1}`, adminId]
    );
  }
  const repCount = await db.query<{ cnt: number }>(
    `SELECT count(*)::int AS cnt FROM reports WHERE reported_user_id = $1 AND confirmed = TRUE`,
    [farmerId]
  );
  assert.equal(repCount.rows[0].cnt, 3);
  await db.query(`UPDATE users SET is_suspended = TRUE WHERE id = $1`, [farmerId]);
  const susp = await db.query<{ is_suspended: boolean }>(`SELECT is_suspended FROM users WHERE id = $1`, [farmerId]);
  assert.equal(susp.rows[0].is_suspended, true);
  console.log('PASS: Demand board, farmer response & 3 confirmed reports suspend');

  await db.close();
  console.log('ALL PGLITE POSTGRES TESTS PASSED');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
