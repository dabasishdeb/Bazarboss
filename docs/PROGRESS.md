# Bazarboss Progress

- Current Phase: Live Supabase DB migrated (001–003), free scrypt password auth live
- Last Commit: 699c449

| Phase | Status | Notes |
|---|---|---|
| 0. Setup | VERIFIED | git init, remote, `.gitignore`, `docs/SETUP.md`, `docs/PROGRESS.md` |
| 1. Backend | VERIFIED (Supabase DB) | Migrations 001–003 applied live; real scrypt phone+password auth active (0 external keys needed); OTP endpoints kept for future |
| 2. Verification | VERIFIED (DB+Admin build) | Profile, NID HMAC/AES, `requireApproved`, create-admin CLI (with password), React+Vite admin panel |
| 3. Marketplace | VERIFIED (DB) / NOT VERIFIED (App) | Listings CRUD, max 4 photos, paginated feed/filters, follows |
| 4. Deals | VERIFIED (DB) / NOT VERIFIED (FCM) | Interests, chats, participant-only msgs, dual-consent phone reveal, tx-safe orders, FCM token |
| 5. Trust | VERIFIED (DB) / NOT VERIFIED (QR UI) | One-time QR handover, post-completion ratings (<3 flags), 3-report suspend, counts, announcements |
| 6. Unique | VERIFIED (DB) / NOT VERIFIED (Voice) | Demand board, responses, pre-booking no-oversell, 30-day median/min/max price insight |
| 7. Release | NOT STARTED | Needs Flutter SDK for Android APK, hosting deploy |
