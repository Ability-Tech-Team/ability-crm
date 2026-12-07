# Ability CRM

Ability CRM is Ability-Tech's commercial CRM product for independent client
organizations. It carries Amer CRM's screens (`../Amer-CRM`, `development`
branch), adapted to the Ability CRM backend, a copy of Amer CRM's backend
without SAP, Milango, or the API gateway. The backend's source is
`../ability-crm-api/` (this app's API is its `crm-api` service, prefix `/crm`),
and its changes are listed in `../ability-crm-api/docs/frontend-changes.md`.

Users sign in on Ability Portal; this app has no sign-in page. The backend's
HttpOnly `access_token` cookie is the session, and the backend's users, roles,
and privileges decide what each user sees and may do.

Read `../AGENTS.md` (shared project instructions) and `../docs/MIGRATION.md`
(recorded state, decisions, and the Ability CRM tracker) before working here.

## Local development

Requires Node.js 22.12 or newer (the Vitest 5 test runner; Next.js alone
needs 20.9 or newer) and npm. Verified with Node.js 22.23.2.

From `CRM/`:

```bash
npm --prefix Ability-CRM ci
cp Ability-CRM/.env.example Ability-CRM/.env.local   # lists the dev server's API
npm --prefix Ability-CRM run dev
```

Or from this directory: `npm ci`, then `npm run dev`.
To sign in, the Portal must run too: `npm run dev` from `CRM/` starts all
three apps. Open <http://localhost:9994>. Without the Portal's `ability_portal_session`
cookie you are sent to the Portal's sign-in page (port 9992) and brought back
afterwards. `/` opens the dashboard; `/ar` renders right-to-left.

| Task | Command (from this directory) |
| --- | --- |
| Lint (ESLint) | `npm run lint` |
| Type check (`tsc --noEmit`) | `npm run typecheck` |
| Unit tests (Vitest) | `npm test` |
| Production build | `npm run build` |
| Production server | `npm run start` |

### Local API proxy (`npm run dev` only)

- **Why:** the API's CORS lists only the deployed apps, and its `access_token`
  cookie (`SameSite=Lax`, on the API's host) never reaches a page on
  `localhost`.
- **How:** during `next dev`, the browser calls this app's own
  `/api/dev-proxy/crm/<n>` (the n-th address in `API_ALLOWED_URLS`), and `next.config.ts` forwards each call
  (`src/lib/devApiProxy.ts`). The backend's `access_token` cookie is then
  stored for `localhost`, where the Portal, Ability CRM, and Community Admin
  all receive it, so local runs need no CORS entry.
- **Same-origin only:** a request from another site (by `Sec-Fetch-Site`)
  doesn't match the rewrite and gets a 404.
- **`auth/...`** (sign-out, change password, password reset) skips the
  rewrite and goes through
  `src/app/api/dev-proxy/crm/[index]/auth/[...path]/route.ts`
  (`src/lib/devAuthProxy.ts`), with the same rules. It removes the cookie's
  `Domain`: since 2026-12-07 the backend sets it for `.ability-tech.com`,
  which a browser ignores on `localhost`. Outside `next dev` it answers 404.
- **Builds:** `next build` and the container have no rewrites; deployed, the
  browser calls the backend directly. Socket.IO still connects to the API itself; the proxy forwards HTTP
  calls only.
- **Browsers:** checked in Edge. Safari may refuse the backend's `Secure`
  cookie on `http://localhost`; use Chrome, Edge, or Firefox.

## Environment

| Variable | Local value | Purpose |
| --- | --- | --- |
| `API_ALLOWED_URLS` | `https://api-prd.ability-tech.com/crm` (the dev server) | The Ability CRM API addresses this app accepts from the sign-in (`platforms[crm].apiUrl`), comma-separated. An unlisted address is never called. `https:`, or `http:` for loopback and private-network hosts |
| `PORTAL_URL` | `http://localhost:9992` | Where users sign in |
| `MEDIA_ALLOWED_HOSTS` | empty | Extra `https` hosts the media proxy may fetch private files from |

All three are server-only and read at runtime, so one build serves every
environment. Deployed, the API must list this app's origin in its
`CORS_ALLOWED_ORIGINS`; local runs use the proxy. This app
never uses Amer CRM's API URL, cookies, or secrets. Keep real values in the
ignored `.env.local` and add sanitized keys to `.env.example`.

## Sign-in and session

- **The Portal signs users in** (portal backend, `POST /portal/auth/login`). The
  backend sets the HttpOnly `access_token` cookie; the API checks it on every
  call.
- **`ability_portal_session`**: the Portal also stores the sign-in answer's
  `session`, `client`, and `platforms` (base64url JSON) in this cookie,
  because only the Portal receives that answer. This app reads it on the
  server (`src/lib/session.ts`, `src/lib/sessionDetails.ts`) for display
  (user, role, project, safe, the client's name and logo) and for the
  client's API address. It never grants access.
  - A session whose `platforms` lacks `crm` gets a "not available" page.
  - The API address is `platforms[crm].apiUrl`, used only when it is listed
    in `API_ALLOWED_URLS`; otherwise the app shows "not set up" and calls
    nothing. `SessionProvider` hands it to the browser's client
    (`src/lib/apiConfig.ts`) before the first request.
- **`src/lib/http.ts`** (axios) classifies every answer by `statusCode` and
  `message_code` (`src/lib/apiErrors.ts`):
  - 401: back to the Portal's sign-in;
  - 403 `AUTH_PASSWORD_CHANGE_REQUIRED`: the forced password change;
  - 403 `NO_PERMISSION` and 429: the message;
  - the maintenance flag: the maintenance page.
- **`src/components/SessionGate.tsx`** loads the dropdowns, the permission
  tree, and the privilege catalogue; without them nothing is shown.
  `AppRouteGuard` denies any route the tree doesn't allow, or that has no rule
  in `src/lib/currentUserPrivileges.ts`.
- **Logout**: `POST /auth/logout`, then the Portal's sign-in.

## Container

To run the app as a standalone container on a server with Docker and curl,
from this directory:

```bash
cp .env.example .env.production   # this server's values, without quotes
npm run docker:prod:update
```

| Command | What it does |
| --- | --- |
| `npm run docker:prod:update` | Builds a new image, checks it in a private preview container, then switches port 9994 to it. The running container serves until then and comes back if the new one doesn't answer. Also does the first deploy |
| `npm run docker:prod:build` | Builds the image only |
| `npm run docker:prod` | (Re)starts the container from the last image, e.g. after changing `.env.production` |
| `npm run docker:prod:logs` | Follows the container's logs |
| `npm run docker:prod:stop` | Stops and removes the container; the images stay |

- **Image:** the `Dockerfile` builds the standalone server on Node.js 22
  Alpine (`NEXT_OUTPUT=standalone`; `npm run build` keeps the regular output
  for `next start`). It runs as the unprivileged `node` user on port 3000
  inside the container.
- **Settings:** the image holds no env file (`.dockerignore`). The container
  reads `.env.production` when it starts (`docker run --env-file`), so one
  image serves every environment. Docker reads the file literally, so write
  values without quotes; the script refuses quoted ones.
- **Readiness:** `GET /aws/health-check`, for the script's switch and the
  image's `HEALTHCHECK`.
- **Options:** `PORT` (host port, default 9994), `ENV_FILE` (default
  `.env.production`), `IMAGE` and `NAME` (default `ability-crm`),
  `STARTUP_TIMEOUT` (60 seconds), and `KEEP_RELEASES` (3), e.g.
  `PORT=8080 npm run docker:prod:update`.
- **Releases:** each image is tagged `ability-crm:<UTC time>-<commit>` and
  `ability-crm` (the last one built or deployed); the 3 newest release tags are
  kept. To go back by hand:
  `docker tag ability-crm:<older tag> ability-crm && npm run docker:prod`.
- **Network:** `docker build` downloads the npm packages (SheetJS from
  `cdn.sheetjs.com`).
- **Behind a load balancer or reverse proxy** that terminates HTTPS, forward
  `Host` (or `X-Forwarded-Host`) and `X-Forwarded-Proto`. The app builds the
  addresses it sends users back to from them.

## Structure

Amer CRM's layout, kept route by route: `src/app/[locale]/(app)/<module>/`
(`page.tsx`, `hooks/`, `components/`, `schema.ts`, `types.ts`, `utils.ts`),
API calls in `src/services/`, shared UI in `src/components/`, and state in
`src/store/`. Imports use the root-based alias `@/src/...` (`"@/*": ["./*"]`).

- `src/app/[locale]/(app)/layout.tsx`: reads the session cookie, then the
  client shell (`AppShell`: header, sidebar, `SessionGate`).
- `src/proxy.ts`: locale routing, and the redirect to the Portal's sign-in
  for visits without the session cookie. It returns to the page at the
  address the browser used (`requestOrigin` in `src/lib/portal.ts`), not the
  server's own address.
- `src/app/aws/health-check/route.ts`: `GET /aws/health-check` answers 200
  with `{"status":200}` for the load balancer, as in Amer CRM; no locale,
  no session, no API call.
- `src/app/api/branding/logo/route.ts`, `src/services/branding.ts`: the
  client's logo. `GET /branding` signs its link for 60 seconds, so each
  request fetches a fresh one and redirects to it.
- `src/app/api/media/route.ts`: private media proxy for previews and
  downloads. It fetches the API's presigned links without credentials, from
  the session's API host, S3, or `MEDIA_ALLOWED_HOSTS`, for this app's own
  pages only. It doesn't need the API's `access_token`, which stays on the
  API's host when deployed.
- `messages/en.json`, `messages/ar.json`: this app's catalogs. The `apiCodes`
  namespace holds the wording for `message_code`s.
- `test/server-only.ts`: stands in for `server-only` in unit tests.
- `Dockerfile`, `.dockerignore`, `scripts/docker.sh`: the standalone
  container and the `docker:prod:*` scripts (see [Container](#container)).

## Repository

Since 2026-11-12 this directory is a folder of the `CRM/` monorepo
(`Ability-Tech-Team/ability-mono-repo`), with Community Admin and Ability
Portal. It shares no history or remote with Amer CRM or the backend
(`../ability-crm-api`), which are separate repositories. Run Git from `CRM/`
and keep each commit to this folder (`../README.md`, Repositories).
