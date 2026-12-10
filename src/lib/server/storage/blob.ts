/**
 * Vercel Blob, in a private store. Visitors get presigned GET URLs (made locally from a signing
 * token that's fetched once and kept for days); downloads that need the original file name are
 * streamed through the app instead, since a Blob URL can't rename the file. The browser uploads
 * straight to the store with Blob's client upload (`handleUpload` here, `upload` in the page).
 */
import fs from 'node:fs';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import {
	BlobNotFoundError,
	copy,
	del,
	get,
	head,
	issueSignedToken,
	list,
	presignUrl,
	put,
	type IssuedSignedToken
} from '@vercel/blob';
import { requestedRange } from '../files.js';
import type { ObjectInfo, Storage, StorageConfig } from './types.js';
import { signedUrlWindow } from './window.js';

type BlobConfig = Extract<StorageConfig, { kind: 'blob' }>;

const ACCESS = 'private' as const;

/** Large files go up in parts. */
const MULTIPART_OVER = 64 * 1024 * 1024;

export function blobToken(config: BlobConfig): string | undefined {
	return config.token || process.env.BLOB_READ_WRITE_TOKEN || undefined;
}

function isNotFound(error: unknown) {
	return (
		error instanceof BlobNotFoundError ||
		(error instanceof Error && /not found|does not exist/i.test(error.message))
	);
}

export function blobStorage(config: BlobConfig): Storage {
	const token = blobToken(config);
	const auth = token ? { token } : {};

	let signing: Promise<IssuedSignedToken> | undefined;
	/** A store-wide read token, kept until a day before it expires (they last a week at most). */
	async function readToken(): Promise<IssuedSignedToken> {
		const current = signing && (await signing.catch(() => undefined));
		if (current && current.validUntil - Date.now() > 24 * 60 * 60 * 1000) return current;
		signing = issueSignedToken({
			...auth,
			pathname: '*',
			operations: ['get'],
			validUntil: Date.now() + 7 * 24 * 60 * 60 * 1000 - 60_000
		});
		return signing;
	}

	async function stat(key: string): Promise<ObjectInfo | null> {
		try {
			const info = await head(key, auth);
			return { size: info.size, modified: new Date(info.uploadedAt) };
		} catch (error) {
			if (isNotFound(error)) return null;
			throw error;
		}
	}

	async function open(key: string, headers: Record<string, string> = {}) {
		try {
			const result = await get(key, { ...auth, access: ACCESS, headers });
			return result && result.statusCode === 200 ? result : null;
		} catch (error) {
			if (isNotFound(error)) return null;
			throw error;
		}
	}

	return {
		kind: 'blob',
		local: false,

		async put(key, body, { contentType }) {
			const options = {
				...auth,
				access: ACCESS,
				contentType,
				addRandomSuffix: false,
				allowOverwrite: true,
				cacheControlMaxAge: 60 * 60 * 24 * 365
			};
			if (Buffer.isBuffer(body)) {
				await put(key, body, options);
				return;
			}
			const { size } = await fs.promises.stat(body.file);
			await put(key, fs.createReadStream(body.file), {
				...options,
				multipart: size > MULTIPART_OVER
			});
			if (body.move) await fs.promises.rm(body.file, { force: true });
		},

		async read(key) {
			const result = await open(key);
			if (!result) return null;
			return Buffer.from(await new Response(result.stream).arrayBuffer());
		},

		async stream(key, start = 0) {
			const result = await open(key, start ? { range: `bytes=${start}-` } : {});
			if (!result) return null;
			return Readable.fromWeb(result.stream as unknown as NodeReadableStream<Uint8Array>);
		},

		stat,

		async delete(keys) {
			for (let i = 0; i < keys.length; i += 100) await del(keys.slice(i, i + 100), auth);
		},

		async copy(from, to) {
			await copy(from, to, {
				...auth,
				access: ACCESS,
				addRandomSuffix: false,
				allowOverwrite: true
			});
		},

		async *list(prefix) {
			let cursor: string | undefined;
			do {
				const page = await list({ ...auth, prefix, cursor, limit: 1000 });
				for (const blob of page.blobs) {
					yield { key: blob.pathname, size: blob.size, modified: new Date(blob.uploadedAt) };
				}
				cursor = page.hasMore ? page.cursor : undefined;
			} while (cursor);
		},

		async serve(request, key, options) {
			if (options.disposition?.startsWith('attachment')) {
				// A download under its original name: streamed through, with byte ranges.
				const info = await stat(key);
				if (!info) return null;
				const range = requestedRange(request, info.size, []);
				if (range === 'unsatisfiable') {
					return new Response(null, {
						status: 416,
						headers: { 'content-range': `bytes */${info.size}` }
					});
				}
				const result = await open(key, range ? { range: `bytes=${range.start}-${range.end}` } : {});
				if (!result) return null;
				const headers = new Headers({
					'content-type': options.type,
					'cache-control': options.cacheControl,
					'content-disposition': options.disposition,
					'accept-ranges': 'bytes',
					'content-length': String(range ? range.end - range.start + 1 : info.size),
					'x-content-type-options': 'nosniff'
				});
				if (range) headers.set('content-range', `bytes ${range.start}-${range.end}/${info.size}`);
				return new Response(result.stream, { status: range ? 206 : 200, headers });
			}
			const window = signedUrlWindow();
			const { presignedUrl } = await presignUrl(await readToken(), {
				operation: 'get',
				pathname: key,
				access: ACCESS,
				validUntil: window.until
			});
			return new Response(null, {
				status: 302,
				headers: {
					location: presignedUrl,
					'cache-control': `private, max-age=${window.cacheSeconds}`
				}
			});
		},

		// The page uploads with Blob's own client (upload-direct.ts answers its token request).
		async directUpload() {
			return null;
		},

		async test() {
			if (!token && !process.env.VERCEL_OIDC_TOKEN) {
				return 'Add a read-write token for the Blob store.';
			}
			const key = `tmp/storage-test-${Date.now()}.txt`;
			try {
				await this.put(key, Buffer.from('ok'), { contentType: 'text/plain' });
				const back = await this.read(key);
				await this.delete([key]);
				return back?.toString() === 'ok' ? null : 'The test file came back different.';
			} catch (error) {
				const message = (error as Error).message;
				if (/public/i.test(message) && /private/i.test(message)) {
					return 'That Blob store is public. Create a private store for the gallery, so photos in private albums can’t be seen by anyone with a link.';
				}
				return message;
			}
		}
	};
}

/** The origins pages talk to: Blob's upload API and its stores. */
export const BLOB_ORIGINS = {
	serve: ['https://*.blob.vercel-storage.com'],
	upload: ['https://vercel.com', 'https://*.blob.vercel-storage.com']
};
