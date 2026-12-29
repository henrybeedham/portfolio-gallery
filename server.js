// Production entry point. Wraps the SvelteKit adapter-node handler with a few
// self-hosting conveniences:
//
//  - works both directly over http:// and behind a TLS reverse proxy (the request
//    origin is derived from X-Forwarded-Proto / X-Forwarded-Host when present),
//  - ORIGIN pins the public URL if your proxy doesn't send forwarding headers,
//  - forwarding headers are only trusted from a reverse proxy (TRUST_PROXY), so visitors
//    can't spoof the site's origin or their own IP address,
//  - large bodies are only accepted by the upload endpoints; everything else is capped,
//  - graceful shutdown on SIGTERM / SIGINT (docker stop),
//  - LOG_FORMAT=json writes the log as JSON lines, for log collectors,
//  - OpenTelemetry (src/instrumentation.server.ts) loads before the app, so it can trace it.

import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import process from 'node:process';
import { inspect } from 'node:util';

// The client address is computed below and passed to SvelteKit in this header.
const CLIENT_IP_HEADER = 'x-gallery-client-ip';

process.env.PROTOCOL_HEADER ||= 'x-forwarded-proto';
process.env.HOST_HEADER ||= 'x-forwarded-host';
process.env.ADDRESS_HEADER = CLIENT_IP_HEADER;
process.env.BODY_SIZE_LIMIT ||= '512M';

// An empty ORIGIN (e.g. "ORIGIN=" left in .env) means unset. adapter-node reads it too and
// refuses an empty value, so remove it before the handler loads.
const originSetting = process.env.ORIGIN?.trim();
if (originSetting) process.env.ORIGIN = originSetting;
else delete process.env.ORIGIN;

const origin = originSetting ? parseOrigin(originSetting) : null;

function parseOrigin(value) {
	let url;
	try {
		url = new URL(value);
	} catch {
		url = null;
	}
	if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) {
		console.error(
			`[gallery] ORIGIN must be the site’s public URL, e.g. https://photos.example.com (got ${JSON.stringify(value)}).`
		);
		process.exit(1);
	}
	return url;
}
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '0.0.0.0';

/**
 * TRUST_PROXY decides whose X-Forwarded-* headers are believed:
 *  - "auto" (default): connections from loopback and private networks (a reverse proxy on the
 *    same host, in Docker or on the LAN),
 *  - "true": every connection (only when the port isn't reachable except through the proxy),
 *  - "false": nobody (the app is exposed directly).
 */
const trustProxy = (process.env.TRUST_PROXY || 'auto').toLowerCase();
const XFF_DEPTH = Math.max(1, Number(process.env.XFF_DEPTH) || 1);

/** Requests to these paths may carry large bodies (upload pieces of 8 MB, the hero image, backups). */
const LARGE_BODY_PATHS = [
	/^\/setup\/restore\/?$/,
	/^\/admin\/api\/backups\/upload\/?$/,
	/^\/admin\/api\/albums\/\d+\/upload\/?$/,
	/^\/api\/lightroom\/albums\/\d+\/photos\/?$/,
	/^\/admin\/settings\/?$/,
	/^\/admin\/api\/fonts\/?$/,
	// The same, for the iPhone app.
	/^\/api\/app\/v1\/(?:albums\/\d+\/upload|backups\/upload|settings|fonts)\/?$/
];
/** Every other request body (forms, JSON) must fit in this many bytes. */
const SMALL_BODY_LIMIT = 1024 * 1024;
/** Small bodies must arrive within this time, so slow-drip requests can't pile up. */
const SMALL_BODY_TIMEOUT = 30_000;

if (process.env.LOG_FORMAT?.toLowerCase() === 'json') jsonLogs();

/**
 * One JSON object per line, with a time, a level and the message, so a log collector (Loki,
 * Datadog, CloudWatch…) can search and filter it. Errors keep their stack.
 */
function jsonLogs() {
	const levels = { log: 'info', info: 'info', warn: 'warn', error: 'error', debug: 'debug' };
	for (const [method, level] of Object.entries(levels)) {
		console[method] = (...args) => {
			const errors = args.filter((arg) => arg instanceof Error);
			const msg = args
				.map((arg) =>
					arg instanceof Error
						? `${arg.name}: ${arg.message}`
						: typeof arg === 'string'
							? arg
							: inspect(arg, { depth: 4, breakLength: Infinity })
				)
				.join(' ');
			const line = { time: new Date().toISOString(), level, msg };
			if (errors.length) line.stack = errors[0].stack;
			const stream = level === 'error' || level === 'warn' ? process.stderr : process.stdout;
			stream.write(`${JSON.stringify(line)}\n`);
		};
	}
}

