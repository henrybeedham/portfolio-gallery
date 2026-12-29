# AGENTS.md

Guidance for AI coding agents working in this repository. Read `README.md` for what the app does
from the owner's side, and `DESIGN.md` before any UI work.

## What this is

A self-hosted photography site for one photographer. It has a public portfolio, private client
galleries (password, expiry and downloads), and an admin area that also handles jobs, PDF invoices
and analytics. It runs as one Node process with Postgres (a server, or PGlite embedded in `DATA_DIR`)
and is deployed as a Docker container, with Compose running Postgres beside it.

## Commands

Bun is the package manager. Node (22 or later) runs the build and the server.

```sh
bun install
bun run dev        # Vite dev server on :5173; data goes to ./data
bun run check      # svelte-kit sync + svelte-check (types and Svelte warnings); this is the main gate
bun run lint       # prettier --check .
bun run format     # prettier --write . (also sorts Tailwind classes)
bun run ui:add tabs  # add shadcn-svelte components to src/lib/components/ui (see Components)
bun run db:generate  # after changing src/lib/server/schema.ts: writes the next migration to drizzle/
bun run build && bun run start   # production build, served by server.js on :3000
bun run test                     # unit tests (Vitest), about two seconds
bun run test:integration         # HTTP tests against the production build (build first)
bun run test:e2e                 # Playwright browser tests against the production build (build first)
bun run test:all                 # build, then all three
docker compose up -d --build     # the real deployment
```

To verify a change, run `bun run check`, `bun run lint` and `bun run test`; for anything touching
routes, the server or the UI, also `bun run build` and the integration and browser tests (see
Tests). Then exercise the change in the running app. To test against throwaway data, point
`DATA_DIR` somewhere else and set a password:
`DATA_DIR=/path/to/scratch ADMIN_PASSWORD=some-long-password bun run dev`. Without
`ADMIN_PASSWORD`, one is generated into `$DATA_DIR/.admin-password`. The admin login is at
`/admin/login`.

Prettier settings: tabs, single quotes, no trailing commas, print width 100. `DESIGN.md` isn't
Prettier-formatted, so it's in `.prettierignore`; leave it alone unless asked.

## Tests

- **Unit** (`tests/unit`, Vitest through the SvelteKit plugin, so `$app/env` resolves). Each file
  gets its own empty `DATA_DIR` and an in-memory PGlite database (`tests/unit/setup.ts`, which
  awaits `ready()` before the file is collected), so server modules are tested for real against
  Postgres. Builders for albums, photos (generated with sharp in
  `tests/fixtures/images.ts`, no binary fixtures), jobs and invoices are in `tests/unit/helpers.ts`.
- **Integration** (`tests/integration`): one `node server.js` on a throwaway `DATA_DIR`
  (`tests/server.ts`) with the embedded database, or the Postgres in `TEST_DATABASE_URL` (CI runs
  both), driven over HTTP by `client.ts`. Each `Client` sends its own
  `X-Forwarded-For`, so the per-address rate limits don't trip between tests. The video tests need
  ffmpeg and are skipped without it.
- **Browser** (`tests/e2e`, Playwright): the admin in desktop Chromium, the public site in desktop
  Chromium and an iPhone-sized WebKit. `auth.setup.ts` signs in once; data is set up through the
  admin's API (`helpers.ts`).
- **Docker**: `tests/docker/smoke.sh <image>` checks a built image starts, turns healthy, signs in,
  has ffmpeg, runs unprivileged and stops cleanly.
- **Guards that grow with the app**: `tests/integration/auth.test.ts` finds every endpoint under
  `src/routes/admin` and checks it refuses a signed-out request, and `tests/unit/albums.test.ts`
  checks every top-level route is in `RESERVED_SLUGS`; `tests/unit/mcp.test.ts` checks no MCP tool
  deletes anything and runs every read-only tool. Add tests beside the module or route you change.
- **CI** (`.github/workflows/ci.yml`) runs all of it on every pull request and push to main. The
  image is published (`docker.yml`, called from CI) only once everything passes.

## Stack details that differ from the defaults you'd assume

- **SvelteKit 3 and Svelte 5.** Runes mode is forced for all project files (`vite.config.ts`), so
  use `$state`, `$derived`, `$props` and `$effect`, and `$app/state` rather than `$app/stores`.
- **Imports.** Code imports through Node subpath imports with `.js` extensions, e.g.
  `import { get } from '#lib/server/db.js'`. `$lib` is not used.
- **Tailwind CSS v4 and shadcn-svelte** (bits-ui underneath). Tailwind runs through
  `@tailwindcss/vite`; there's no `tailwind.config`. The components live in
  `src/lib/components/ui`, restyled to `DESIGN.md`, and their colours are the theme's own
  properties (see Components below). `cn()` is in `src/lib/cn.ts`.
- **Environment variables.**
  - The app's variables are declared in `src/env.ts` with `defineEnvVars` and imported from
    `$app/env/private`, and only `src/lib/server/config.ts` imports them. Add new app variables
    there, not via `$env/...`.
  - The server-level settings (`PORT`, `HOST`, `ORIGIN`, `TRUST_PROXY`, `XFF_DEPTH`,
    `BODY_SIZE_LIMIT`) are read in `server.js`.
- **`server.js`** is the production entry point. It wraps the adapter-node handler and does
  three things:
  - It trusts `X-Forwarded-*` headers only from proxies on private networks, and passes the client
    IP to SvelteKit in `x-gallery-client-ip`.
  - It caps request bodies at 1 MB except on the paths in `LARGE_BODY_PATHS`. **A new upload
    endpoint must be added to that list.**
  - It shuts down gracefully.
- **CSP** is set in `vite.config.ts`. Scripts are allowed by hash (not a nonce, so pages a CDN
  keeps stay valid); inline styles are allowed; `object-src` is `'none'`. That last one is why the invoice preview is an iframe pointing at a
  server URL rather than a blob or object URL.
- **`src/hooks.server.ts`**:
  - Rejects cross-origin non-GET requests by checking `Origin`, and form posts (form or no content
    type) without one. This replaces SvelteKit's own CSRF check, which is off
    (`csrf.trustedOrigins: ['*']` in `vite.config.ts`) because it refuses Origin-less form posts,
    which is how MCP apps call the OAuth token endpoint. `CROSS_ORIGIN_PATHS` (`/oauth/register`,
    `/oauth/token`) are exempt; they use no cookies.
  - Sets `locals.isAdmin`.
  - Gzips HTML and JSON responses.

## Where it runs

- **A server** (Docker, `bun run start`, `bun run dev`): one long-running process. Shared state is in
  memory, background work just carries on, ffmpeg makes video previews, and `server.js` wraps the
  handler. The pages `shareWithVisitors` marks are kept in memory (`page-cache.ts`), except in dev.
  Every database write clears them unless `changesPages` knows it doesn't show on public pages: a
  new counter or private table on a visitor's path goes there. Shuffled views aren't kept unless
  the address has the seed.
