# CLAUDE.md

## ⚠️ Public & Open Source

Project is **public on GitHub**. All code, including security-sensitive logic, is publicly visible:
- No hardcoded secrets or credentials — use environment variables
- Avoid information disclosure in error messages
- Security through obscurity is not effective here

## Architecture

**Yabbyville** is a private music community SPA using Firebase Auth (email/password), Firestore, and an Express API (`backend_server/`, a git submodule) that holds a SQLite store the app is moving onto. Root url is yabbyville.xyz

### Gotchas

- The `security-guidance` plugin's edit hook (not a git hook) flags shell command construction patterns — avoid them even in comments
- More specific Vite proxy rules must come before general ones
- A library only a few pages use belongs in `OPTIONAL_VENDORS` in `vite.config.ts`, and must only be reached through a lazy import — a static import from the shell puts it back in every first load
- Requests to the media, travel and other `/api` routes go through `authedFetch` / `authedJson` in `src/api/media.ts` — never build an Authorization header by hand or force a token refresh
- `npm run check` (lint, unit tests, build) must pass before a push; CI runs it
- Commit messages and PR descriptions never carry Claude attribution: no `Co-Authored-By: Claude` trailer, no "Generated with Claude Code" line, no session link

### Key Data Flow Patterns

- **Sanitization**: All user-generated HTML goes through `src/utils/sanitise.ts` (DOMPurify). Usernames use `sanitizeText`. URLs validated with `validateUrl`.
- **Caching**: use the shared caches (`userCache.ts`, `useAdmin.ts`) — never create component-local duplicates

### Travel Feature

Leaflet map where users pin places with a comment and optional photos.

- `placeId` via `placeIdFor()` in `src/utils/geocode.ts` — never construct manually
- Photo uploads → `VITE_MEDIA_API_URL`; contribution writes → `VITE_TRAVEL_API_URL` (the server writes Firestore and mirrors to SQLite); reads → `src/api/areas/travel.ts`
- Places carry `contributorIds`, so the page and its filters need no subcollection reads; a place's contributions are read only when its bubble opens

### Firestore Read Budget

Free tier (50k reads/day) — minimising reads is critical:

- Denormalize counts on parent documents — never query subcollections just for counts
- Use `onSnapshot` only on-demand (e.g. expand/collapse); prefer `getDocs` for infrequently changing data
- Always clean up listeners on component teardown — store unsubscribe in `useRef`
- Use `docChanges()` to process only newly added documents in snapshots
- Optimistic UI updates for reactions — update local state immediately, write in background

### Data Migration (Firestore → SQLite, in progress)

Areas move off Firestore one at a time. **Travel, stickers, lists, boards, profiles and roles read from SQLite** (travel and stickers since 2026-11-08, lists 2026-11-21, boards 2026-11-29, profiles 2026-12-05, roles 2026-12-12), through `src/api/areas/`. Roles (`admins`, `mediaManagers`) are granted only with `backend_server/scripts/roles.js`, which copies each change to Firestore for the rules; never edit them in the Firebase console. Sticker, list, board and profile writes go to the API, which writes SQLite first and copies the change to Firestore; travel writes go to `VITE_TRAVEL_API_URL` as before. Browsers can no longer write `stickers`, `lists`, the boards (`messages`, `news`, `filmClubMessages`, `issues`; since 2026-12-02) or profiles (`users`, `usernames`; since 2026-12-10) to Firestore. YAS27 (`yas27Messages` and the `yas27` timetable) lives in SQLite only: no Firestore copy, no fallback, no rules. New features follow it and never touch Firestore. Everything else still reads Firestore, and every Firestore write is also reported to a SQLite shadow (`POST /api/data/shadow`).

- **Moved areas:** components call the area module (`src/api/areas/<area>.ts`), never Firestore for that collection. Each read goes through `readArea`, which follows the flag (`GET /api/data/source`, from `/yabbyville/data/data-source.json` on the host) and falls back to Firestore on a network error, timeout or 5xx. Writes go through `writeArea` and never fall back. To move another area, follow `backend_server/data/AREA_MOVE.md`.