const instrumentation = new URL('./build/server/instrumentation.server.js', import.meta.url);
if (fs.existsSync(instrumentation)) await import(instrumentation.href);

const { handler } = await import('./build/handler.js');

/** Proxies can chain values ("https, http"); only the first hop matters. */
function first(value) {
	if (Array.isArray(value)) value = value[0];
	return typeof value === 'string' ? value.split(',')[0].trim() : undefined;
}

function isPrivateAddress(address) {
	if (!address) return false;
	if (address.startsWith('::ffff:')) address = address.slice(7);
	if (net.isIPv4(address)) {
		const [a, b] = address.split('.').map(Number);
		return (
			a === 10 ||
			a === 127 ||
			(a === 172 && b >= 16 && b <= 31) ||
			(a === 192 && b === 168) ||
			(a === 169 && b === 254)
		);
	}
	const lower = address.toLowerCase();
	return lower === '::1' || /^f[cd]/.test(lower) || /^fe[89ab]/.test(lower);
}

function trusted(req) {
	if (trustProxy === 'true') return true;
	if (trustProxy === 'false') return false;
	return isPrivateAddress(req.socket.remoteAddress);
}

/** The address the proxy saw, counting XFF_DEPTH entries from the right of X-Forwarded-For. */
function forwardedFor(req) {
	const raw = req.headers['x-forwarded-for'];
	const list = (Array.isArray(raw) ? raw.join(',') : (raw ?? ''))
		.split(',')
		.map((part) => part.trim())
		.filter(Boolean);
	return list.length >= XFF_DEPTH ? list[list.length - XFF_DEPTH] : undefined;
}

function reject(res, status, message) {
	res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', connection: 'close' });
	res.end(message);
}

/** Caps request bodies outside the upload endpoints. Returns false if the request was rejected. */
function limitBody(req, res) {
	if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return true;
	const pathname = (req.url ?? '/').split('?')[0];
	if (LARGE_BODY_PATHS.some((pattern) => pattern.test(pathname))) return true;

	const length = req.headers['content-length'];
	if (length === undefined) {
		if (req.headers['transfer-encoding']) {
			reject(res, 411, 'Length required');
			return false;
		}
		return true;
	}
	if (Number(length) > SMALL_BODY_LIMIT) {
		reject(res, 413, 'Request body too large');
		return false;
	}
	if (Number(length) > 0) {
		const timer = setTimeout(() => req.destroy(), SMALL_BODY_TIMEOUT);
		const clear = () => clearTimeout(timer);
		req.once('end', clear);
		req.once('close', clear);
		res.once('finish', clear);
	}
	return true;
}

const server = http.createServer((req, res) => {
	const fromProxy = trusted(req);

	// Never let a visitor choose the address SvelteKit sees.
	const address = (fromProxy && forwardedFor(req)) || req.socket.remoteAddress || 'unknown';
	req.headers[CLIENT_IP_HEADER] = address;

	if (origin) {
		req.headers['x-forwarded-proto'] = origin.protocol.replace(':', '');
		req.headers['x-forwarded-host'] = origin.host;
	} else {
		const proto = fromProxy ? first(req.headers['x-forwarded-proto']) : undefined;
		req.headers['x-forwarded-proto'] =
			proto === 'https' || proto === 'http' ? proto : req.socket.encrypted ? 'https' : 'http';
		const forwardedHost = fromProxy ? first(req.headers['x-forwarded-host']) : undefined;
		if (forwardedHost) req.headers['x-forwarded-host'] = forwardedHost;
		else delete req.headers['x-forwarded-host'];
	}

	if (!limitBody(req, res)) return;

	handler(req, res, () => {
		res.statusCode = 404;
		res.end('Not found');
	});
});

// Uploads can be slow, so the overall request timeout stays off; small bodies have their own
// deadline above, and headersTimeout stops clients that never finish sending headers.
server.requestTimeout = 0;
server.headersTimeout = 30_000;
server.keepAliveTimeout = 61_000;

server.listen(port, host, () => {
	console.log(`[gallery] Listening on http://${host}:${port}`);
});

let closing = false;
function shutdown(signal) {
	if (closing) return;
	closing = true;
	console.log(`[gallery] ${signal} received, shutting down…`);
	// Lets the app close its database cleanly (db.ts sets this).
	const closeApp = () =>
		Promise.all([globalThis.__galleryShutdown?.(), globalThis.__galleryTracing?.shutdown()])
			.catch((error) => console.error('[gallery] Shutdown failed:', error))
			.finally(() => process.exit(0));
	server.close(closeApp);
	server.closeIdleConnections?.();
	setTimeout(() => process.exit(0), 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