- **Serverless** (Vercel; `runtime.ts`'s `serverless`, from `VERCEL` or `GALLERY_SERVERLESS`): many
  short-lived instances. `vite.config.ts` builds with adapter-vercel when `VERCEL` is set
  (`maxDuration` 300s). The differences are kept to a few modules:
  - `ephemeral.ts` holds short-lived shared state (rate limits, one-time OAuth codes and passkey
    challenges, visitors seen in the last half hour, invoice previews, upload progress, jobs): a
    `Map` on a server, the `ephemeral` table on serverless. Never keep such state in a module-level
    variable.
  - `jobs.ts`: define a job kind with `defineJob` (items are plain data). A server runs it in the
    background; on serverless each poll of `/admin/api/jobs/[id]` works through it for 20 seconds
    under a lease. Import every job module in that route.
  - `background(promise)` (runtime.ts) is for work after the response; on Vercel it's `waitUntil`.
  - Public pages are kept by Vercel's CDN (`cdn.ts`): loads call `shareWithVisitors(event,
{ expiresAt, seed, images })` for responses that are the same for every visitor (never for admins,
    previews or password-protected albums). `images` is every image in the page: signed URLs in it
    limit how long it's kept. `purgeIfChanged()` empties them after any request or `background()`
    work that wrote something `changesPages` (`page-cache.ts`) says could show on a public page.
    Admin links on public pages also read the `gallery_admin` hint cookie
    (`admin-hint.svelte.ts`), since a CDN copy can't know who's asking. The function doesn't gzip
    there; the CDN compresses.
  - Thumbnails of albums anyone may see, in a Blob store, come from `/media/…` and are kept by the
    CDN too (`openImages`, `keptImage`), tagged by album; everything else gets signed URLs. Call
    `forgetImages(albumId)` in anything new that takes photos away or narrows who may see them.
  - The function runs in the database's region: `vercel-region.ts` reads it from the host in
    `DATABASE_URL` at build time (`FUNCTION_REGION` overrides it). Vercel's default is Washington,
    D.C., and every query pays the distance, so also ask for independent queries together with
    `Promise.all`.
  - Uploads in pieces (`upload-receiver.ts`) are 4 MB there, kept in the storage between requests and
    joined in `/tmp`; the Lightroom plugin asks `/api/lightroom` for `chunkSize`. Request bodies are
    limited to 4.5 MB, so anything larger goes in pieces or straight to the storage.
  - No `DATA_DIR`: storage must be S3 or Blob, temporary files go in `os.tmpdir()` (`tempDir()`),
    and `DATABASE_URL` is required (the error is shown on every page until it's set).
  - No ffmpeg: video posters come from the browser (`video-poster.ts`), and previews aren't made.
  - The configuration snapshot is checked against the `revision` row every few seconds.
- The bundled fonts come through `import.meta.glob` (`fonts.ts`): WOFF2 as static assets, the WOFF
  that PDFKit and fontkit need inlined. Don't read package files from `node_modules` at run time;
  they aren't in a Vercel function.
- **Updates** (`updates.ts`, `/admin/settings/updates`). A published Docker image knows its commit
  (`GALLERY_COMMIT`, a build arg from `docker.yml`); the page and the sidebar badge say when `main`
  has moved on (GitHub's public compare API, no token), with the pull command. Builds from a
  checkout aren't checked. Vercel's Deploy button copies the repository rather
  than forking it, so a deployed copy can't sync. When Vercel's `VERCEL_GIT_*` variables say the
  site was built from a GitHub repository other than this one, the admin gets an Updates page: with a
  fine-grained token (Contents: write, the `updates` settings row, in `LOCAL_SETTINGS`), it compares
  the copy's files with `UPSTREAM`'s `main` and writes one commit that makes them match, through the
  Git Data API (text inline in the tree, other files as blobs, checked before the ref moves).
  `.github/` is never compared or written (Vercel leaves it out, and it needs another permission).
  Each commit ends with `Upstream: owner/repo@sha`, which later checks use to list what's new.
  Checks are kept in `ephemeral` for an hour; the sidebar only reads the last one.
- `tests/vercel/serve.mjs` runs the Vercel build locally and `tests/vercel/smoke.mjs` drives it
  (CI's `vercel` job).

## Layout

- **`src/lib/server/`**: all server logic, one module per domain (`albums`, `photos`, `images`,
  `auth`, `access`, `themes`, `bookings`, `invoices`, `invoice-pdf`, `insights`, …). Route files
  stay thin and call into these.
- **`src/lib/`**: code shared with the browser: `types.ts`, `utils.ts` (date and format helpers),
  `money.ts`, `sort.ts`, `download.ts`, `color.ts` (OKLab colour maths) and `theme-colors.ts` (how a
  theme's colours are derived; the theme editor uses it too).
- **`src/lib/components/`**: public components.
  - `ui/` holds the shadcn-svelte components (see Components).
  - `admin/` holds the admin components (`MoneyInput` is an `Input` with a £ before it, and
    `stat-class.ts` the classes for the strips of figures atop the dashboard, jobs, invoices and
    analytics). `admin/appearance/` holds the theme swatches, scheme picker, colour fields and
    editor preview.
  - `charts/` holds hand-rolled SVG charts, with their shared classes in `charts/styles.ts`.
- **`src/lib/themes/`**: the built-in theme JSON files, their schema and format docs.

## Routes

**Public**

- **Pages:** `/` (home, with the enquiry form's `enquire` action) and `/[slug]` (an album, with a
  password `unlock` action). The homepage lists every album with `show_on_home`, under the featured one
  (`featuredAlbumId` in the site settings, chosen under Settings → Homepage, not on the album).
- **Photo viewer:** `Lightbox.svelte` is the only one. The album and home pages open it with shallow
  routing (`PageState.lightbox`). Each photo also has its own URL at `/[slug]/photo/[id]`, for
  reloads and shared links, which renders the same viewer.
- **Album endpoints:** `/[slug]/photos` returns JSON pages for infinite scroll; `/[slug]/download`
  streams a ZIP (resumable: `zip.ts`); `/[slug]/view` counts a view, or with `{ photo }` a photo
  opened in the viewer. The album page posts to it once it's shown (`afterNavigate`, with
  `sendBeacon`/`visitDetails` from `src/lib/beacon.ts`, which send the referrer and any
  `utm_source`/`ref` tag), so hover-preloading a link doesn't count; don't count views in a `load`.
  `/site/view` does the same for the homepage. The lightbox's `onseen` fires after a photo has been
  shown for 1.5s.
- **Images:** `/media/[key]/[variant]` (`thumb|medium|original`) and `/site/hero/[size]`.
- **Fonts:** `/site/fonts/[id]/[file]` serves the bundled fonts' WOFF2 subsets and uploaded font
  files (`fonts.ts`).
- **Lightroom API:** `/api/lightroom/…`, used by the Lightroom Classic plugin. It's authorised by
  an API token (`Authorization: Bearer gal_…`, `api-tokens.ts`), not the session cookie, so every
  endpoint calls `requireToken(event)` from `lightroom.ts`.
- **Widget API:** `/api/widget` returns the summary the iPhone widgets show (`widget.ts`). The widgets
  are a Scriptable script, `scriptable/Gallery.js`, bundled like the Lightroom plugin and copied from
  `/admin/widgets` with the site's address (and a fresh token) filled in (`widget-script.ts`). It
  takes a **widget** token: API tokens have a `scope`, `full` (Lightroom, `requireToken(event)`),
  `mcp` (the MCP server), `app` (the iPhone app) or `widget` (read-only, `requireToken(event, 'widget')`). `WidgetPreview.svelte` mirrors the
  script's layouts for the admin page; change both together.
- **iPhone app API:** `/api/app/v1/…`, for the app in `ios/` (see iPhone app below).
- **Search engines.** Only albums reachable from the homepage are indexed: `isIndexable()` in
  `albums.ts` (public, listed on the homepage or featured, no password, not expired). Every other
  album is link-only, so its pages send `noindex` (meta tag and `X-Robots-Tag`) and so do its images
  on the media route. `/sitemap.xml` lists only indexable albums, with their photos as image entries,
  and `/robots.txt` (a route, not a static file) never names albums, so link-only addresses aren't
  given away.
- **MCP:** `/mcp` (see MCP below), with OAuth at `/.well-known/oauth-protected-resource[/mcp]`,
  `/.well-known/oauth-authorization-server` (also `/.well-known/openid-configuration`),
  `/oauth/register`, `/oauth/token` and the consent page `/admin/oauth/authorize`.
- **Other:** `/site/calendar/[token].ics` (the jobs feed), `/robots.txt`, `/sitemap.xml` and
  `/healthz`.
- **Album slugs live at the root.** Any new top-level route must be added to `RESERVED_SLUGS` in
  `src/lib/server/albums.ts`.

**Admin**

- **Pages** live under `src/routes/admin/(app)/`. Its `+layout.server.ts` redirects anyone who isn't
  signed in to the login page.
- **JSON endpoints** live under `src/routes/admin/api/`. The layout guard doesn't cover them, so
  **every endpoint calls `requireAdmin(locals)` itself** (`src/lib/server/guard.ts`).
  - POST bodies look like `{ action: 'set-flag', … }` and are dispatched with a `switch`.
  - On the client, call them with `api()` from `admin/feedback.svelte.ts`, then
    `invalidate('admin:…')`, using the key that the page's load registers with `depends()`.
  - Use `feedback.toast()` and `feedback.confirm()`, never `alert` or `confirm`.
- **Page-level forms** (settings, album form, job form) use SvelteKit form actions with
  `use:enhance`.
- **The sidebar** (`admin/nav.ts`, drawn by the `(app)` layout) is a Dashboard link and collapsible
  sections: Work (open to begin with), Apps and Settings. Which are open is the `admin-nav` cookie,
  so the page arrives drawn that way; arriving on a page opens its section. A section's badge
  (unread enquiries, a new version, open errors) shows on its heading while it's closed.
- **Settings** pages all live under `/admin/settings/`: General (the old tabbed page), Features,
  Appearance, Storage, Backups, Updates and Errors.

## MCP

- **`/mcp`** is a Model Context Protocol server (`mcp.ts`): Streamable HTTP without sessions or
  streaming. Each POST is one JSON-RPC message (or a batch) answered with JSON; notifications get
  202; GET and DELETE get 405. It speaks protocol versions 2024-11-05 to 2025-11-25.
- **Tools** live in `mcp-tools.ts`, each with a JSON Schema, annotations and a `run`. They reuse the
  admin's parsing (`parseAlbumForm`, `parseBookingForm`, `parseInvoice`), so MCP follows the same
  rules as the forms. Throw `ToolError` for a problem the model can fix; it comes back as
  `isError`. **No tool deletes anything**; keep it that way. When you add an admin feature, add or
  extend a tool for it. Money goes out as `{ pence, formatted }`; invoice rates come in as pounds.
- **Auth.** Every request needs `Authorization: Bearer gal_…`, an API token with scope `mcp` (or
  `full`). Without one, a 401 with `WWW-Authenticate: Bearer resource_metadata=…` starts OAuth.
- **OAuth** (`oauth.ts`) is stateless: dynamic registration returns a client id that is the
  client's name and redirect URIs, signed with the session secret; the authorisation code is a
  signed five-minute payload, used once (in memory). PKCE S256 is required. Redirects may be https,
  loopback http (any port) or an app scheme. The token is an ordinary `mcp` API token named after
  the app, listed and revoked under Apps → MCP (`/admin/mcp`).
- **The consent page** returns the app's redirect as data and navigates with script, because the
  CSP's `form-action 'self'` also covers a form's redirect. A bad request is explained on the page,
  never redirected to the app: anyone can register any address.

## Features

Parts of the app can be turned off under Settings → Features and in the setup wizard: `jobs`,
`invoices`, `enquiries`, `analytics`, `lightroom`, `app`, `widgets` and `mcp` (`src/lib/features.ts`).
Galleries are always on. They're `SiteSettings.features` (so `data.settings.features` is on every
page), read on the server with `featureOn()`. A feature that's off must leave no trace:

- **Endpoints**: `featureForPath()` (`server/features.ts`) maps addresses to features, and the
  handle hook answers 404 for any of them while it's off. Admin pages are let through to their
  `+layout.server.ts`, which calls `requireFeature()` for the themed 404. **A new route belonging
  to a feature goes in `PATHS`** (and `tests/unit/features.test.ts`).
- **Everything else** checks the setting: the sidebar (`nav.ts`), ⌘K search (pages and
  `searchIndex`), the dashboard, other features' pages (job fees and stages without invoices,
  `stageOf(b, invoices)`; job links on invoices and albums; analytics tabs), MCP (each tool's
  `features`, `availableTools()`, and the server's instructions), widgets (`shownKind()` in
  `widget-kinds.ts` and the Scriptable script), the Lightroom plugin's job menu
  (`/api/lightroom/jobs` says `enabled`) and copy that mentions it.
- Data is never deleted, and hidden fields keep their values (a job's billing address is posted as
  a hidden input, an invoice keeps its job links).
- With Analytics off, views and downloads are still counted, but where visits come from and on
  what device isn't recorded.
- Enquiries replaced the old `enquiryForm` setting; a stored `enquiryForm` decides Enquiries until
  Features is saved.

## Errors and observability

- `errors.ts` keeps every unexpected error in `error_reports`, one row per kind (`fingerprint`:
  source, type, message without numbers, first frame of the app's own code), counted, listed under
  Settings → Errors (`/admin/api/errors`), over MCP (`list_errors`, `get_error`,
  `mark_error_fixed`) and left out of backups. A new kind, or one marked fixed
  that comes back, is sent with `notify()` (at most six an hour, while the `error` kind of notification is on).
- They come from `handleError` in `hooks.server.ts` (only `kind: 'unknown'`; the visitor sees a
  `reference`), unhandled rejections, failed `background()` work and, from browsers,
  `hooks.client.ts`, which posts to `/site/errors` (rate-limited; extension and cross-origin noise
  is dropped). `recordError` never throws. Browser errors have their own, smaller allowance in the
  list, so made-up ones can't push out the server's.
- Requests that got no answer (`load-failures.ts`) aren't reported: a lost connection, or a page from
  before a deploy asking for code files that have gone. A page that can't start without its code
  reloads once, and is only reported if that fails while the server runs the same version. Catch a
  failed `import()` in a component and fall back to a full page load, as `AlbumView` does.
- `SENTRY_DSN` also sends each one to Sentry, GlitchTip or Bugsink (`sentry.ts`, the envelope
  protocol by hand; no SDK).
- Tracing: `tracing.server` is on in `vite.config.ts`, so SvelteKit makes OpenTelemetry spans;
  `src/instrumentation.server.ts` sends them over OTLP only when `OTEL_EXPORTER_OTLP_ENDPOINT` is
  set. `server.js` imports the built instrumentation before the handler and flushes it on
  shutdown. `LOG_FORMAT=json` makes `server.js` write the console as JSON lines.

## iPhone app

- **The app** (`ios/`, Swift 6 and SwiftUI, iOS 26 and later) runs a site from an iPhone or iPad: all
  of the admin, and the public pages as visitors see them. It works with any site; nothing about one
  site or owner is in it. `ios/README.md` says how to build, sign and test it.
- **Its API** is `/api/app/v1/…` (`src/routes/api/app/v1/routes.ts`), one table of addresses, each
  the admin's own `load`, form action or endpoint run through `adapt.ts` (`view`, `submit`, `as`).
  Write the logic for the website and add a line to the table; never write it twice. The hook lets a
  request in with an `app` token, and nothing else there uses the session cookie.
  `tests/integration/app.test.ts` checks every address in the table refuses anyone else.
- **When you add an admin feature**, add its address to the table and its screen or control to the
  app, as with MCP. Changing what a `load` returns can break copies of the app that are already
  installed: add fields rather than renaming or removing them.
- **Signing in** (`app-auth.ts`) is the site's own OAuth with one built-in client, `gallery-ios`,
  returning to `portfolio-gallery://oauth`. It gives an API token with scope `app`: full access, like
  the session, so it's only given on the consent page, is listed under Apps → iPhone App and can be
  revoked there.
