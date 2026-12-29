<img src="assets/icon.svg" width="56" height="56" alt="">

# Client Gallery

A self-hosted photography site: a portfolio for everyone, private galleries for clients, and an
admin area for the rest of the work. One app, your own server or a free Vercel account.

![The homepage, in the Harbour theme’s dark side](assets/screenshots/home.jpg)

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fhenrybeedham%2Fportfolio-gallery&project-name=portfolio-gallery&repository-name=portfolio-gallery&products=%5B%7B%22type%22%3A%22integration%22%2C%22group%22%3A%22postgres%22%7D%5D&stores=%5B%7B%22type%22%3A%22blob%22%2C%22access%22%3A%22private%22%7D%5D)
[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/deploy/client-gallery)

Example site: [henrybeedham.com](https://henrybeedham.com)

## Features

- **A portfolio** with a hero image, a featured album and every gallery you choose to show.
- **Client galleries** at their own address, with a password or an expiry date if you like.
  Clients download single photos, a selection or everything as one ZIP, which resumes if it’s cut
  off.
- **Photos and videos**, uploaded in the browser or published from Lightroom Classic. Captions and
  keywords come with them.
- **Sections and tags** to split a big album up, and a viewer with swipe, keyboard and shareable
  links.
- **Themes** with a light and a dark side, sixteen fonts (or your own), corner rounding and
  spacing, and a theme editor that works from three colours. Any album can have its own look.
- **Jobs, invoices and enquiries**: a calendar of shoots, PDF invoices, an enquiry form and
  analytics of income and visits. Only want the galleries? Turn the rest off.
- **Notifications** on your phone or in Discord when clients download, and iPhone widgets.
- **An iPhone and iPad app** that does everything the admin area does, with widgets, Siri and
  sharing straight into an album. [Build it yourself](ios/README.md) for now; it isn’t on the App
  Store.
- **An MCP server**, so AI assistants (Claude, ChatGPT, Cursor and others) can look things up and
  make changes. Nothing they do can delete anything.
- **Backups** you can restore anywhere, and photos on your own disk, in an S3 bucket or in Vercel
  Blob.

| Galleries                                                      | The viewer                                                |
| -------------------------------------------------------------- | --------------------------------------------------------- |
| ![An album with sections](assets/screenshots/album.jpg)        | ![A photo in the viewer](assets/screenshots/lightbox.jpg) |
| **Dashboard**                                                  | **Album editor**                                          |
| ![The admin dashboard](assets/screenshots/admin-dashboard.jpg) | ![Editing an album](assets/screenshots/admin-album.jpg)   |

<img src="assets/screenshots/phone-album.jpg" width="300" alt="An album on a phone">

Screenshots: the default look (Harbour, in dark mode, with Lora headings, 11px corners and 10px
between photos), with photos from [Unsplash](https://unsplash.com) and a made-up photographer.

## Contents

- [Deploy](#deploy)
- [First run](#first-run)
- [Updating](#updating)
- [Features you don’t need](#features-you-dont-need)
- [Configuration](#configuration)
- [Error reporting and observability](#error-reporting-and-observability)
- [Storage and backups](#storage-and-backups)
- [Local development](#local-development)
- [FAQ](#faq)

## Deploy

Pick whichever suits you. They all run the same app.

### Vercel (free, no server)

1. Click **Deploy with Vercel** above. It copies this repository to your GitHub account and makes
   a project with a Postgres database (choose **Neon**) and a **private** Blob store for photos.
   When connecting the Blob store, tick the option to add a read-write token.
2. Open the new site. It asks for a setup code: find it in the project’s **Logs** tab.
3. Follow the [setup wizard](#first-run).

The site runs in the same region as its database, so pick a database region near you and your
clients. It’s read from the database’s address when the site is built. To choose it yourself, set
`FUNCTION_REGION` to one of [Vercel’s regions](https://vercel.com/docs/regions), such as `lhr1`, and
redeploy.

On Vercel there’s no ffmpeg, so videos play as uploaded, and maintenance tasks move along while
their page is open. Everything else is the same.

It’s built to fit Vercel’s free plan. Public pages are kept by Vercel’s CDN until you change
something, along with public photos kept in Vercel Blob, so a visit costs little more than one small
function call to count it. Two things to know:

- Vercel Blob’s free allowance is 1 GB, and each photo is stored as about five files. For more
  than a few hundred photos, use a [Cloudflare R2](https://developers.cloudflare.com/r2/) bucket
  (10 GB free, no charge for downloads) under **Settings → Storage**.
- Whole-album ZIP downloads pass through the app, so they count towards Vercel’s data transfer.
  Single photos don’t.

### Railway (one click, usage-based)

1. Click **Deploy on Railway** above, sign in and choose **Deploy**.
2. Copy `ADMIN_PASSWORD` from the service’s **Variables** tab.
3. Open the address under **Settings → Networking** and sign in at `/admin/login` as `admin`.

Grow the volume as your library grows. To use your own domain, add it under **Settings →
Networking**.

### Docker (your own machine or server)

```sh
docker run -d --name gallery --restart unless-stopped \
  -p 3000:3000 -v gallery-data:/data \
  ghcr.io/henrybeedham/portfolio-gallery:latest
```

Open <http://localhost:3000>. The setup code is in `docker logs gallery`.

### Docker Compose (with a Postgres server)

```sh
git clone https://github.com/henrybeedham/portfolio-gallery.git && cd portfolio-gallery
cp .env.example .env    # optional: POSTGRES_PASSWORD, ORIGIN, …
docker compose up -d
docker compose logs gallery   # the setup code
```

Photos go in `./data` and the database in `./postgres`. The compose file publishes no port: put
it behind a reverse proxy (see [the FAQ](#how-do-i-put-it-behind-a-reverse-proxy)), or add
`ports: ['3000:3000']` to the `gallery` service.

**Coolify**: create a resource from this repository with the **Docker Compose** build pack, give
the `gallery` service a domain with port 3000 (`https://photos.example.com:3000`) and set
`POSTGRES_PASSWORD`.

## First run

A new site opens a setup wizard. It asks for a one-off code from the server’s log (with Docker,
also in `data/.setup-code`), then:

1. creates your admin account, and offers a passkey (Face ID, Touch ID, Windows Hello);
2. asks where photos should live (this server, an S3 bucket or Vercel Blob);
3. asks which features you’ll use;
4. asks for the site’s name and theme.

Or choose **Restore a Backup** to bring a site across from somewhere else.

To skip the wizard, set `ADMIN_PASSWORD` (and `ADMIN_USERNAME`) before the first start. Locked
out? Start the app with `RESET_ADMIN_PASSWORD` set, sign in, then remove it.

## Updating

- **Docker**: `docker compose pull && docker compose up -d` (or pull and recreate the container).
  The admin says when a new image is out, under **Settings → Updates**.
- **Railway**: redeploy the service.
- **Vercel**: the Deploy button makes a copy rather than a fork, so open **Settings → Updates** in
  the admin and choose **Update Now**. The first time, it asks for a GitHub token that can write to
  your copy; the page links to GitHub’s form already filled in.

The database is backed up automatically before every update.

## Features you don’t need

Under **Settings → Features** (and in the setup wizard), turn off any of:

| Feature    | What goes                                                           |
| ---------- | ------------------------------------------------------------------- |
| Jobs       | Jobs, the calendar feed, linking galleries to jobs                  |
| Invoices   | Invoices, money on the dashboard, fees on jobs, the tax year export |
| Enquiries  | The homepage enquiry form and the Enquiries page                    |
| Analytics  | The Analytics page and visit sources (views are still counted)      |
| Lightroom  | The plugin and its API                                              |
| iPhone App | The app’s sign-in and API                                           |
| Widgets    | The Scriptable iPhone widgets and their API                         |
| MCP        | The MCP server and its sign-in                                      |

<img src="assets/screenshots/admin-features.jpg" width="640" alt="Settings → Features">

A feature that’s off disappears everywhere: the sidebar, the dashboard, search, widgets, MCP tools
and its addresses, which answer 404. Nothing is deleted; turn it back on and it’s all there.

## Configuration

Everything else is set in the admin. These environment variables are all optional.

| Variable                | Default        | What it does                                                         |
| ----------------------- | -------------- | -------------------------------------------------------------------- |
| `DATABASE_URL`          | embedded       | A Postgres URL. Without one, an embedded Postgres is kept in `/data` |
| `ADMIN_USERNAME`        | `admin`        | With `ADMIN_PASSWORD`, the account made on first start               |
| `ADMIN_PASSWORD`        | wizard         | Makes the admin account on first start instead of the wizard         |
| `RESET_ADMIN_PASSWORD`  |                | Sets a new password on start, for when you’re locked out             |
| `ORIGIN`                | automatic      | The public address, if your proxy doesn’t send `X-Forwarded-Host`    |
| `TRUST_PROXY`           | `auto`         | Whose `X-Forwarded-*` headers to trust: `auto`, `true` or `false`    |
| `XFF_DEPTH`             | `1`            | How many proxies are in front of the app                             |
| `BODY_SIZE_LIMIT`       | `512M`         | The largest upload request (photos and videos go up in 8 MB pieces)  |
| `BLOB_READ_WRITE_TOKEN` |                | A Vercel Blob store, used by default on Vercel                       |
| `SESSION_SECRET`        | generated      | Overrides the cookie-signing secret kept in the database             |
| `IMPORT_DIR`            | `/data/import` | A folder to import photos from (album → **Maintenance → Import**)    |
| `PUID` / `PGID`         | `1000`         | The user and group the container runs as                             |
| `PORT`                  | `3000`         | The port inside the container                                        |

## Error reporting and observability

**Settings → Errors** lists everything that has gone wrong, on the server or in visitors’ browsers,
grouped by kind with a count. You’re notified (push and Discord) the first time each kind happens,
and again if one you marked fixed comes back. Visitors who hit an error see a short reference that
matches its entry.

To send them elsewhere too, set any of these:

| Variable                      | What it does                                                                                                                               |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `SENTRY_DSN`                  | Sends every error to [Sentry](https://sentry.io) or a self-hosted [GlitchTip](https://glitchtip.com) or [Bugsink](https://www.bugsink.com) |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | Traces every request, page load and form action with OpenTelemetry, to any OTLP collector (Grafana, Honeycomb, Jaeger, Axiom, SigNoz…)     |
| `OTEL_EXPORTER_OTLP_HEADERS`  | Headers for the collector, such as an API key (`x-honeycomb-team=…`)                                                                       |
| `OTEL_SERVICE_NAME`           | The service name in traces (default `portfolio-gallery`)                                                                                   |
| `OTEL_TRACES_SAMPLER_ARG`     | The share of requests to trace, from 0 to 1 (default 1)                                                                                    |
| `LOG_FORMAT=json`             | Writes the log as JSON lines, for Loki, Datadog, CloudWatch and the like                                                                   |

`/healthz` answers `ok` once the database is reachable, for uptime monitors and Docker’s health
check. **Settings → Errors → Send a Test Error** checks the whole chain.

## Storage and backups

Photos, videos, thumbnails and backups live on the server’s disk (`/data`) unless you choose an
S3-compatible bucket (Amazon S3, Cloudflare R2, Backblaze B2, MinIO…) or Vercel Blob, in the wizard
or under **Settings → Storage**. **Copy and Switch** moves everything across and checks it before
switching over.

The database is backed up automatically (the last ten are kept) and whenever you like under
**Settings → Backups**. A backup restores into any installation. **Download Everything** gives you
the database and every original as one ZIP.

## Local development

Node 22+ and [Bun](https://bun.sh). Without `DATABASE_URL`, an embedded Postgres is used, so
nothing else is needed.

```sh
bun install
bun run dev        # http://localhost:5173, data in ./data
bun run check      # types
bun run test       # unit tests
bun run build && bun run start   # the production build on http://localhost:3000
```

The stack: SvelteKit and Svelte 5, Tailwind CSS and shadcn-svelte, Postgres (or PGlite) with
Drizzle, sharp for images and PDFKit for invoices. [AGENTS.md](AGENTS.md) explains the codebase. The
iPhone app is in [ios](ios/README.md).

## FAQ

#### How do I put it behind a reverse proxy?

> It reads `X-Forwarded-Proto`, `X-Forwarded-Host` and `X-Forwarded-For`, which Caddy, Traefik
> and most nginx setups send (trusted only from private networks). Caddy needs nothing more than
> `photos.example.com { reverse_proxy gallery:3000 }`. With nginx, allow large uploads and turn
> off buffering so downloads stream:
>
> ```nginx
> client_max_body_size 512m;
> proxy_request_buffering off;
> proxy_buffering off;
> proxy_set_header X-Forwarded-Proto $scheme;
> proxy_set_header X-Forwarded-Host  $host;
> proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
> ```

#### How do I move a site to another host, or to Vercel?

> Point both sites at the same photos (on the old one, **Settings → Storage**, choose the new
> bucket or Blob store, then **Copy and Switch**), make a backup under **Settings → Backups**, and
> on the new site choose **Restore a Backup** in the setup wizard. Then move your domain.

#### Are private galleries hidden from search engines?

> Only albums listed on the homepage are indexed. Every other album, even a public one, is marked
> `noindex`, left out of `/sitemap.xml` and never named in `robots.txt`.

#### Does it track visitors?

> Views are counted without cookies. IP addresses are held in memory for half an hour, to count a
> visitor once, and never stored. Admin visits aren’t counted. Turn Analytics off to stop
> recording where visits come from.

#### How do I import a folder of photos?

> Put them in `./import`, or `./import/<album-slug>` for one album, then open the album’s
> **Maintenance** tab and choose **Import**.

#### Which themes are built in?

> Paper, Green, Linen, Harbour, Midnight Ink and Aubergine, each with a light and a dark side.
> Make your own under **Settings → Appearance → Create Theme**, or import one
> ([the format](src/lib/themes/README.md)).