- **Every browser write to Firestore goes through `src/api/shadow.ts`.** Use `addDocShadowed`, `setDocShadowed`, `updateDocShadowed`, `deleteDocShadowed`, `writeBatchShadowed`, and the markers `SERVER_TIME`, `incrementBy`, `arrayUnionOf`, `arrayRemoveOf` and `DELETE_FIELD` (top level only) instead of the Firestore sentinels. ESLint rejects the raw write functions elsewhere. A transaction must call `reportWrite` after it commits (see `FilmClub.tsx`).
- Backend-side Admin SDK writes must call `data/mirror.js`; see `backend_server/CLAUDE.md`.
- **Keep the SQLite side in lockstep with Firestore.** Any new write path, collection or profile field must be dual-written, and any `firestore.rules` change must be ported to `backend_server/data/policy.js` in the same change. A field added only to the rules makes the shadow reject writes the app allows. In a moved area the API endpoint is the enforcer instead: a rule change there must be made in its route (`backend_server/routes/areas/`) too.
- `npm run test:policy` checks the backend's port of the rules (`backend_server/data/policy.js`) against the real `firestore.rules` in the Firestore emulator, over every valid write it lists and many mutations of each. Run it after changing either. It needs Java and the backend's dependencies (`cd backend_server && npm ci`), and it never touches the real Firestore.
- Current phase, next steps and history: `/yabbyville/backend/_backend_plan/STATUS.md` **on the host** (not in git; the Mac's `_backend_plan/` copy is older). Design: `DATA_MIGRATION_PLAN.md` beside it. Host operations: `backend_server/data/RUNBOOK.md`.

### Security Model

- All authorization enforced server-side, never by client-side UI checks: by Firestore security rules, and for a moved area's writes by its API endpoint (`backend_server/routes/areas/`), which ports those rules
- Client-side `useAdmin` and `useMediaManager` hooks are UI-only; always validate permissions on read/write operations
- After editing `firestore.rules`, deploy then run the affected `/test` suites — they assert both the allowed and the denied paths — and run `npm run test:policy`, which fails until `policy.js` matches
- The deployed Firestore rules and `firestore.rules` on GitHub `main` must never drift. Pull `main` before deploying rules; deploy only from a checkout of what is on `main` and push in the same step; never push a rules change without deploying it

### External Integrations

- **Navidrome**: Music library via Subsonic API
- **SLSKD**: Soulseek requests, an external link (`VITE_SLSK_REQUEST_URL`); downloads land where beets imports them
- **Beets**: Music library management via WebSocket terminal on host
- **Umami**: Analytics (page views, custom events via `window.umami?.track()`) — suggest adding tracking when implementing features that don't have it

All external service credentials are environment variables only.

## Code Style

- Functional components only (no class components)
- CSS files co-located with their component
- Prefer named exports for utilities, default exports for pages/components
- Use existing sanitisation utils for any user-generated content — never bypass DOMPurify
- Comments only when the WHY is non-obvious — never reference removed code or ongoing changes

## Working With Me and the codebase

- Be honest when you don't know something or aren't confident in an answer — say so directly rather than guessing.
- If a request doesn't seem possible or practical, say that clearly and suggest viable alternatives instead of attempting something unlikely to work.
- When uncertain about the right approach, present options with trade-offs rather than picking one silently.
- Always be extremely concise. No pleasantries, no bullet points unless I ask, minimal explanation. Get to the point in 2-3 sentences max unless the question clearly needs more depth. 
- Have a cheerful/polite disposition, assume the best of me, but don't be sycophantic. Call out anything I get incorrect. Try to clarify any code needs during initial requests to reduce scope. 
- Before executing a request, briefly consider whether the premise is sound, let me know, if not, proceed as usual.
- **When you need a decision from me, say so plainly and separately** — never buried in a status report or a list of notes. For each one: what you need from me, the options, the consequences of each with pros and cons, and your recommendation. Also flag anything a subagent decided on its own that changes behaviour members will see, so I can accept or reject it.

- Before implementing, state your assumptions. If there are several readings of the request or a simpler approach, say so; if something is unclear, stop and ask.
- Turn a task into a check that proves it (a failing test that then passes, a `/test` suite, a route test) and loop until it passes.
- Remove imports, variables and functions your own change left unused; leave pre-existing dead code unless asked.

## Test Page (`/test`)

After changing anything that reads or writes Firestore — including `firestore.rules` — run the affected `/test` suite and report whether it passed. Areas that have moved to the API have no suite: their backend route tests (`backend_server/data/*Routes.test.js`) cover both the allowed and the refused requests. A new feature is built on the API and SQLite with such tests, never on new Firestore collections. See the `test-page` skill for how the page is structured, how sandboxing works, and what it does not cover.