- **Passkeys** can only be made by a page at the site's own address, so the app opens
  `/admin/app/passkey` in a sheet, which goes back to `portfolio-gallery://passkey`.
- **Copies of the site's code** in `ios/Shared/Core`: theme colours (`ColorMaths`, `ThemeColors`), the
  shuffle and job clashes (`JobLogic`), dates (`Format`) and money (`Money`). After changing the
  originals, change these, run `bun ios/scripts/reference.ts` and the app's tests;
  `tests/unit/ios.test.ts` fails until the reference is up to date.
- **Layout**: `Shared/` is for the app, its widgets (`GalleryWidgets/`) and the share extension
  (`GalleryShare/`); `Gallery/Screens` has a file or folder for each section of the admin. New files
  are picked up by the Xcode project on their own.
- Pages load with `ResourceView("path", as: Model.self)`, which also keeps the last answer for reading
  offline (`OfflineStore`); change things with `app.perform`, which reloads what's showing. Colours
  come from `Palette`, the site's theme, never fixed ones; headings use `Font.heading`.

## Lightroom plugin

- The plugin is Lua, in `lightroom/GalleryPublisher.lrplugin/`. It's bundled into the server with
  `import.meta.glob` and downloaded from `/admin/lightroom/plugin.zip`, with `Defaults.lua` filled in
  with the site's address (`lightroom-plugin.ts`). Lightroom runs Lua 5.1, so keep the plugin to
  5.1 and the SDK's `import` modules; `JSON.lua` is its own encoder and decoder.
