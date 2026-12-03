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
