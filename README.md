<img src="assets/icon.svg" width="64" height="64" alt="">

# Client Gallery

[https://henrybeedham.com](https://henrybeedham.com)

A self-hosted photography portfolio and client-delivery platform. It combines a public portfolio with private, password-protected client galleries, full-resolution downloads and an admin dashboard. Built with SvelteKit and Svelte 5, with a Postgres database (or an embedded one, so a single Docker container is enough).

## Features

**Public site**

- Editorial homepage with a hero image, a featured album (grid or masonry, chosen under **Settings → Homepage**), cards for every album shown on the homepage, and an About section with contact details and an optional enquiry form.
- **Search engines** only see the albums on the homepage. Every other album, even a public one, is for people with the link: its pages and photos are marked `noindex`, and it's left out of `/sitemap.xml`.
- Photo captions from Lightroom become their alt text, and a blurred placeholder shows while each thumbnail loads.
- Album pages on custom slugs (`/your-album`) with Markdown descriptions, their own theme or the site’s, an optional blurred background, tag filters, sort order (oldest, newest or random), progressive “Load More” and an expiry countdown. Albums split into sections get a section picker in the toolbar, which shows the section you're in and jumps to any other.
- A lightbox with keyboard, swipe and click-outside controls. Every photo also has its own shareable link with Open Graph/Twitter metadata.
- Videos (MP4, MOV and WebM) alongside photos, with a poster frame as the thumbnail, the length shown on the grid, and playback in the lightbox.
- Downloads: single originals, the whole album, or a selection as a streamed ZIP, handed to the browser's own download manager. Interrupted downloads resume where they stopped.
- Password-protected galleries, which stay unlocked for the browser session, and expiring galleries that show your contact details once they expire.

**Admin** (`/admin`)

- **Dashboard**: what needs attention (overdue invoices, jobs to deliver or invoice, galleries published a few days ago that nobody has opened), jobs in the next two weeks, money (outstanding, overdue, paid this month and this tax year) and gallery activity over the last week.
- **Galleries** (`/admin/albums`): every album as a table or a grid of covers, with search and filters (public, private, password, expired).
- **Enquiries** (`/admin/enquiries`): enquiries from the homepage form, with a notification for each, a count in the sidebar, and **Make Job** to turn one into a tentative job.
- **Passkeys**: sign in with Face ID, Touch ID, Windows Hello or a password manager, set up under **Settings → Sign-in**. The password keeps working.
- **Search**: ⌘K (Ctrl K) finds pages, galleries, jobs, invoices and clients from anywhere in the admin, and each list has its own search box.
- **Lightroom Classic** (`/admin/lightroom`): a publish-service plugin, downloaded from this page with the site's address filled in. Each published collection is an album; republished edits replace photos in place, and a republish that only changes keywords, caption or capture time skips rendering and uploading the photo, sending those details from the catalogue instead. It signs in with an API token made on the same page.
- **Widgets** (`/admin/widgets`): iPhone Home Screen and Lock Screen widgets for jobs, money, gallery activity and what needs doing, through the free Scriptable app, with live previews of each option and a read-only token.
- **MCP** (`/admin/mcp`): an MCP server at `/mcp`, so AI assistants (Claude, ChatGPT, Codex, Cursor and others) can look things up and make changes: albums, sections, tags, jobs, invoices, enquiries and analytics. They can't delete anything. Apps that sign in (custom connectors) use OAuth and ask you to allow them; terminal and editor apps take a token made on the page, which shows the setup for Claude Code, Codex and others. Connected apps are listed there and can be disconnected.
- Album editor with the photos grouped under their sections, as visitors see them (each can be collapsed, selected at once or uploaded into), batched multi-file uploads and progress (sent in 8 MB pieces, so large videos get through proxies and a dropped connection only repeats one piece), shift-click range selection, bulk delete and tagging (keywords from Lightroom and similar tools become tags automatically), cover and background images, analytics, and sharing links.
- Maintenance jobs: regenerate thumbnails, re-extract metadata, and import from a server folder.
- Settings for branding, the hero image, homepage copy, contact details, Discord and phone notifications, and defaults for new albums.
- An Appearance page: themes with a light and a dark side (shown as System, Light or Dark), a theme editor that works from three colours, imported and exported theme files, self-hosted fonts (sixteen built in, or upload your own), corner rounding, contrast, text size and spacing, and a separate look for the admin.
- **Backups** (`/admin/backups`): the database is backed up automatically before every update (the last ten are kept), and you can back up, download, restore or delete from the page. **Download Everything** streams the database with every original photo and video as one ZIP, to keep somewhere else.

**Jobs, invoices and analytics**

- **Jobs** (`/admin/jobs`): each shoot with its date, start and end time, client and location, plus whether it's
  confirmed, tentative or cancelled. Each row is coloured by its stage (to deliver, to invoice,
  awaiting payment, overdue…), jobs whose times overlap are flagged, and a job is marked delivered on
  its own once a linked album is public and has photos. Link one or more albums. Albums never need a job or an invoice. Jobs hold no money: a job's fee and whether
  it's paid come from its invoices. One invoice can cover several jobs, with its amount split evenly
  between them, and a job can have several invoices. Sent an invoice from another platform? Use “Invoiced Elsewhere”
  on the job to record it.
- **Calendar** (`/admin/jobs/calendar`): a private link that puts your jobs in Apple Calendar and
  keeps them up to date.
- **Saved addresses**: type a client's name and pick one of the addresses you've saved under
  **Invoices → Settings** (or type one in for one-off clients). Clients you've billed before pick their address automatically.
- **Invoices** (`/admin/invoices`): PDF invoices with a live preview, a unique random 8-digit number,
  line items, a due date (by default the shoot date, or your payment terms), and a paid stamp once
  paid. Your details, bank details and notes are copied onto each invoice, so changing your defaults
  later never alters old invoices. Nothing is shared by link; download the PDF and send it yourself.
- **Tax year export** (`/admin/invoices/tax-year`): a UK tax year's invoices (6 April to 5 April) as
  CSV, counted by date paid (the cash basis) or date issued.
- **Drafts**: save an invoice as a draft to hold a job's fee before you send anything, for example
  5 hours of video at £60, 2 hours of editing at £40 and 2 hours of photography at £60. Drafts count
  as booked work in Analytics. **Issue Invoice** dates it that day and works out the due date again.
- **Imported records**: money that jobs used to hold (hours × rate, a paid tick and earlier invoice
  numbers) became invoices marked “Imported”, which keep the earlier numbers and have no PDF.
- **Invoice styles** use the same themes as the site but are chosen separately: a default under
  **Invoices → Settings**, and per invoice. Invoices always print on a theme's light side, in the
  site's fonts.
- **Analytics** (`/admin/analytics`), in four tabs. Filter by this or last academic year, the last
  12 months, the calendar year, all time, or any custom dates.
  - **Income**: earnings, money awaiting payment, booked work, average job and time to get paid,
    income by month (paid → invoiced → drafts → tentative), top clients and who you billed (by saved
    address).
  - **Jobs & Clients**: what you earn per hour (from job times and fees, overall and by client),
    the share of income from returning clients, how far ahead jobs are booked, enquiries through to
    jobs that went ahead and were paid (and how quickly you open them), the busiest months and
    weekdays, and new against returning clients each academic year.
  - **Galleries**: weekly views and downloads, the most viewed albums, how long clients take to
    open and download from a published gallery, the share of visits that download, galleries
    nobody has opened, where visits come from (Instagram, WhatsApp, search engines, direct…) and on
    what device, and the favourite photos (opened in the viewer most). Add `?ref=instagram` (or
    any name) to a link you share to name where its visits come from.
  - **Portfolio**: homepage views by month, where they come from and on what device, and how many
    become enquiries.

  Visits are counted without cookies, and IP addresses are only held in memory for half an hour,
  to count a visitor once. Each album's page shows its own sources, devices and favourite photos.

**Themes**

Every theme has a light and a dark side, and the site shows one of them or follows each visitor's
device (**Admin → Appearance**). Six are built in (Paper, Green, Linen, Harbour, Midnight Ink and
Aubergine). **Create Theme** makes your own from three colours per side, with a live preview; a
side you don't design is generated from the other. Themes can be exported as JSON and imported on
another site; see [`src/lib/themes/README.md`](src/lib/themes/README.md) for the format. They're
kept in the database, so backups include them.

The same page sets the fonts (sixteen self-hosted families, or upload your own), corner rounding,
contrast, text size and spacing, and can give the admin area a look of its own. Any album can use
a different theme or scheme from the rest of the site (album → **Details → Appearance**); its album
page, photo pages and password screen are shown in it.

## Deployment

The app is one container that keeps your photos and videos on a persistent disk mounted at `/data`, with its database either in a Postgres server (the compose file runs one beside it) or, when `DATABASE_URL` isn't set, embedded in `/data` too. Anywhere that can run a Docker image with a persistent volume can host it. A ready-built image for amd64 and arm64 (including a Raspberry Pi or an Apple Silicon Mac) is published with every change: The embedded database needs about 1 GB of memory (mostly the first time it starts); on a small machine such as a Raspberry Pi, use the compose file, whose Postgres needs far less.

```
ghcr.io/henrybeedham/portfolio-gallery:latest
```

| Option                                | Good for                                   | Cost                                 |
| ------------------------------------- | ------------------------------------------ | ------------------------------------ |
| [Railway](#railway-one-click)         | Trying it out, or hosting without a server | Usage-based, plus storage for photos |
| [Docker on your own machine](#docker) | A home server, NAS or a quick local look   | Free                                 |
| [Docker Compose](#docker-compose)     | A VPS or home server you'll keep running   | Your server                          |
| [Coolify](#coolify)                   | A server already managed by Coolify        | Your server                          |
| [Vercel](#vercel-one-click)           | Hosting without a server, on a free plan   | Free tier, then usage-based          |

### Railway (one click)

[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/deploy/client-gallery)

The button creates the app from the published image with a volume at `/data`, a random admin password and a `*.up.railway.app` address with HTTPS.

1. Click the button, sign in to Railway and choose **Deploy**.
2. When it's running, open the service's **Variables** tab and copy `ADMIN_PASSWORD`.
3. Open the address under **Settings → Networking** and sign in at `/admin/login` as `admin`. Change the password under **Settings → Sign-in**; after the first start the variable isn't used.

Photos take space: grow the volume under the service's **Volume** settings as your library grows (the size you can choose depends on your Railway plan). To use your own domain, add it under **Settings → Networking**; nothing else needs changing. Updates are a redeploy, which pulls the latest image; the database is backed up automatically before it changes.

### Docker

To try it on your own computer or server with one command:

```sh
docker run -d --name gallery --restart unless-stopped \
  -p 3000:3000 -v gallery-data:/data \
  ghcr.io/henrybeedham/portfolio-gallery:latest
```

Then open <http://localhost:3000>: the [setup wizard](#first-run) asks for the code in `docker logs gallery`. Everything is kept in the `gallery-data` volume. To update, `docker pull` the image, then remove and recreate the container with the same command. For a site on the internet, put it behind a reverse proxy that handles HTTPS (see [Reverse proxy](#reverse-proxy)).

### Docker Compose

```sh
git clone https://github.com/henrybeedham/portfolio-gallery.git && cd portfolio-gallery
cp .env.example .env      # optional: POSTGRES_PASSWORD, ORIGIN…
docker compose up -d
docker compose logs gallery   # the setup code, for the wizard on first visit
```

This pulls the published image and runs it beside a Postgres container, with photos in `./data` and the database in `./postgres`. Set `POSTGRES_PASSWORD` in `.env` to give the database a password of your own (only the gallery can reach it either way). Update with `docker compose pull && docker compose up -d`, or build from your checkout with `docker compose up -d --build`.

The compose file doesn't publish a port: a reverse proxy on the same Docker network routes to the app on port 3000. To open it directly, add `ports: ['3000:3000']` to the `gallery` service, then open <http://localhost:3000>.

### First run

A new site opens its setup wizard on the first visit. To prove it's you, it asks for a one-off code the server prints to its log (and, with Docker, writes to `data/.setup-code`). Then it creates your admin account (hashed, in the database), offers to add a passkey, and asks for the site's name and theme. Instead of starting empty you can restore a backup from another site, which is how to move one here.

To skip the wizard, set `ADMIN_PASSWORD` (and `ADMIN_USERNAME`) before the first start: the account is made from them, and they're ignored after that. Change the password under **Settings → Sign-in**. If you're ever locked out, start the app with `RESET_ADMIN_PASSWORD` set to a new password, sign in, then remove it.

### Coolify

Create a resource from this repository using the **Docker Compose** build pack, then give the `gallery` service a domain with port 3000, e.g. `https://photos.example.com:3000`, and set `POSTGRES_PASSWORD` in its environment variables. Open the domain to set the site up; the code is in the `gallery` service's logs. Coolify runs the `db` service alongside it. Coolify's proxy needs no other changes: uploads are sent in small pieces, so they stay within Traefik's 60-second request limit.

### Updating from the SQLite version

Versions before the move to Postgres kept the database in `/data/gallery.db`. The first time this version starts with an empty database and finds that file, it imports it: albums, photos, jobs, invoices, settings, analytics, API tokens and passkeys all carry over, and the file itself is left as it was. The admin account is made from your `ADMIN_PASSWORD` (or `data/.admin-password`), and the session secret and push keys are carried over, so you stay signed in and apps keep working. With the compose file that just means pulling and starting it again. You can also restore a `gallery.db` (or any backup) into a running site from **Backups → Restore From a File**.

### Vercel (one click)

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fhenrybeedham%2Fportfolio-gallery&project-name=portfolio-gallery&repository-name=portfolio-gallery&products=%5B%7B%22type%22%3A%22integration%22%2C%22group%22%3A%22postgres%22%7D%5D&stores=%5B%7B%22type%22%3A%22blob%22%2C%22access%22%3A%22private%22%7D%5D)

The button copies the repository to your GitHub account and creates a Vercel project with a Postgres database (choose **Neon**) and a **private** Blob store for photos. Both set their environment variables (`DATABASE_URL`, `BLOB_READ_WRITE_TOKEN`) themselves, so there's nothing to fill in.

1. Click the button and follow the steps. Keep the Blob store private: visitors get short-lived links to each photo, so private and expiring albums stay private. When connecting it, tick the option to add a read-write token: uploads then go straight from your browser to the store (without it they go through the app in pieces, which is slower).
2. Open the new site. The [setup wizard](#first-run) asks for a code: find it in the project's **Logs** tab (reload the page if it has scrolled away).
3. Create your account, and pick Vercel Blob for storage when asked (it's already chosen).

#### Getting updates

The button makes a _copy_ of this repository in your GitHub account, not a fork, so GitHub's **Sync fork** isn't there. The admin area updates it instead: open **Updates** (under Site in the sidebar, marked **New** when there's a newer version) and choose **Update Now**. It adds one commit to your copy that brings its files up to date, Vercel deploys it in a few minutes, and the database is backed up before anything in it changes.

The first time, it asks for a GitHub token that can change your copy. The page links to GitHub's form already filled in (Contents: Read and write, no expiry); choose your copy under **Repository access**, generate the token and paste it in. It's kept in the database and left out of backups. An update replaces any changes you've made to the code in your copy, apart from `.github`. If you'd rather change the code yourself, fork this repository and connect the fork to the Vercel project (**Settings → Git**) instead.

#### How Vercel differs

On Vercel the app runs as functions rather than a server, which changes a few things:

- **Videos** play as uploaded: there's no ffmpeg to make the smaller browser copies. The poster frame is taken in your browser as you upload.
- **Import from a server folder** isn't available (there's no folder).
- **Large uploads** go straight from your browser to the Blob store, and the Lightroom plugin sends 4 MB pieces (Vercel takes at most 4.5 MB per request). Large hero images are made smaller in the browser before they're sent.
- **Maintenance jobs** (regenerating thumbnails, moving storage) move along while their page is open, a few seconds at a time.
- **Album ZIPs** stream for up to five minutes per request. Browsers carry on where a download stopped, so very large albums still arrive.

An S3 bucket works on Vercel too (choose it in the wizard or under Storage), and so does any Postgres: set `DATABASE_URL` yourself instead of adding Neon.

### Moving a site to Vercel

To move an existing site (on Docker, say) without losing anything:

1. Update the existing site to this version, so it's on Postgres (a `gallery.db` is imported automatically; see [Updating from the SQLite version](#updating-from-the-sqlite-version)).
2. Deploy to Vercel with the button above, but don't set it up yet.
3. On the existing site, open **Storage**, choose **Vercel Blob**, paste the new Blob store's read-write token (Vercel → Storage → your store → `.env.local`), and **Copy and Switch**. Every photo is copied to the Blob store and checked; the old site carries on serving them from there.
4. On the existing site, **Backups → Back Up Now**, and download it.
5. On the Vercel site, enter the setup code, choose **Restore a Backup** and give it that file. Albums, jobs, invoices, settings, analytics, your account and passkeys come across, and the photos are already in the Blob store. Sign in as before.

Then point your domain at Vercel. The same works the other way, or between any two installations: copy the photos to shared storage, then restore a backup.

### Data

Everything lives in the `/data` volume (`./data` with the compose file):

| Path                               | Contents                                                          |
| ---------------------------------- | ----------------------------------------------------------------- |
| `postgres/`                        | The embedded database, when `DATABASE_URL` isn't set              |
| `photos/originals/`                | Original uploads, untouched                                       |
| `photos/thumbs/`, `photos/medium/` | Generated WebP derivatives                                        |
| `site/`                            | Hero image                                                        |
| `backups/`                         | Database backups (automatic before updates, and any made by hand) |
| `.setup-code`                      | The setup wizard's code, until the site is set up                 |

The database (albums, jobs, invoices, settings and analytics) is backed up to `backups/` automatically after every update and before migrations change it, and from **Backups** whenever you like. A backup restores into any installation, whatever database it runs on. For a copy of everything, photos included, use **Backups → Download Everything**. Thumbnails can always be rebuilt from the originals with **Maintenance → Regenerate thumbnails**.

### Storage

Photos, videos, thumbnails, the hero image and database backups are kept on the server's disk (in `/data`) unless you choose otherwise, in the setup wizard or under **Storage**:

- **This server**: the default with Docker. Back it up by copying `data/`, or with **Backups → Download Everything**.
- **An S3-compatible bucket**: Amazon S3, Cloudflare R2, Backblaze B2, Wasabi, MinIO and others. Use a private bucket and keys limited to it. Visitors are sent short-lived signed links to each file, so password-protected and expiring albums stay private, and uploads go straight from your browser to the bucket. The app sets the bucket's CORS rule for you when the keys allow it; otherwise add one allowing `PUT` from your site's address.
- **Vercel Blob**: a _private_ Blob store, for sites hosted on Vercel (its token is picked up automatically there), or from anywhere with its read-write token.

**Storage → Copy and Switch** moves a site from one to another: every file is copied across and checked, and only then does the site start using the new place, so nothing is unavailable meanwhile. The old copies are left where they were.

### Importing from a folder

Put images in `./import`, or in `./import/<album-slug>` to target one album. Then open the album's **Maintenance** tab and choose **Import**. Imported files are moved into the library; files that fail stay where they are.

### Configuration

| Variable                | Default        | Description                                                                                               |
| ----------------------- | -------------- | --------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`          | embedded       | Postgres URL (`postgres://user:password@host:5432/db`). Unset, an embedded Postgres is kept in `/data`    |
| `BLOB_READ_WRITE_TOKEN` | —              | A Vercel Blob store's token, which makes Blob the default storage on Vercel (its integration sets it)     |
| `ADMIN_USERNAME`        | `admin`        | With `ADMIN_PASSWORD`, the account made on first start                                                    |
| `ADMIN_PASSWORD`        | wizard         | Makes the admin account on first start instead of the setup wizard; ignored after that                    |
| `RESET_ADMIN_PASSWORD`  | —              | Sets a new admin password on start, for when you're locked out; remove it afterwards                      |
| `SESSION_SECRET`        | generated      | Overrides the cookie-signing secret that's otherwise generated and kept in the database                   |
| `ORIGIN`                | auto           | Public URL, e.g. `https://photos.example.com` (see below)                                                 |
| `BODY_SIZE_LIMIT`       | `512M`         | Largest single upload request (photos and videos go up in 8 MB pieces; other requests are capped at 1 MB) |
| `TRUST_PROXY`           | `auto`         | Whose `X-Forwarded-*` headers to trust: `auto`, `true` or `false` (see below)                             |
| `XFF_DEPTH`             | `1`            | Number of proxies in front of the app, for reading `X-Forwarded-For`                                      |
| `IMPORT_DIR`            | `/data/import` | Server-side import folder                                                                                 |
| `PUID` / `PGID`         | `1000`         | User and group the app runs as; the entrypoint fixes `/data` ownership                                    |
| `PORT`                  | `3000`         | Port inside the container                                                                                 |

### Reverse proxy

The server works over plain `http://` on your LAN and behind a TLS reverse proxy. It reads `X-Forwarded-Proto`, `X-Forwarded-Host` and `X-Forwarded-For`, which Caddy, Traefik and most nginx setups send. If your proxy doesn't send them, set `ORIGIN`.

Those headers are only trusted from connections on loopback or private networks (`TRUST_PROXY=auto`), so visitors reaching the app directly from the internet can't spoof the site address or their IP (which login and gallery rate limits rely on). Set `TRUST_PROXY=false` if there's no proxy at all. The compose file publishes no port, so the proxy is the only way in. With more than one proxy in a chain (e.g. Cloudflare in front of nginx), set `XFF_DEPTH` to the number of proxies.

Allow large request bodies for uploads, and turn off response buffering so client downloads go straight through instead of being written to the proxy's disk first. With nginx:

```nginx
client_max_body_size 512m;
proxy_request_buffering off;
proxy_buffering off;
proxy_set_header X-Forwarded-Proto $scheme;
proxy_set_header X-Forwarded-Host  $host;
proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
```

Caddy needs nothing extra: `photos.example.com { reverse_proxy gallery:3000 }`.

With Coolify, see [Coolify](#coolify) above.

## Links from the previous gallery

Albums and photos imported from the previous version of this app keep working at their old links:
`/album/<slug>` and `/album/<slug>/photo/<id>` redirect to the imported albums.

## Development

Requires Node 22.17+ and [Bun](https://bun.sh) as the package manager. Without `DATABASE_URL`, development uses an embedded Postgres (PGlite) in `./data/postgres`, so nothing else needs installing.

```sh
bun install
bun run dev          # http://localhost:5173 — data is stored in ./data
bun run check        # type-check
bun run db:generate  # after changing src/lib/server/schema.ts: writes a migration to drizzle/
bun run build && bun run start   # production build on http://localhost:3000
```

In development, open the site and use the setup code from the terminal, or set `ADMIN_PASSWORD` in `.env` to skip the wizard.

### Stack

- SvelteKit 3 and Svelte 5 (runes), `adapter-node` with a small custom `server.js`
- Postgres through `pg`, or PGlite (Postgres in WebAssembly) embedded when there's no server; the schema is Drizzle's (`schema.ts`), with SQL migrations in `drizzle/`
- `sharp` for thumbnails (WebP), `exifr` for capture dates and keywords, `yazl` for streaming uncompressed ZIPs with an exact `Content-Length`
- `marked` for album descriptions (raw HTML is escaped, and only safe link protocols are allowed)
- Fonts from `@fontsource` packages, served by the app itself; `pdfkit` embeds the same fonts in invoices
