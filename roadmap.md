# Roadmap — Naveen Bharat

## Large-PDF reader: no flicker (owner's 7-point brief, Dec 16 14:05)
- [x] 1 Placeholders: real page ratio, viewer colour, page number in the middle, no white boxes
- [x] 2 Page in view first (quick low-res, then sharp), then 2 above/below; cancel pages scrolled away
- [x] 3 Keep a drawn page on screen until its replacement is ready; small in-memory cache, free the rest
- [x] 4 Virtualized list: only pages near the viewport exist in the DOM
- [x] 5 Range/stream loading so page 1 shows fast; progress bar only until first page
- [x] 6 One loading state on open (no toolbar flash, no second "Opening… %")
- [x] 7 Page counter, zoom and download buttons stay put while scrolling
- [x] Test at 390px with a synthetic 221 MB / 2200-page image PDF: fast scroll both ways (8 s each), stop at page 1100, zoom in/out and app resume; 0 white placeholders, 0 viewport gaps, 0 lost images, constant scroll height; first visible image ~0.18 s, stopped-page image ~0.04 s in sandbox Chromium (not physical Android timing)
- [x] Visual adjustments panel (brightness, contrast, invert, grayscale, reset, remembered) — controls/reset exercised in browser; 145 tests pass

## GitHub delivery and APK 1.2.44
- [x] Link GitHub API and verify access to MrAnujBabu/Navinbharat
- [x] Deliver committed web changes to GitHub main without replacing remote-only native files — f3f0c8fadb3dff0bee63d17d2bc25a7d40ee8132
- [x] Backport 24 reader files onto exact 1.2.43 Android release tree; typecheck clean, 92 tests pass; source db379843e96ed85a0156ade77a863ed8702c415b; APK 1.2.44 dispatched
- [x] Finish APK verification/download — GitHub run 49828240808 succeeded; downloaded signed APK, SHA-256 matches release digest and ZIP integrity clean
- [ ] Check the real 275 MB / 2450-page PDF on the owner’s Android phone — waits on signed APK and device

## Import into this project (second move) — December 16
- [x] Bring the full app from the uploaded archive into this project; build OK, 127 tests pass, home, sign-in, sign-up, privacy and the signed-out redirect checked in the browser
- [x] Confirm where data lives — user confirmed: keep the existing external Supabase project
- [x] Connect external Supabase with stored service-role key; /api/functions/v1/platform-stats returns 200 and live counts
- [ ] Add remaining provider keys (Razorpay, Zoom, Bunny, MSG91, Firecrawl, YouTube, Sentry, admin password) — waits on owner’s secure entry
- [ ] Verify signed-in course, payment and admin flows — external Supabase cannot mint a sandbox session; owner must check with their own sign-in, remaining providers need their keys. Device-owned My Library was browser-tested offline.

## Import into this project — December 16
- [x] Bring the full app from the uploaded archive into this project; build clean, 119 tests pass, public pages and sign-in screen open, existing backend reachable
- [x] Confirm where data lives — user chose to keep everything in their existing Supabase project
- [ ] Add the private keys this project does not have yet (backend private key, Razorpay, Zoom, Bunny, MSG91, Firecrawl, YouTube, Sentry, admin password) — waits on: user saying they are ready to enter the keys (form was dismissed once)
- [ ] Verify signed-in flows (course, library, payment, admin) — waits on: keys and a test account
- [ ] Point Razorpay webhooks and the settle-pending-payments schedule at this project — at cutover
- [ ] Success sound (src/assets/success.mp3) — the archive held an empty file; confirm it plays or get the original

## Reader fixes — December 16
- [x] Reader no longer drops to page 1 when the document rebuilds (resume, network retry, downloaded-copy switch) — reproduced on the old code and verified fixed in the browser on a 60-page PDF
- [x] Loop revision keeps the range's page images while they fit in memory; "back to start" no longer falls to page 1 when the range is not measurable — 8 new tests
- [ ] Confirm on the user's Android phone that the page-50 reset and loop flicker are gone — waits on: a new APK build (needs GitHub connected to this project) and the user's device
- [ ] Deliver these fixes to GitHub main and backport to the Android release branch — waits on: GitHub connection in this project

