<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Migrated app (Naveen Bharat) — architecture rules
- Pages render client-side only (`defaultSsr: false` in src/start.ts): the imported code is a browser-first SPA (Capacitor, IndexedDB, localStorage at module scope). The shell lives in src/app/AppShell.tsx and is lazy-loaded from __root.tsx; never import it or a screen statically from a route file.
- Screens live in src/screens/ and are mounted by thin route files in src/routes/ (one per path, guards from src/components/routing/guards.tsx). Why: file-based routing replaces the old react-router route table.
- Imported code navigates through src/lib/router-compat.tsx (react-router-dom-shaped API over TanStack Router). Never install react-router-dom; new code uses TanStack Router directly.
- Backend functions from the source project live in src/lib/functions/<name>.server.ts (Deno code behind a small shim, `@ts-nocheck`) and are served by src/routes/api/functions/v1/$name.ts; only names in PUBLIC_FUNCTIONS are reachable under /api/public/functions/v1/. Call them with invokeFunction() from src/lib/invokeFunction.ts, never supabase.functions.invoke. Why: Supabase Edge Functions are not used on this stack.
- tsconfig keeps `strict` off but `strictNullChecks` on. Why: ~120k imported lines were authored without strict mode, while TanStack Router requires null checks. Imported data-shape mismatches carry `as never` or `@ts-expect-error`; remove them when a file is reworked.
- The backend is the user's external Supabase project, not the Lovable Cloud database: never apply the source schema to Cloud or wake it. Imported code reads the database through `supabase` from src/lib/db.ts (typed by src/types/source-database.ts), which is the single place that chooses the project. Why: the user keeps existing data, users and passwords in place.
- Colour tokens in src/styles.css stay HSL triplets consumed as `hsl(var(--token))`. Why: imported components use that form with alpha in hundreds of places.
- migration-source/ holds untouched source material (Android project, CI, original migrations, tests, docs). It is reference only; nothing imports from it.
- Migration status is tracked in .lovable/migrate-external-project/ledger.json.
- Personal library titles are explicit metadata, not extracted URL names; update items atomically and commit web bytes with metadata together. Why: downloads must not undo renames or expose half-saved files.
- Keep the floating library tool reveal timer in useTimedLibraryActions with clock-based tests. Why: auto-hide timing must stay independent of file operations.
- Selected-file imports use addFilesToFolder in both library pickers, with sequential chunked writes and a 100 ms pause between files; never filter by batch count, combined size, duplicate name, or per-file size. Why: every selection must be attempted without overlapping large writes.
- Android release backports use the exact previous release tree plus explicitly selected library files through the GitHub API, retaining the original Android configuration and backend imports; never replace the migrated web main branch with the legacy Android tree. Why: APK updates must include library fixes without undoing the web migration.
- The main-branch APK workflow is dispatch-only and checks out an explicit legacy source commit; repair builds retain existing tags and record the exact corrected source commit in release notes. Why: web main is not an Android build target and published history must not be rewritten.
- GitHub delivery: after committing, mirror HEAD through `.lovable/tools/push_github.py`; use `--snapshot` when the remote predates the web migration, omit environment secrets and retain remote-only native files. Why: a latest-commit delta alone leaves the legacy bootstrap behind and cannot deliver the migrated website.

- Reader chrome reasserts on real width/orientation changes, never height-only keyboard resizing; all immersive owners share the editing guard. Why: competing system-bar calls flash Android IME insets.
- Offline library routes render only device-owned My Library without waiting for auth; generated production worker precaches the full hashed asset graph and never caches API responses. Why: cold offline reads need code and local bytes, not a server session.
- Large native imports use bounded adaptive chunks with acknowledged byte progress; web commits the original Blob and metadata atomically and reports its commit phase, not invented byte percentages. Why: reduce bridge overhead without whole-file base64 copies or misleading completion.
- The public PDF relay verifies URL ownership before allowing anonymous unowned links and fails closed on lookup/configuration errors; paid content retains session/enrollment checks and private caching. Why: a public CDN host alone is not proof that course content is free.
- Selected-file imports share an AbortSignal between the progress Cancel action, queued/chunked writes and web transactions; cancellation retains completed files and stops remaining selections. Why: dismissing a toast alone must never masquerade as cancellation.
- Mounted PDF documents do not block the import writer; media waits are abortable and metadata mutations are not held behind playback. Why: a 30-second wait per document chunk caused multi-minute imports.
- All selected-file import states update one stable notification, with the Cancel click preventing automatic dismissal until the writer acknowledges it. Why: separate start/cancel/success popups stacked over the reader.
- Optional per-document revision ranges use persistent virtual page slots for instant jumps and inclusive scroll bounds; canvas and iframe engines share the range contract without overwriting speed, dwell, route or loop preferences. Why: revising a chapter must not traverse thousands of earlier pages or disable reverse/loop behavior.
- Reader Notes keep a synchronous device-local recovery draft and serialized per-document IndexedDB writes that resolve only on transaction completion; close/rotation flushes pending edits. Why: clearing an 800 ms autosave timer on unmount lost newly typed notes.
- Full-page/landscape Notes use the reader's modal sheet, not a behind-the-reader desktop aside, and avoid transform entry animations during keyboard resizing. Why: landscape width changes must not hide or blink the composer.
- Offline PWA assets are generated by vite-plugin-pwa into the client environment's actual public output directory with no index.html fallback; only registerSW registers it and seeds the current HTML document. Why: Nitro changes the served directory on Vercel, while Lovable uses dist/client; a fixed output silently omits the worker from deployments.
- Lazy PDF slots retain their estimated height throughout canvas creation and disable browser scroll anchoring on the reader. Why: temporary zero-height pages shifted instant chapter jumps and made loading flash.
- Keep the browser boot module and CSS marked as package side effects. Why: declaring every module side-effect-free lets production tree shaking remove service-worker registration and other startup initialization.
- Keep optional folder-target defaults referentially stable. Why: allocating a fresh empty array restarts the count effect after every state update and hangs React 18 APK folder tests.
- Autoscroll reset stops both engines and clears only current-document overrides plus shared defaults; PDF validation prioritizes metadata and sheet sizing uses local rotation-frame coordinates. Why: prevent resumed stale settings, virtualized page-count shrinkage and rotated keyboard touch misalignment.
- Reader overlays never use a surface counter as a React key; surface swaps are passed as `surfaceKey` and only the page pill remounts. PDF slot heights come from real page sizes and width changes restore the page+fraction anchor. Why: rotation remounts paused autoscroll, wiped inputs and landed on the wrong page.
