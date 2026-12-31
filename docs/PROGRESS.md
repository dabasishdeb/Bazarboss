# Bazarboss Progress

- Current Phase: Admin panel (`admin/`) + Phases 1–6 API complete
- Last Commit: 67fc647

| Phase | Status | Notes |
|---|---|---|
| 0. Setup | VERIFIED | git init, remote, `.gitignore`, `docs/SETUP.md`, `docs/PROGRESS.md` |
| 1. Backend | VERIFIED (DB) / NOT VERIFIED (SMS) | Schema, real SMS OTP, JWT/refresh; needs gateway key for phone test |
| 2. Verification | VERIFIED (DB+Admin build) / NOT VERIFIED (Live) | Profile, NID HMAC/AES, `requireApproved`, create-admin CLI, React+Vite admin panel |
| 3. Marketplace | VERIFIED (DB) / NOT VERIFIED (App) | Listings CRUD, max 4 photos, paginated feed/filters, follows |
| 4. Deals | VERIFIED (DB) / NOT VERIFIED (FCM) | Interests, chats, participant-only msgs, dual-consent phone reveal, tx-safe orders, FCM token |
| 5. Trust | VERIFIED (DB) / NOT VERIFIED (QR UI) | One-time QR handover, post-completion ratings (<3 flags), 3-report suspend, counts, announcements |
| 6. Unique | VERIFIED (DB) / NOT VERIFIED (Voice) | Demand board, responses, pre-booking no-oversell, 30-day median/min/max price insight |
| 7. Release | NOT STARTED | Needs Flutter SDK for Android app/APK, Supabase + SMS + FCM keys, hosting deploy |
