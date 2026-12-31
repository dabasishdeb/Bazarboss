# Bazarboss Progress

- Current Phase: 3–6 Backend API complete & PGlite-verified
- Last Commit: 1192d86

| Phase | Status | Notes |
|---|---|---|
| 0. Setup | VERIFIED | git init, remote, `.gitignore`, `docs/SETUP.md`, `docs/PROGRESS.md` |
| 1. Backend | VERIFIED (DB) / NOT VERIFIED (SMS) | Schema, real SMS OTP, JWT/refresh; needs gateway key for phone test |
| 2. Verification | VERIFIED (DB) / NOT VERIFIED (UI) | Profile, NID HMAC/AES, admin queue/review, `requireApproved`, create-admin CLI |
| 3. Marketplace | VERIFIED (DB) / NOT VERIFIED (App) | Listings CRUD, max 4 photos, paginated feed/filters, follows |
| 4. Deals | VERIFIED (DB) / NOT VERIFIED (FCM) | Interests, chats, participant-only msgs, dual-consent phone reveal, tx-safe orders, FCM token |
| 5. Trust | VERIFIED (DB) / NOT VERIFIED (QR UI) | One-time QR handover, post-completion ratings (<3 flags), 3-report suspend, counts, announcements |
| 6. Unique | VERIFIED (DB) / NOT VERIFIED (Voice) | Demand board, responses, pre-booking no-oversell, 30-day median/min/max price insight |
| 7. Release | NOT STARTED | Needs Flutter/admin UI, deploy, real keys, signed APK |
