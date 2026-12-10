/**
 * A small HTTP client for the integration tests: same-origin requests by default, a cookie jar,
 * and helpers for the admin's forms and APIs.
 *
 * Rate limits are per client address. The server trusts X-Forwarded-For from loopback (as from a
 * reverse proxy), so each client gets its own made-up address and tests don't use up each other's
 * attempts.
 */
import crypto from 'node:crypto';
import { inject } from 'vitest';
import { TEST_ADMIN } from '../server.js';

export const baseURL = () => inject('baseURL');

let addressCounter = 1;

export class Client {
	cookies = new Map<string, string>();
	readonly ip = `10.${Math.floor(Math.random() * 250)}.${Math.floor(addressCounter / 250)}.${addressCounter++ % 250}`;

	/** `base` is another server than the shared one (tests that start their own). */
	constructor(readonly base?: string) {}

	url(path: string) {
		return new URL(path, this.base ?? baseURL()).href;
	}

	async fetch(
		path: string,
		init: Omit<RequestInit, 'headers'> & {
			origin?: string | null;
			headers?: Record<string, string>;
		} = {}
	): Promise<Response> {
		const headers: Record<string, string> = { 'x-forwarded-for': this.ip, ...init.headers };
		const method = (init.method ?? 'GET').toUpperCase();
		// Browsers send Origin on every non-GET request; null leaves it out.
		if (init.origin !== null && method !== 'GET' && method !== 'HEAD') {
			headers.origin ??= init.origin ?? new URL(this.base ?? baseURL()).origin;
		}
		if (this.cookies.size) {
			headers.cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
		}
		const response = await fetch(this.url(path), { ...init, headers, redirect: 'manual' });
		for (const cookie of response.headers.getSetCookie()) {
			const [pair, ...attributes] = cookie.split(';');
			const index = pair.indexOf('=');
			const name = pair.slice(0, index).trim();
			const value = pair.slice(index + 1).trim();
			const expired = attributes.some((a) =>
				/max-age=0\b|expires=thu, 01 jan 1970/i.test(a.trim())
			);
			if (!value || expired) this.cookies.delete(name);
			else this.cookies.set(name, value);
		}
		return response;
	}

	get(path: string, headers: Record<string, string> = {}) {
		return this.fetch(path, { headers: { accept: 'text/html,*/*', ...headers } });
	}

	/** A form post, as a browser without JavaScript sends it. */
	form(path: string, fields: Record<string, string>, init: { origin?: string | null } = {}) {
		return this.fetch(path, {
			method: 'POST',
			body: new URLSearchParams(fields).toString(),
			headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'text/html' },
			...init
		});
	}

	/** A form action called the way `use:enhance` does, which answers with JSON. */
	async action(path: string, fields: Record<string, string>) {
		const response = await this.fetch(path, {
			method: 'POST',
			body: new URLSearchParams(fields).toString(),
			headers: {
				'content-type': 'application/x-www-form-urlencoded',
				accept: 'application/json',
				'x-sveltekit-action': 'true'
			}
		});
		return {
			response,
			body: (await response.json()) as {
				type: string;
				status?: number;
				data?: string;
				location?: string;
			}
		};
	}

	json(path: string, body: unknown, method = 'POST') {
		return this.fetch(path, {
			method,
			body: JSON.stringify(body),
			headers: { 'content-type': 'application/json' }
		});
	}

	async signIn(password = TEST_ADMIN.password) {
		return this.form('/admin/login', { username: TEST_ADMIN.username, password });
	}
}

/** A signed-in admin. */
export async function admin() {
	const client = new Client();
	const response = await client.signIn();
	if (response.status !== 303 || !client.cookies.has('gallery_session')) {
		throw new Error(`Sign-in failed: ${response.status} ${await response.text()}`);
	}
	return client;
}

let albumCounter = 0;

/** Creates an album through the admin's form; returns its id and slug. */
export async function createAlbum(
	client: Client,
	fields: Record<string, string> = {}
): Promise<{ id: number; slug: string }> {
	albumCounter++;
	const title =
		fields.title ?? `Integration ${albumCounter} ${crypto.randomBytes(3).toString('hex')}`;
	const response = await client.form('/admin/albums/new', { is_public: 'on', ...fields, title });
	const location = response.headers.get('location') ?? '';
	const id = Number(/\/admin\/albums\/(\d+)$/.exec(location)?.[1]);
	if (response.status !== 303 || !id) {
		throw new Error(`Album creation failed: ${response.status} ${await response.text()}`);
	}
	const slug =
		fields.slug ??
		title
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-|-$/g, '');
	return { id, slug };
}

/** Uploads a file to an album with the chunked protocol, in pieces of `chunk` bytes. */
export async function uploadFile(
	client: Client,
	albumId: number,
	name: string,
	data: Buffer,
	options: { chunk?: number; path?: string; headers?: Record<string, string> } = {}
) {
	const id = crypto.randomBytes(16).toString('hex');
	const chunk = options.chunk ?? 8 * 1024 * 1024;
	let response: Response | undefined;
	for (let offset = 0; offset < data.length || offset === 0; offset += chunk) {
		response = await client.fetch(options.path ?? `/admin/api/albums/${albumId}/upload`, {
			method: 'POST',
			body: new Uint8Array(data.subarray(offset, offset + chunk)),
			headers: {
				'content-type': 'application/octet-stream',
				'x-upload-id': id,
				'x-upload-offset': String(offset),
				'x-upload-size': String(data.length),
				'x-filename': encodeURIComponent(name),
				...options.headers
			}
		});
		if (!response.ok) return response;
		if (data.length === 0) break;
	}
	return response!;
}