- A published collection is an album (its remote id). Photos use the same chunked upload as the
  browser (`upload-receiver.ts`); `x-replace-photo` swaps a republished photo's file in place
  (`replacePhoto` in `photos.ts`), keeping its id, tags and downloads.
- Changing the API means changing the plugin too. Users don't need to download it again by hand:
  `pluginBuild` (a hash of the plugin's files, written into `Defaults.lua` as `build`) is reported
  by `/api/lightroom`, and when it differs the plugin offers to fetch `/api/lightroom/plugin` and
  copy the files over itself (`Updater.lua`, unzipping with `ditto` or PowerShell). It takes effect
  when Lightroom restarts, so keep the old API working for a plugin that hasn't updated yet.
- Lightroom remembers a plugin's files from when it started, so `require` of a file an update
  added fails with “Could not load toolkit script” until Lightroom restarts (Reload Plug-in doesn't
  help). A failing top-level `require` in `GalleryServiceProvider.lua` takes down the whole
  publish service (“missing plug-in”), so load any new module with `pcall(require, …)` and a
  fallback, as `Catalog` and `Updater` are, or put the code in an existing file.

## Auth and access

- **Defaults** for a new site: the Harbour theme following the device (`system`), Lora headings,
  11px corners and 10px between photos (`defaultSettings` in `settings.ts`, the fallbacks in
  `app.css`, `DEFAULT_THEME` and `DEFAULT_HEADING_FONT`).
- **Admin account** (`account.ts`). There is a single admin account, kept hashed in the `admin`
  settings row; the session secret and push keys are the `secrets` row. A new site has none: every
  page leads to the first-run wizard (`/setup`, `setup.ts`; the gate is in `hooks.server.ts`), which
  asks for a one-off setup code printed to the log (and `DATA_DIR/.setup-code`), then makes the
  account, signs in, and offers storage, a passkey, the features to use, the site's name and a
  theme. It can restore a backup
  instead (`/setup/restore`). `ADMIN_PASSWORD` makes the account on first start (how the tests sign
  in) and is ignored after; `RESET_ADMIN_PASSWORD` replaces the password on start. Settings →
  Sign-in changes them (`/admin/api/account`). The session cookie is an HMAC-signed payload stamped
  with the username and password hash, so changing either signs every session out (`auth.ts`).
- **Passkeys** (`passkeys.ts`, `passkey-client.ts`) sign in alongside the password, which stays as
  the way back in. WebAuthn is done by hand with `node:crypto`: no attestation is asked for, so
  the browser's `getPublicKey()` supplies the key and there's no CBOR. The challenge is a signed,
  five-minute cookie that's used up when read. The relying party is the request's host name, so
  passkeys only work at the address they were added on, over https (or localhost). They're added
  under Settings → Sign-in; `/admin/login/passkey` is the unauthenticated sign-in endpoint.
- **Album access** goes through `albumAccess()` in `access.ts`, which returns
  `ok | not_found | locked | expired`.
  - Anything that serves album content must use it.
  - The media route lets a locked album's cover through, so listings can still show it.
  - Admins can see an album as a visitor with `?preview`.
- **Album passwords** are hashed with scrypt. Unlocking sets a per-album session cookie whose
  fingerprint changes when the password does.
- **Rate limits** (`ratelimit.ts`, async) are counted in `ephemeral.ts`. Get the visitor's address
  with `clientIp(event)`, which gives an IPv6 visitor's /64 (one customer has a whole one).
- **Signed values** (`sign`/`unsign`) share one key and don't say what they're for, and visitors can
  get some kinds without signing in, so check a payload's full shape when reading one back.

## Data

- **`DATA_DIR`** (default `./data`) holds:
  - `postgres/` (the embedded database, when `DATABASE_URL` isn't set)
  - `photos/{originals,thumbs,medium}/<first two chars of key>/…` (with local storage; see Storage)
  - `site/` (the hero image)
  - `tmp/` (including unfinished uploads, `upload-<id>.part`, removed after a day)
  - `backups/` (database backups, with local storage)
  - `themes/` only on installs from before themes moved into the database (nothing reads it)
  - the generated `.session-secret`, `.admin-password` and `.vapid-key.json`
- **Database** (`db.ts`). Postgres through `pg` when `DATABASE_URL` (or `POSTGRES_URL`) is set,
  otherwise PGlite in `DATA_DIR/postgres` (`memory://` in unit tests). Everything is async: use
  `run`, `get`, `all`, `insert` (adds `RETURNING id` and returns it), `transaction` and
  `placeholders(n)`, with `?` placeholders (turned into `$1`…). `transaction(async () => …)`
  carries its connection through AsyncLocalStorage, so every query inside it, however deep, joins
  it. Booleans are stored as 0/1 integers, `undefined` becomes `NULL`, counts and sums come back as
  numbers, and columns are snake_case, mapped to camelCase types in each module. Drizzle is only
  used for the schema and `db:generate`; it isn't loaded at run time. Postgres differs from the SQLite this used to be in ways
  that bite:
  - an empty `IN ()` is a syntax error (`placeholders(0)` gives `NULL`; never use it with NOT IN);
  - flags must be compared (`WHERE is_public = 1`, not `WHERE is_public`);
  - `ON CONFLICT … DO UPDATE SET views = views + 1` is ambiguous: qualify it
    (`album_daily_stats.views`);
  - unquoted aliases are folded to lower case, so camelCase ones need quotes (`AS "albumId"`);
  - NULLs sort last ascending (add `NULLS FIRST` where it matters), `LIKE` is case-sensitive
    (`lower()`), and a bare `?` whose type can't be inferred needs a cast (`?::int`).
  - Times are `iso_now()` (a SQL function from the first migration), not `strftime`.
- **Schema and migrations.** `schema.ts` is the schema in Drizzle's terms. Change it, then
  `bun run db:generate` writes the next SQL migration to `drizzle/`; never edit or reorder ones that
  have shipped. Hand-written SQL can be added to a generated file (the first defines `iso_now()`).
  The migrations are bundled with `import.meta.glob` and applied in order when the database opens,
  under an advisory lock, tracked in `schema_migrations`.
- **Startup** (`ready.ts`, awaited by the handle hook and `init`): open and migrate the database
  (one query when it's up to date), load the configuration (one query), and back up after a new
  app version. On serverless every cold start pays for what's imported, so heavy packages (sharp via
  `loadSharp()`, fontkit, exifr, the Blob SDK, `@vercel/functions`) are imported where they're
  used, not at the top of a module the hooks reach.
- **Configuration snapshot** (`snapshot.ts`). Every `settings` row, the stored themes and the
  uploaded fonts' details are loaded once and kept in memory, so `getSettings()`, the theme and font
  lookups stay synchronous. Change them with `saveSetting(key, value)`, or write to the database and
  call `configChanged()`, which reloads it and bumps the `revision` row that other server instances
  check every few seconds (`refreshIfStale`, serverless only).
- **Backups** (`backups.ts`, `data-export.ts`). A backup is every table as gzipped JSON
  (`exportData`/`importData`), so it restores into any Postgres; columns are matched by name, so
  one from an earlier schema loads too. One is saved before migrations change existing data, and
  after each new app version (the `'app-version'` row). Ten automatic backups are kept; ones made
  by hand or uploaded stay until deleted. A restore backs up first. Photos are only in the streamed **Download Everything**
  ZIP, which is never stored.
- **Storage** (`storage/`). Every file the app keeps (originals, thumbnails, video previews, the hero
  image, backups) goes through `storage()`: `local` (DATA_DIR, as the app always used), `s3`
  (any S3-compatible bucket, signed with aws4fetch) or `blob` (a private Vercel Blob store). Its
  config is the `storage` settings row (never replaced by a restore; with none, a server uses
  its disk and serverless uses Blob if `BLOB_READ_WRITE_TOKEN` is set). Keys are the paths under
  DATA_DIR they always were (`keys.original`, `keys.variant`, `keys.preview`, `keys.hero`,
  `keys.backup`), so local storage is the same folder and a move keeps the names.
  - Never touch `paths.*` for these files; use `storage()` (`put`, `read`, `stream`, `stat`, `delete`,
    `copy`, `list`). For tools that need a path (ffmpeg, exifr), `withLocalFile(key, fn)` gives the
    file itself on local storage or a temporary download.
  - Serving: `store.serve(request, key, options)` streams from disk with byte ranges, or redirects
    to a signed URL (`window.ts` makes them the same for six hours, so browsers cache them, and
    memoises them). Pages skip that redirect for thumbnails: `photoItems`, homepage covers and the
    album background carry signed URLs in `ImageRef.src` (`withImageUrls`), which `mediaUrl()`
    prefers. Use `mediaPath()` for absolute links shared elsewhere (og:image, the sitemap, MCP). Blob
    streams `attachment` downloads through the app, since it can't rename them. Remote storage isn't
    asked whether a file exists on each request.
  - Uploads: `/admin/api/albums/[id]/upload/direct` (`upload-direct.ts`) answers `start` with a plan:
    pieces to the app for local storage (unchanged), a presigned PUT for S3, or Blob's client upload
    (`.../upload/blob`, `handleUpload`). `finish` takes the file in with `addPhoto(albumId, {
stored })`. `addPhoto` and `replacePhoto` take a temporary file or a stored upload (`Incoming`);
    a temporary file is moved into place, and left alone if anything fails.
  - The hooks add the storage's origins to the CSP (`media-src` for videos, `connect-src` for the
    admin's uploads).
  - Settings → Storage (`/admin/settings/storage`, `/admin/api/storage`, `storage/move.ts`) tests new settings
    (and sets the bucket's CORS), then copies everything across in a job and switches when it's all
    there.
  - Tests: `tests/unit/storage.test.ts` runs every driver through the same cases; the S3 ones, and
    `tests/integration/storage.test.ts`, need `TEST_S3_ENDPOINT`, `TEST_S3_ACCESS_KEY` and
    `TEST_S3_SECRET_KEY` (CI runs RustFS, which checks signatures).
- **Site settings.**
  - They're stored as one JSON row (`settings.key = 'site'`) and cached in `settings.ts`.
  - Unknown keys are dropped when read, so a new setting needs adding to both `defaultSettings`
    and `SiteSettings`.
  - Only `publicSettings()` (which omits the Discord webhook) may reach the browser.
- **Invoice defaults** are a separate settings row (`'invoicing'`, in `billing.ts`).
- **Photos.**
  - Each photo has a random `key`. Its `version` changes when the thumbnails are regenerated and
    is used for cache-busting (`?v=`).
  - `sharp` work goes through the `processing` limiter in `images.ts`.
  - Client downloads go through the browser's own download manager (`download.ts`), so a large ZIP
    never sits in the page's memory. `serveFile` honours single byte ranges with If-Range, so
    downloads resume and videos seek. A continued range isn't counted as a new download
    (`isContinuation`).
  - `caption` comes from the file's metadata (XMP `dc:description`, IPTC caption or EXIF
    ImageDescription, which is Lightroom's Caption) on upload, replacement and “Re-extract
    metadata”. `PhotoItem.alt` is the caption, or the album title when there's none; use it for
    `alt`, never the file name.
  - `placeholder` is a 16px WebP data URL made from the thumbnail in the background
    (`placeholders.ts`). It's cleared whenever `version` changes and filled in again; photos without
    one are queued at startup. Grid tiles show it as their background until the thumbnail loads.
  - Uploads arrive in 8 MB pieces (`Uploader.svelte` and the upload endpoint), each with an upload id
    and offset, so every request stays inside Traefik's 60-second limit and a dropped piece resumes.
- **Sections** (`sections.ts`) split one album into named, ordered parts (`photos.section_id`, at
  most one per photo). `orderedPhotos` puts unsectioned photos first, then each section, sorting
  within each. The album page only shows headings, jump links, “Download Section”
  (`/[slug]/download?section=`) and ZIP folders once the photos span two or more groups, so an
  album that is all one section looks the same as one with none. With the album's
  `sections_collapsed` setting, sections start collapsed, showing the first few photos small
  (`ViewSection.preview`); a section's photos are only paged in once it's open (`loadTarget` in
  `AlbumView.svelte`). The album toolbar's section picker shows the section scrolled under it
  (`currentSection`) and jumps to others. The admin's `PhotoManager` groups the grid the same way
  when showing all sections (`groups`, `ordered` for shift-click ranges), each group collapsible.
- **Videos** (`video.ts`) are rows in `photos` with `kind = 'video'` and a `duration`. ffprobe reads
  their size (after rotation), length and date; ffmpeg's poster frame goes through
  `generateVariants`, so thumbnails, covers and the grid work unchanged. Use `detectMedia` and
  `regenerateVariants` from `photos.ts` rather than the photo-only `detectType` and
  `generateVariants`. ffmpeg comes from the `mwader/static-ffmpeg` image; without it, videos get a
  plain poster.
  - **Previews** (`video-preview.ts`): after an upload, a background queue (one at a time) encodes a
    1080p, 60fps-max H.264/AAC MP4 with faststart to `photos/previews/`, served as the `preview`
    variant. `photos.preview` is NULL (undecided), 0 (the original already plays well, or encoding
    failed) or 1. The lightbox plays the preview when `PhotoItem.preview` is set, otherwise the
    original; downloads always get the original. Undecided videos are queued at startup, and
    regenerating thumbnails re-encodes.
  - The Dockerfile and `bun run start` set `UV_THREADPOOL_SIZE=16`, so bulk image processing doesn't
    delay file requests, which share libuv's thread pool.
  - Embedded keywords (XMP `dc:subject`, falling back to IPTC) become album tags on upload, folder
    import and “Re-extract metadata”. This only ever adds tags, so hand-applied ones survive.
- **Maintenance tasks** (regenerating thumbnails, refreshing metadata, importing from a folder) run
  in memory through `jobs.ts`. The UI polls them at `/admin/api/jobs/[id]`.

## Enquiries

The homepage enquiry form (shown while the Enquiries feature is on; see Features) saves to the
`enquiries` table (`enquiries.ts`) and notifies like downloads (`notify()`). It has a hidden
honeypot field (`website`) and per-visitor and site-wide rate limits. `/admin/enquiries` lists
them, with the unread count in the sidebar (`depends('admin:enquiries')` in the `(app)` layout).
“Make Job” creates a tentative job from one and links it (`enquiries.booking_id`).

## Naming trap: "jobs" vs "bookings"

The UI calls photography work **Jobs**. In code it is **bookings**: the `bookings` table,
`bookings.ts`, the `Booking` type and `/admin/api/bookings`. The name `jobs` was already taken by
background maintenance tasks (`jobs.ts`, `/admin/api/jobs`). The page route is still
`/admin/jobs`. Keep this split.

## Jobs, invoices and analytics

- **Units.**
  - Money is always stored as integer pence (`money.ts`: `formatMoney`, `parseMoney`).
  - A job's `starts_at` is a naive local `YYYY-MM-DDTHH:mm`, or just a date; `ends_at` is optional.
  - Days are `YYYY-MM-DD` strings; use `todayIso` and `addDays` from `utils.ts`.
- **Jobs hold no money.** A job's fee, payment state and analytics all come from its invoices
  (`paymentState` and `invoiceState` in `bookings.ts`). Don't add money fields to `bookings`. Status
  is `confirmed | tentative | cancelled`.
- **Invoices and jobs are many-to-many**, through `invoice_bookings`. Linking is optional on both
  sides. A shared invoice is split evenly between its non-cancelled jobs (`invoiceShares` in
  `bookings.ts`), and `InvoiceRef.share` is what a job's fee and the analytics use, so nothing is
  counted twice. Totals such as outstanding and paid read the invoices directly.
- **End times.** `ends_at` is a naive local `YYYY-MM-DDTHH:mm`, set only when the start has a time.
  An end earlier than the start means the next day. It drives the calendar event's length and the
  hours prefilled on a new invoice (`jobHours`).
- **Delivered** is ticked automatically once a linked album is public and has photos
  (`delivery.ts`, called when an album is linked, saved or gets a photo). It never unticks, so it
  can still be set by hand. "Shot" isn't tracked: a job whose date has passed has been shot.
- **Clashes** (`job-clash.ts`): jobs on the same day are mentioned on the job form, and jobs whose
  times overlap are flagged there and on the jobs list.
- **Invoice states.**
  - A **draft** (`draft = 1`) hasn't been sent. It holds the expected fee, counts as booked (or
    tentative, for a tentative job) in analytics, can't be marked paid, and isn't outstanding.
    Issuing it (`issueInvoice`) dates it today. There is no default due date: new invoices start
    without one and issuing leaves it alone.
  - An **imported** record (`imported = 1`) was converted from the money jobs used to hold, by a
    migration since folded into the baseline. It has no PDF, its number may be empty or list several earlier numbers, and
    it's left out of “time to get paid”. “Invoiced Elsewhere” on a job (`recordExternalInvoice`)
    creates one by hand, replacing a draft if the job has one.
- **Invoices are snapshots.**
  - The sender, bill-to, payment details, line items (JSON) and style are copied onto the invoice
    row, so changing defaults never alters an issued invoice.
  - Numbers are random 8-digit values, unique against invoices and the numbers on imported records
    (`generateInvoiceNumber`). Only non-imported numbers are unique in the database.
  - Invoices exist only as PDF downloads; there are deliberately no public invoice URLs.
  - Invoices and jobs are both optional for albums: an album can be delivered with neither.
- **PDF rendering** uses PDFKit in `invoice-pdf.ts`.
  - Colours come from `getTheme(style).invoice`: the theme's light side with its invoice overrides.
  - Fonts are the site's heading and body fonts as WOFF/TTF/OTF (`fontForPdf`), because PDFKit
    can't read WOFF2. An uploaded font with only WOFF2 files falls back to Lora and
    Inter. The style id is stored, not the colours or fonts, so a re-downloaded invoice follows
    later theme and font changes.
  - Live preview: the editor POSTs to `/admin/api/invoices/preview`, gets back a token URL, and
    loads it in an iframe.
- **Billing addresses** are a table, empty on a new install (filled in under Invoices → Settings),
  and a job picks one by id.
- **Calendar feed** (`calendar.ts`): a private iCalendar feed of dated, non-cancelled jobs. Calendar
  apps can't sign in, so a random token in the URL is the access; it's a separate settings row
  (`'calendar-token'`), reset from `/admin/jobs/calendar`. Times are floating, matching `starts_at`.
- **Tax year export** (`tax-year.ts`): UK tax years (6 April to 5 April, named by the starting
  year) as CSV, by `paid_at` (cash basis) or `issue_date`. Drafts are left out, and text cells that
  look like formulas are prefixed so spreadsheets don't run them.
- **Analytics** (`insights.ts` for money, `job-insights.ts` for enquiries, lead time, seasonality,
  hourly rate and returning clients, `audience.ts` for visitors), shown in tabs on
  `/admin/analytics` (`?tab=` opens one):
  - Academic years start in September.
  - Gallery charts read `album_daily_stats`, updated in `analytics.ts`, which also keeps
    `downloaders` (visits that downloaded), `traffic_daily` (views by `source` and `device` per
    album, album 0 being the homepage, cleaned up by hand when an album goes), `photos.opens`, and
    `albums.published_at` (set in `deliverJobsForAlbum`), `first_viewed_at` and
    `first_download_at`.
  - Visitors are counted once per half hour by IP and user agent, held in memory only; nothing
    about them is stored. `visitSource` groups referrers (Instagram, WhatsApp, search…), and a
    `utm_source` or `ref` tag wins.
  - Returning clients are matched on the job's client name, lowercased.
  - Admin views and downloads are never counted or notified.
  - Notifications go through `notify(kind, …)` in `discord.ts`, which sends to the Discord webhook
    and to push devices (`push.ts`) when that kind is on (`notificationOn()`). The kinds are in
    `src/lib/notifications.ts`, each switched on or off under Settings → Notifications
    (`SiteSettings.notifications`); a new kind of notification goes there. A path as the `url` opens
    on the site from push and is left off Discord. `update` is sent once a new app version has
    started (`recordVersion` in `ready.ts`). Single-photo downloads
    are batched per album for 60s.
- **Push notifications and the Home Screen app.** The admin area links a web app manifest
  (`/site/manifest.webmanifest`) and registers `src/service-worker.ts` itself
  (`push-client.ts`; automatic registration is off, so public pages never get it). The worker only
  shows notifications; it doesn't cache. `web-push.ts` implements encryption and VAPID with
  `node:crypto`, the key pair lives in `DATA_DIR/.vapid-key.json`, and devices are turned on under
  Settings → Notifications (on an iPhone, only from the Home Screen app, over https).
- **List filters** live in the URL (`?show=…`). `admin/list-memory.ts` and `BackLink.svelte`
  bring you back to the filtered list from a detail page.

## Themes and appearance

- **Two sides.** Every theme has a light and a dark variant. A variant is three seeds (`bg`, `text`,
  `accent`) plus colours set by hand; `theme-colors.ts` derives the rest (`deriveColors`) and
  generates a missing variant from the other (`oppositeSeeds`). The server and the theme editor
  share it, so the preview matches the site.
- **Sources.**
  - Built-in themes are `src/lib/themes/*.json`, bundled via `import.meta.glob`. They can't be
    edited in the UI (duplicate to change) but can be deleted: that hides them (the
    `'hidden-themes'` settings row, `hiddenBuiltIns`) until Restore Built-in Themes. The last
    theme can't be deleted.
  - Themes made in the editor or imported are rows in the `themes` table (the same JSON). One with
    a built-in's id replaces it (`source: 'replaced'`).
  - The format is documented in `src/lib/themes/README.md` and `theme.schema.json`. The old
    one-scheme format still loads. Ids `light` and `dark` from before map to `paper` (`LEGACY`).
- **Who uses which.** The site has `theme` + `scheme` (`system | light | dark`); the admin has
  `adminTheme` + `adminScheme` ('' follows the site); albums have `theme` + `scheme` columns (NULL
  follows the site). Invoices use a theme's light side with its `invoice` overrides.
- **CSS.**
  - Each page gets only its own appearance: `pageTheme(id, scheme)` returns `css` (the colours on
    `:root`, with a `prefers-color-scheme` block for `system`, plus the fonts and interface
    variables), and the root `+layout.svelte` puts it in a `<style>` in `<head>`. There is no
    `data-theme` and no global theme stylesheet.
  - The root layout returns the site's `theme`; `src/routes/admin/+layout.server.ts` returns the
    admin's (`adminPageTheme`); album pages return `albumPageTheme(album)`.
  - Colour values are checked against a strict pattern and font names are reduced to letters,
    numbers and spaces, because they end up inside `<style>`.
  - `app.css` keeps the fallbacks for `--font-*`, `--radius*`, `--text-scale` and `--density` in a
    `:where(:root)` rule, so the page's `<style>` always wins.
  - `app.css` maps Tailwind's colour names onto the theme's properties in `@theme inline`:
    `background` → `--bg`, `foreground` → `--text`, `card`/`popover`/`elevated` → `--bg-elevated`,
    `muted`/`surface` → `--surface`, `muted-foreground` → `--text-muted`, `subtle` →
    `--text-subtle`, `border`/`input` → `--border`, `border-strong`, `primary`/`highlight`/`ring` →
    `--highlight` (or `--text`), `selected` → `--accent` (shadcn's own `accent` is its hover fill,
    `--surface`), `destructive`/`warning`/`success` (and `-soft`) and `switch` (`--highlight`, or
    `--success` in monochrome themes). `rounded-sm` is `--radius-sm` and `rounded-md`/`lg` are
    `--radius`. So `bg-card text-muted-foreground border-border-strong` follows every theme and
    both of its sides. There is no `dark:` variant (and components must not use one): a theme's dark
    side is other values for the same properties, and its scheme can be forced either way.
  - Tailwind's preflight is on, with the old look restored in `@layer base`: serif headings at the
    browser's sizes, links underlined, lists with their markers and inline icons.
  - **Styling is Tailwind utilities in the markup; components have no `<style>` blocks.** Repeated
    class lists go in a `const` in the script (or a small shared `.ts` module, like `stat-class.ts`),
    states in a `class={[…]}` array, and anything Tailwind can't say as an arbitrary value or
    variant (`[&_input]:…`, `max-[640px]:…`, `@max-[640px]:…`, `data-open:…`). To style an element a
    component renders, pass utilities in `class` or use a variant such as
    `[&_[data-slot=button]]:…`. Theme-wide pieces live in `app.css`: tokens in `@theme`
    (`text-page-title`, the `animate-*` names), and custom utilities (`container`, `viz`, the
    `stage-*` colours, `glass-surface`, `label-caps`, `no-scrollbar`). Give a parent's colour
    override to a state with a ternary rather than two utilities for the same property, since their
    order in the stylesheet isn't the order in `class`.
  - Tailwind puts every class in the app in one global stylesheet, which `vite.config.ts` inlines
    into each page (`inlineStyleThreshold`); keep the threshold above its size.
- **Interface settings** (site settings, Appearance page, `/admin/api/appearance`): `headingFont`,
  `bodyFont`, `radius` (0–16px → `--radius`, `--radius-sm`), `contrast` (50–150, applied to muted
  text and lines by `applyContrast`), `textSize` (14–18px → `--text-scale`, which scales `rem`) and
  `density` (→ `--density`, used by `--gutter`), `photoGap` (→ `--photo-gap`) and `glass` (0–100 →
  `--glass`).
  Give new bordered boxes `rounded-md` (`rounded-sm` for chips and badges) and photo tiles
  `rounded-(--photo-radius)`.
- **Photo spacing** is one site-wide setting, `photoGap` (0–40px → `--photo-gap`), used by every
  photo grid. Albums don't have their own. `density` only sets the page margins
  (`--gutter`).
- **Liquid Glass** (Apple HIG, `materials.md`): only the functional layer floating over content
  gets it: the site header, the album title bar and toolbar, the selection bar, the admin mobile bar
  and drawer, dialogs, menus, toasts and the command palette. Use `--glass-fill` (`--glass-menu`
  for menus and sheets that carry text), `--glass-blur`, `--glass-edge` and `--glass-shine` from
  `app.css` (or the `.glass` class or `glass-surface` utility), never a blur of your own, so the Glass setting, Reduce Transparency and Increase Contrast reach it. Controls over
  photos (the viewer, album card locks) use clear glass, `--glass-clear`. Never put glass on cards
  or content.
- **Controls.** The segmented control is `Segmented` (`ui/segmented`, a single-choice toggle
  group; give it a `name` to submit with a form, and map an empty value to a word, since a segment
  can't be ''). An option with an `icon` shows only the icon, its label becoming the tooltip; use
  that for view switches such as table/grid or thumbnail size. Range sliders in the admin use `admin/appearance/RangeSlider.svelte` (`ui/slider`).
  Overflow actions go behind a More button with `admin/ActionMenu.svelte` (a dropdown menu), rather
  than rows of icon buttons. On/off settings use `admin/Toggle.svelte` (`ui/switch`), an
  Apple-style capsule switch in the theme's highlight (or its success green in monochrome themes).
  Text is never below 11px (`0.6875rem`), and on touch screens (the `coarse:` variant) small and
  icon buttons grow to 44px.
- **Fonts** (`fonts.ts`): a curated list of static `@fontsource` packages (keep them in
  `package.json`), bundled at build time with `import.meta.glob`, the device's own `system` font (no
  files), plus uploads stored in `fonts`/`font_files`. Pages get
  `@font-face` rules only for the two chosen fonts. PDFKit and fontkit can't read WOFF2, so invoices
  and icons use the WOFF (or an upload's TTF/OTF/WOFF) via `fontForPdf`, falling back to the
  defaults.
- **Icons** (favicon, Home Screen and notification icons) are the site title's initials
  (`siteInitials` in `utils.ts`), set in the heading font with fontkit and drawn in the theme's
  colours by `site-icon.ts`. They're served from `/site/icon/[theme]/[variant]/[file]`, versioned by
  `iconUrl`; a `system` favicon carries both variants in a media query. Pages get theirs from
  `PageTheme.icons`. There are no static icon files.
- **Caching.** `appearanceVersion()` hashes every theme's colours, the interface settings and the
  uploaded fonts. Call `resetThemes()` after changing themes or fonts (the restore does too).
- **Widgets** get every theme as `<id>-light`, `<id>-dark` and `<id>` (the site's variant), plus
  `light`/`dark` aliases for scripts copied before themes had two sides.
- **Colours in components.**
  - Use the theme's colours only (Tailwind's mapped names or the CSS variables), never hex values.
  - For emphasis, use `text-highlight` / `var(--highlight, var(--text))`, so themes with a
    highlight pick it up.
  - Chart series use `--viz-1` to `--viz-4`.

## Components

The shadcn-svelte components in `src/lib/components/ui` are owned here and restyled to
`DESIGN.md`; use them rather than hand-rolled controls.

- **Button**: `variant` is `outline` (the default: ink outline, filled on hover), `default` (solid
  highlight, the primary action), `accent` (the theme's selected fill), `secondary` (a softer
  outline), `destructive`, `ghost` and `ghostDestructive` (toolbar and table icon buttons, with
  `size="icon"`) and `link` (small caps text). `size` is `default`, `sm`, `lg` or `icon`. It renders
  an `<a>` when given `href`, and defaults to `type="button"`, so form buttons need
  `type="submit"`. It sets `data-variant` and `data-size` for styling from a parent.
- **Forms**: `Field.Field` with `Field.Label`, `Field.Description` (the hint) and `Field.Error`
  around `Input`, `Textarea` or `NativeSelect` (native `<option>`s; the native select works with
  form actions and on phones). `InputGroup` adds an icon or prefix inside a field. `aria-invalid`
  turns the border red. The `.label`, `.hint` and `.error-text` classes in `app.css` are the same
  text styles for places that aren't a field.
- **Card**: `variant="form"` (the default; a padded section of fields with `Card.Header`) or
  `"panel"` (a header strip over flush content, usually a `Table` or `Card.Content`). `tag` sets
  the element, e.g. `tag="section"`.
- **Table**, **Badge** (`outline`, `default`, `success`, `warning`, `destructive`), **Chip** (filter
  chips: a link or button with `active` and `count`; `chipVariants()` styles a `<label>` around a
  radio), **Tabs** (`variant="line"` for page tabs; inactive panels stay mounted, only hidden),
  **Alert**, **Separator**.
- **Overlays**: `AlertDialog` (behind `feedback.confirm()`), `Dialog`, `Command` (the command
  palette), `DropdownMenu`, `Sheet` (the admin drawer) and `Sonner` (behind `feedback.toast()`);
  all are Liquid Glass.
- **Adding one**: `bun run ui:add <name>`. It arrives in shadcn's stock look: before using it,
  restyle it like the others (theme colour names only, no `dark:` classes, the radius tokens,
  small caps labels, Lucide icons at `strokeWidth={1.5}`), and check it in a light and a dark theme
  and with rounding on. Remove components that end up unused.

## UI and copy conventions

- **Design rules.** Follow `DESIGN.md` (its starter CSS shows the look; here it's built from the
  components above):
  - corners from the rounding setting (11px by default) and 1px hairlines
  - serif headings at weight 400
  - small uppercase tracked labels
  - no shadows on cards
  - slow, eased motion
  - every screen works at 360px wide
- **Icons** are Lucide, imported one per file at stroke width 1.5:
  `import X from '@lucide/svelte/icons/x'`.
- **Copy:**
  - British English and typographic punctuation (’ “ ” — ×) in UI strings.
  - Button labels in Title Case in the source ("New Job", "Upload Theme"); CSS uppercases them.
  - Calm, plain sentences with no exclamation marks.
  - Say "client", not "society"; the app is used for non-society work too.
- **Personal details.** The repo is public, so never hard-code the owner's personal, address or
  bank details. Invoice sender defaults are deliberately blank and are filled in under
  Invoices → Settings.