## No-blink reader and Visual adjustments — December 16
- [x] Watch the blinking video (31 s, Android, 2450-page dark PDF): on open the screen flips cream → dark → white boxes → dark → all white → pages; while scrolling fast every page arriving shows as a white box on the dark page
- [ ] Commit after every batch of edits that builds (runs were cut off twice by empty credits), and deliver each commit to GitHub (owner's standing instruction, repeated three times)
- [ ] Reproduce the blinking in the test browser and measure it (dark PDF: open, scroll, zoom, rotate, return to app)
- [ ] Pages never go blank or white while they repaint (zoom, rotation, keyboard, return to app); unpainted pages take the page's own colour
- [ ] Returning to the app, a refreshed sign-in or a rebuilt document no longer flashes or loses the page
- [ ] Visual adjustments panel (brightness, contrast, invert, grayscale, zoom, reset, remembered) with its toolbar button
- [ ] Tests for the new rules, browser check, commit
- [ ] Deliver the committed fixes to GitHub (MrAnujBabu/Navinbharat) with the project's mirror tool — waits on: the owner connecting GitHub API again (lost each time the project moved workspace on Dec 16)
- [ ] Backport to the Android release branch and start a new APK build (v1.2.44) — after the GitHub delivery

## Carried over from the previous project

## Autoscroll Sheet — portrait/landscape and reset
- [x] Add one-click complete reset, keyboard-safe sheet and authoritative PDF totals; all 114 web tests and 33 exact Android-source tests passed, including 10000-page reverse revision and 300000-page validation. Browser portrait and landscape 25–50 revision and both Reset buttons passed; preview build OK.
- [ ] Verify marked revision From/To controls with Android keyboard and rotated reader mode — ordinary landscape browser checks passed; actual Android keyboard requires user's phone.
- [x] Commit and sync web main (1ad2935, mirrored a2f0f37c019c0df7d8d650f01beef0d2b1c467d5); backport saved on release/apk-v1.2.42 at 7e32cd5ce35196f6de39096e382e05105cc06382, based on exact successful v1.2.41 source. v1.2.42 APK dispatch accepted, run 48748150773.
- [ ] Confirm fresh APK build result and deliver APK — run 48748150773 dispatched; paused to preserve user's 5-credit reserve. Physical keyboard checks require user's Android phone.
- [x] Preserve user's 5-credit reserve: latest balance 5.55; stop after saving and dispatching, without starting further verification.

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
- [x] Correct the three reported DownloadDecision APK compilation errors; 13 My Library tests passed; corrected Android source saved as 4470a920452caec8699c7ddea7093b074ff378b9 on release/apk-v1.2.39
- [x] Restore dispatch-only .github/workflows/build-apk.yml on GitHub main (ce1bd02c0de4406354e48f95293be64c30c6132d); builds explicit legacy source, runs library tests, and retains release signing checks
- [ ] Rebuild v1.2.39 and download/verify the APK — blocked: dispatch returned provider 401 Bad credentials, harmless account probe returned credential_refresh_token_expired again after successful reauthorization; awaiting user's next authorization choice. Ready inputs: ref=main, version_name=1.2.39, source_commit=4470a920452caec8699c7ddea7093b074ff378b9, release_tag=v1.2.39
- [ ] Restore working GitHub API authorization and deliver the latest status notes to main — blocked: Anuj's GitHub API authorization expired again; source fix and release workflow are already saved remotely
- [ ] Investigate and fix the Sentry issues shown in the 2026-12-05 screenshot: JAVASCRIPT-REACT-S (ResponseException 546 at /downloads) and related JAVASCRIPT-REACT-6 (network error); confirm JAVASCRIPT-REACT-19 is an intentional release smoke event
- [ ] Investigate and fix the issue shown in the 2026-12-07 screenshot and screen recording
- [ ] Commit the verified Sentry PDF fix to GitHub main immediately; then finish the 2026-12-07 screenshot/recording fix

- [x] Add a reveal control for the floating tools that auto-hides after exactly 3 seconds — clock tests and mobile browser verified
- [x] Remove artificial selected-file batch caps in both library pickers; attempt every file sequentially with 100 ms pauses and live progress. Removed selected-file size/dedup rejection; 15 service tests passed, including 51 files, >300 MB sizes, pacing and real quota exhaustion; preview build clean.
- [ ] Verify unlimited batch imports on the user's signed-in Android device — blocked: external Supabase cannot provide a sandbox sign-in session and no Android device is available; signed-out mobile preview has no runtime errors.
- [x] Prepare v1.2.40 Android backport on release/apk-v1.2.40: 61a4bc4f953e797e9311a65443cc36a6e684e6f0; exactly 12 selected source/test files based on corrected v1.2.39 source, preserving native configuration and original Supabase imports; 22 regression tests passed locally.
- [ ] Dispatch v1.2.40 APK workflow and confirm its GitHub Actions run.
- [ ] Download v1.2.40 APK after successful signing/build and verify imports on a real Android phone — waits on: successful GitHub Actions run and user's device.

## My Library — December 11 fixes
- [x] Stabilize keyboard/immersive resizing and autoscroll sheet — regression tests pass; physical Android keyboard check remains device-only.
- [x] Restore themed document-opening background.
- [x] Repair public document relay without weakening paid-content authorization — eight access tests pass; live deployment still needs verification.
- [x] Optimize large selected-file imports with byte progress and bounded memory — byte-integrity/cancellation tests pass; physical 337 MB timing remains device-only.
- [x] Verify saved-library offline reopening; live Vercel fresh offline tab opened an imported local PDF and recovered typed Notes. Physical Android remains device-only.
- [x] Show the reader page number in landscape as well as portrait.
- [x] Add user-controlled cancellation to selected-file import progress.
- [x] Add fast page-range revision (1500–1580), retaining reverse/autoscroll settings and all other features.
- [x] Fix the marked overlapping import notification popup glitch — one stable notification; cancellation regression passes.
- [x] Connect GitHub API afresh after the December 11 workspace move, then deliver the verified fixes — main received complete migrated source at 72eef9d75ade2868751c4c7ae188074a79c9d675.
- [x] Ensure document Notes persist with their My Library PDF and are accessible offline — actual typed latest keystroke recovered with browser networking disabled.
- [x] Fix Notes opening in landscape and keyboard/background blinking; inspect sibling reader paths — landscape composer screenshot verified; physical Android keyboard still needs a device.
- [x] Keep revision navigation free of any artificial total-page ceiling (2000 was only a test document).
- [x] Preserve all in-progress fixes across workspace moves and save verified changes before finishing.

## Remaining delivery — December 11
- [x] Deliver all committed My Library fixes to GitHub main without overwriting Android release history.
- [x] Inspect corrected APK build result — GitHub Actions run 48741961712 succeeded with source eb8b9abcb9cf13edf3620fc0ab6697f63688b726. Downloaded v1.2.41 APK is 25.64 MB; signing/smoke steps succeeded, ZIP integrity passed, local web entry and 21 plugins bundled, no remote boot URL or packaged source maps. 58 legacy-source regression tests passed; physical-device verification remains device-only.
- [x] Verify local PDF and Notes reopening with networking disabled; live Vercel worker active, all 697 precache URLs returned 200, and a fresh offline tab reopened local PDF plus latest Notes text. Android hardware remains unverified.

## Additional autoscroll verification — December 11
- [x] Verify one revision round means down to the end and back up to the start — canvas and iframe tests passed.
- [x] Exercise manual page-20 repositioning near page 15 in the 15–28 range; direction, pause/resume and round tests passed within the 103-test suite.
- [x] Inspect the reported cannot-automatically-merge PR status without overwriting branch history — PR #31 is legacy APK source into web main; do not merge it, build the explicit Android source instead.

- [x] Investigate live Vercel PDF configuration — response identified missing SUPABASE_SERVICE_ROLE_KEY; user configured Vercel and live public Vedantu relay returned HTTP 206 with valid PDF bytes.
- [x] Provide the Vercel environment-variable form link requested after the PR screenshot; warn against merging the legacy APK release branch into migrated web main.
- [x] Open the secure service-role key form; EXTERNAL_SUPABASE_SERVICE_ROLE_KEY saved because SUPABASE_ is reserved in Lovable. Explain that saving in Lovable does not configure Vercel automatically.
- [x] Replace the saved credential through the secure form; external Supabase credential probe returned 200. Warned the user to safely rotate the screenshot-exposed JWT secret.
- [x] User set Vercel Production SUPABASE_SERVICE_ROLE_KEY and redeployed — live PDF request verified successfully. Vercel connector remains linked but lacks team access; no environment mutation was performed through it.
- [x] Repair APK folder-count rerender loop and verify on the exact legacy source; FolderGrid regression passes with original dependencies. Full web suite: 103 tests passed. Corrected Android source saved separately without merging into web main.
- [x] Measure heavy web imports through the actual file-picker button — 337 MiB synthetic PDF fixture saved in 5.37 seconds with networking disabled; both 337 MiB items read back in the library. This is a sandbox browser measurement, not a physical Android or Botany-file timing guarantee.
- [ ] Verify v1.2.41 on a physical Android phone: keyboard/white-strip behavior, actual Botany 337 MB import speed and cold offline reading — waits on user's device; APK successfully built and delivered.

- [x] Rotation keeps page, settings and autoscroll; real page sizes for slots; dark placeholders for dark PDFs
- [x] Commit, sync GitHub main, backport to Android release branch, dispatch APK (v1.2.43 run 48754395785)
- [ ] Check Sentry issues (connect Sentry chat connector)
