# Bazarboss Setup Guide

## Required Accounts & Services

| Service | Purpose | Tier | Required For |
|---|---|---|---|
| GitHub | Repo hosting (`dabasishdeb/Bazarboss`) | Free | Phase 0+ |
| Supabase | PostgreSQL DB + private Storage (NID & photos) | Free (500 MB DB, 1 GB Storage) | Phase 1+ |
| BD SMS Gateway (e.g. BulkSMSBD / Greenweb / Alpha SMS) | Real OTP delivery to BD numbers | Paid (prepaid SMS credits) | Phase 1+ |
| Firebase (FCM) | Android push notifications | Free (Spark plan) | Phase 4+ |
| Render / Railway / Fly.io (or equivalent) | Node.js + Express backend hosting | Free tier (with cold start) | Phase 7 (or staging) |
| Vercel / Netlify / Cloudflare Pages | React + Vite admin panel hosting | Free tier | Phase 2+ / 7 |
| OpenStreetMap (`flutter_map`) | Map tiles (must show OSM attribution) | Free | Phase 3+ |

## Keys & Secrets (store only in git-ignored `.env`)

- `DATABASE_URL` — Supabase PostgreSQL connection string (primary)
- `TEST_DATABASE_URL` — Separate Supabase test DB / schema connection string
- `SUPABASE_URL` — Project API URL
- `SUPABASE_SERVICE_ROLE_KEY` — Server-side only (never in Flutter/admin)
- `JWT_ACCESS_SECRET` — Random 64-byte hex string
- `JWT_REFRESH_SECRET` — Random 64-byte hex string
- `NID_HMAC_SECRET` — Random 64-byte hex string for HMAC-SHA256
- `NID_AES_KEY` — Random 32-byte hex string for AES-256-GCM (temporary copy until review)
- `SMS_PROVIDER` / `SMS_API_KEY` / `SMS_SENDER_ID` — From chosen BD SMS gateway
- `FIREBASE_SERVICE_ACCOUNT_PATH` — Admin SDK JSON (Phase 4+, git-ignored)
- `google-services.json` — Android FCM config (Phase 4+, git-ignored)

## Setup Steps

1. Create a Supabase project (primary DB + separate test DB/project).
2. Create private Storage buckets in Supabase: `nid-images`, `listing-photos`, `profile-photos`.
3. Register on a BD SMS gateway, buy minimum SMS credit, get `API_KEY` and approved `SENDER_ID`.
4. Generate strong secrets for JWT, `NID_HMAC_SECRET`, and `NID_AES_KEY`.
5. Copy `server/.env.example` to `server/.env` and fill in values (created in Phase 1).
6. For Phase 4: create a Firebase project, add Android app (`google-services.json`), download Admin SDK key.
7. Ensure local tools: Node.js LTS, npm, Flutter SDK, Android SDK/JDK, Git.

## What Blocks Phase 1

- `DATABASE_URL` and `TEST_DATABASE_URL` (Supabase PostgreSQL).
- `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.
- BD SMS gateway credentials (`SMS_API_KEY`, `SMS_SENDER_ID`, provider endpoint) for real OTP test.
- Your real BD phone number to verify OTP delivery on-device.
