# Roadmap — Naveen Bharat migration

- [x] Import screens, components and assets; home page renders
- [x] Port 45 backend functions into the app (not yet verified against a live database)
- [ ] Point the app at the user's external Supabase project — waits on: project URL and publishable (anon) key from the user
- [ ] Decide where the 45 backend functions run (already deployed on the external Supabase vs. the ported copies here) — after the app is connected
- [ ] Verify sign-in, a course flow and one create/edit/delete against the external Supabase — waits on: connection details
- [ ] Request provider keys (Razorpay, Zoom, Bunny, MSG91, Firecrawl, YouTube, Sentry) — just before verification
- [ ] Port unit tests in migration-source/src-test to the new routing
- [ ] Android app (Capacitor) — blocked: this project cannot hold a native app
- [x] Show and save subject/chapter icon URLs in admin content editing
- [ ] Verify the My Library PDF stall fix on the affected document — waits on: access to the document/device that showed the black screen
- [x] Check requested PR merge — no open PR exists in MrAnujBabu/Navinbharat
- [x] Connect GitHub API in the new workspace and verify Navinbharat repository access
- [x] Connect GitHub API again after the latest workspace move
- [x] My Library: preserve typed/renamed titles, remove redundant size probes, report progress and refresh immediately — 11 regression tests and isolated browser flows passed

- [x] Compact the annotated mobile layout without a heavy redesign — single-row search/folder/sort verified at 390px and desktop

- [ ] Verify the actual Vedantu PDF offline save on Android — blocked: no external-Supabase sign-in session or Android device; public PDF is valid (23 pages, 12.3 MB), direct download measured 4.6s, browser path needs sign-in for its relay

- [x] Add a Hide/Show toggle for optional storage details — browser verified

- [x] Commit and deliver the library changes to GitHub; create a review PR and merge into main
- [x] Prepare v1.2.39 from the exact v1.2.38 Android source with 11 My Library source/test files; 13 library regression tests passed locally; release commit 3aa63b394b946e2b21c4fdf93694fe4400faaea9 and tag v1.2.39 created through GitHub API
- [ ] Verify v1.2.39 workflow execution and download the released APK — initial run failed on three DownloadDecision type errors; corrected Android source saved as 4470a920452caec8699c7ddea7093b074ff378b9 on release/apk-v1.2.39; dispatch-only main workflow rebuilds that source while preserving the existing tag
- [x] Reauthorize and verify GitHub API after the 2026-12-05 workspace move — repository calls work after reauthorization
- [ ] Fix the reported v1.2.39 APK build failure and rebuild with My Library updates

- [x] Add a reveal control for the floating tools that auto-hides after exactly 3 seconds — clock tests and mobile browser verified
