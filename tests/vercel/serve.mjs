// @ts-nocheck -- a test script, run as plain Node.
// Runs the Vercel build output (`VERCEL=1 bun run build`) as a local server, the way Vercel routes
// requests: static files first, then the function, with Vercel's 4.5 MB limit on request bodies.
// Used by smoke.mjs; start it with VERCEL=1 and DATABASE_URL set.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
const root = path.resolve(import.meta.dirname, '../../.vercel/output');
/** The one real function directory (the others are links to it), with the entry its config names. */
function findFunction(dir) {
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const full = path.join(dir, entry.name);
		if (entry.isSymbolicLink() || !entry.isDirectory()) continue;
		if (entry.name.endsWith('.func') && fs.existsSync(path.join(full, '.vc-config.json'))) {
			return full;
		}
		const found = findFunction(full);
		if (found) return found;
	}
	return null;
}
const fn = findFunction(path.join(root, 'functions'));
if (!fn) throw new Error('No function in .vercel/output. Run `VERCEL=1 bun run build` first.');
// Where the entry sits inside the function depends on where the project was built from.
const config = JSON.parse(fs.readFileSync(path.join(fn, '.vc-config.json'), 'utf8'));
process.chdir(fn);
const { default: handler } = await import(path.join(fn, config.handler));
const port = Number(process.env.PORT || 4330);
const TYPES = {
	'.js': 'text/javascript',
	'.css': 'text/css',
	'.woff2': 'font/woff2',
	'.svg': 'image/svg+xml',
	'.json': 'application/json'
};
http
	.createServer(async (req, res) => {
		const url = new URL(req.url, `http://127.0.0.1:${port}`);
		const file = path.join(root, 'static', decodeURIComponent(url.pathname));
		if (
			url.pathname !== '/' &&
			file.startsWith(path.join(root, 'static')) &&
			fs.existsSync(file) &&
			fs.statSync(file).isFile()
		) {
			res.writeHead(200, {
				'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream'
			});
			return fs.createReadStream(file).pipe(res);
		}
		// Vercel's 4.5 MB request limit.
		const length = Number(req.headers['content-length'] ?? 0);
		if (length > 4.5 * 1024 * 1024) {
			res.writeHead(413);
			return res.end('FUNCTION_PAYLOAD_TOO_LARGE');
		}
		const headers = new Headers();
		for (const [k, v] of Object.entries(req.headers))
			if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
		headers.set('x-forwarded-for', req.headers['x-forwarded-for'] ?? '127.0.0.1');
		const hasBody = !['GET', 'HEAD'].includes(req.method);
		const request = new Request(url, {
			method: req.method,
			headers,
			body: hasBody ? Readable.toWeb(req) : undefined,
			duplex: 'half'
		});
		try {
			const response = await handler.fetch(request);
			const out = {};
			response.headers.forEach((v, k) => {
				if (k !== 'set-cookie') out[k] = v;
			});
			const cookies = response.headers.getSetCookie();
			if (cookies.length) out['set-cookie'] = cookies;
			res.writeHead(response.status, out);
			if (response.body) Readable.fromWeb(response.body).pipe(res);
			else res.end();
		} catch (error) {
			console.error(error);
			res.writeHead(500);
			res.end(String(error));
		}
	})
	.listen(port, '127.0.0.1', () => console.log(`[harness] http://127.0.0.1:${port}`));
