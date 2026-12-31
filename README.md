# Bazarboss

Farm-to-wholesale-buyer marketplace for Bangladesh.

## Structure
- `server/` — Node.js + Express + TypeScript API + Supabase PostgreSQL migrations (`001`–`003`)
- `admin/` — React + Vite admin panel (counts, NID queue/review, activity flags, announcements)
- `docs/SETUP.md` — External accounts & keys
- `docs/PROGRESS.md` — Current verified status

## Quick Start

### 1. Backend API
```bash
cp server/.env.example server/.env   # fill DATABASE_URL and generated secrets
npm --prefix server install
npm --prefix server run migrate      # applies 001–003 to Supabase PostgreSQL
npm --prefix server run test         # runs PGlite real-Postgres test suite
npm --prefix server run build
npm --prefix server run start        # listens on :3000
```

### 2. Create First Admin
```bash
cd server && npx tsx src/scripts/create-admin.ts 01XXXXXXXXX YourStrongPassword
```

### 3. Admin Panel
```bash
npm --prefix admin install
npm --prefix admin run dev           # opens http://localhost:5173
```

## Auth Modes
- **Active (free, zero external keys):** Real `scrypt` phone + password (`POST /api/auth/register`, `POST /api/auth/login`) with short-lived JWT access tokens + rotating refresh tokens.
- **Optional OTP:** `OTP_CHANNEL=email` (SMTP) or `OTP_CHANNEL=sms` (BD SMS gateway) via `POST /api/auth/otp/request` and `POST /api/auth/otp/verify`.

## Not Yet Built / External Blockers
- Flutter Android app & signed APK (requires Flutter/Android SDK).
- Live SMS OTP delivery (requires paid BD SMS gateway credits) & FCM push (requires Firebase keys).
