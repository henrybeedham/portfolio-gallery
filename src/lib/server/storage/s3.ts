/**
 * S3-compatible storage: Amazon S3, Cloudflare R2, Backblaze B2, Wasabi, MinIO and the like.
 * Requests are signed with SigV4 (aws4fetch). Visitors get presigned GET URLs, and the browser
 * uploads straight to presigned PUT URLs, so neither passes through the app.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { Readable } from 'node:stream';
import { AwsClient } from 'aws4fetch';
import type { DirectUpload, ObjectInfo, ServeOptions, Storage, StorageConfig } from './types.js';
import { signedUrlCache, signedUrlWindow } from './window.js';

type S3Config = Extract<StorageConfig, { kind: 's3' }>;

/** Files larger than this go up in parts (S3 takes at most 5 GB in one request). */
const MULTIPART_OVER = 96 * 1024 * 1024;
/** Parts must be at least 5 MB, except the last. */
const PART_SIZE = 32 * 1024 * 1024;

function encodeKey(key: string) {
	return key.split('/').map(encodeURIComponent).join('/');
}

function xmlValues(xml: string, tag: string): string[] {
	return [...xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) =>
		m[1]
			.replace(/&quot;/g, '"')
			.replace(/&apos;/g, "'")
			.replace(/&lt;/g, '<')
			.replace(/&gt;/g, '>')
			.replace(/&amp;/g, '&')
	);
}

async function problem(response: Response) {
	const text = await response.text().catch(() => '');
	const code = xmlValues(text, 'Code')[0];
	const message = xmlValues(text, 'Message')[0];
	return `${response.status}${code ? ` ${code}` : ''}${message ? `: ${message}` : ''}`;
}

export function s3Storage(
	config: S3Config,
	/** Smaller sizes let the tests exercise multipart uploads. */
	sizes: { multipartOver?: number; partSize?: number } = {}
): Storage & { configureCors(origin: string): Promise<string | null> } {
	const multipartOver = sizes.multipartOver ?? MULTIPART_OVER;
	const partSize = sizes.partSize ?? PART_SIZE;
	const client = new AwsClient({
		accessKeyId: config.accessKeyId,
		secretAccessKey: config.secretAccessKey,
		service: 's3',
		region: config.region || 'auto',
		retries: 3
	});
	const endpoint = new URL(config.endpoint.replace(/\/+$/, ''));

	/** The bucket's base URL, path-style or virtual-hosted. */
	const bucketUrl = config.pathStyle
		? `${endpoint.origin}${endpoint.pathname.replace(/\/$/, '')}/${encodeURIComponent(config.bucket)}`
		: `${endpoint.protocol}//${config.bucket}.${endpoint.host}${endpoint.pathname.replace(/\/$/, '')}`;
	const objectUrl = (key: string) => `${bucketUrl}/${encodeKey(key)}`;

	async function send(url: string, init: RequestInit & { duplex?: 'half' } = {}) {
		return client.fetch(url, init as RequestInit);
	}

	async function head(key: string): Promise<ObjectInfo | null> {
		const response = await send(objectUrl(key), { method: 'HEAD' });
		if (response.status === 404 || response.status === 403) return null;
		if (!response.ok) throw new Error(`Reading ${key} from the bucket failed: ${response.status}`);
		return {
			size: Number(response.headers.get('content-length') ?? 0),
			modified: new Date(response.headers.get('last-modified') ?? Date.now())
		};
	}

	async function putFile(key: string, file: string, contentType: string) {
		const { size } = await fsp.stat(file);
		if (size <= multipartOver) {
			const response = await send(objectUrl(key), {
				method: 'PUT',
				body: Readable.toWeb(fs.createReadStream(file)) as ReadableStream,
				headers: { 'content-type': contentType, 'content-length': String(size) },
				duplex: 'half'
			});
			if (!response.ok) throw new Error(`Saving ${key} failed: ${await problem(response)}`);
			return;
		}
		// Larger files go up in parts.
		const create = await send(`${objectUrl(key)}?uploads`, {
			method: 'POST',
			headers: { 'content-type': contentType }
		});
		if (!create.ok) throw new Error(`Saving ${key} failed: ${await problem(create)}`);
		const uploadId = xmlValues(await create.text(), 'UploadId')[0];
		const parts: string[] = [];
		const handle = await fsp.open(file, 'r');
		try {
			for (let offset = 0, number = 1; offset < size; offset += partSize, number++) {
				const length = Math.min(partSize, size - offset);
				const chunk = Buffer.alloc(length);
				await handle.read(chunk, 0, length, offset);
				const response = await send(
					`${objectUrl(key)}?partNumber=${number}&uploadId=${encodeURIComponent(uploadId)}`,
					{ method: 'PUT', body: new Uint8Array(chunk) }
				);
				if (!response.ok) throw new Error(`Saving ${key} failed: ${await problem(response)}`);
				parts.push(response.headers.get('etag') ?? '');
			}
			const body =
				'<CompleteMultipartUpload>' +
				parts
					.map((etag, i) => `<Part><PartNumber>${i + 1}</PartNumber><ETag>${etag}</ETag></Part>`)
					.join('') +
				'</CompleteMultipartUpload>';
			const done = await send(`${objectUrl(key)}?uploadId=${encodeURIComponent(uploadId)}`, {
				method: 'POST',
				body,
				headers: { 'content-type': 'application/xml' }
			});
			const text = await done.text();
			if (!done.ok || text.includes('<Error>'))
				throw new Error(`Saving ${key} failed: ${text.slice(0, 300)}`);
		} catch (error) {
			await send(`${objectUrl(key)}?uploadId=${encodeURIComponent(uploadId)}`, {
				method: 'DELETE'
			}).catch(() => {});
			throw error;
		} finally {
			await handle.close();
		}
	}

	/** A presigned URL, the same for a few hours so browsers can cache what it points to. */
	async function presign(
		key: string,
		method: 'GET' | 'PUT',
		query: Record<string, string>,
		window = signedUrlWindow()
	) {
		const url = new URL(objectUrl(key));
		url.searchParams.set('X-Amz-Expires', String(window.seconds));
		for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);
		const signed = await client.sign(url.toString(), {
			method,
			aws: { signQuery: true, datetime: window.datetime }
		});
		return signed.url;
	}

	const signed = signedUrlCache();

	function signedGet(key: string, options: ServeOptions, window = signedUrlWindow()) {
		const query: Record<string, string> = {
			'response-content-type': options.type,
			'response-cache-control': options.cacheControl
		};
		if (options.disposition) query['response-content-disposition'] = options.disposition;
		const id = `${key}\n${options.type}\n${options.cacheControl}\n${options.disposition ?? ''}`;
		return signed(id, window.datetime, () => presign(key, 'GET', query, window));
	}

	return {
		kind: 's3',
		local: false,

		async put(key, body, { contentType }) {
			if (Buffer.isBuffer(body)) {
				const response = await send(objectUrl(key), {
					method: 'PUT',
					body: new Uint8Array(body),
					headers: { 'content-type': contentType }
				});
				if (!response.ok) throw new Error(`Saving ${key} failed: ${await problem(response)}`);
			} else {
				await putFile(key, body.file, contentType);
				if (body.move) await fsp.rm(body.file, { force: true });
			}
		},

		async read(key) {
			const response = await send(objectUrl(key));
			if (response.status === 404) return null;
			if (!response.ok) throw new Error(`Reading ${key} failed: ${await problem(response)}`);
			return Buffer.from(await response.arrayBuffer());
		},

		async stream(key, start = 0) {
			const response = await send(objectUrl(key), {
				headers: start ? { range: `bytes=${start}-` } : {}
			});
			if (response.status === 404) return null;
			if (!response.ok || !response.body) {
				throw new Error(`Reading ${key} failed: ${await problem(response)}`);
			}
			return Readable.fromWeb(response.body as import('node:stream/web').ReadableStream);
		},

		stat: head,

		async delete(keys) {
			// A few at a time: DeleteObjects needs a checksum header some services don't accept.
			for (let i = 0; i < keys.length; i += 8) {
				await Promise.all(
					keys.slice(i, i + 8).map(async (key) => {
						const response = await send(objectUrl(key), { method: 'DELETE' });
						if (!response.ok && response.status !== 404) {
							throw new Error(`Deleting ${key} failed: ${await problem(response)}`);
						}
					})
				);
			}
		},

		async copy(from, to) {
			const response = await send(objectUrl(to), {
				method: 'PUT',
				headers: { 'x-amz-copy-source': `/${config.bucket}/${encodeKey(from)}` }
			});
			const text = await response.text();
			if (!response.ok || text.includes('<Error>')) {
				throw new Error(`Copying ${from} failed: ${response.status} ${text.slice(0, 200)}`);
			}
		},

		async *list(prefix) {
			let token: string | undefined;
			do {
				const url = new URL(bucketUrl + '/');
				url.searchParams.set('list-type', '2');
				url.searchParams.set('prefix', prefix);
				if (token) url.searchParams.set('continuation-token', token);
				const response = await send(url.toString());
				if (!response.ok) throw new Error(`Listing the bucket failed: ${await problem(response)}`);
				const xml = await response.text();
				for (const item of xml.match(/<Contents>[\s\S]*?<\/Contents>/g) ?? []) {
					yield {
						key: xmlValues(item, 'Key')[0],
						size: Number(xmlValues(item, 'Size')[0] ?? 0),
						modified: new Date(xmlValues(item, 'LastModified')[0] ?? Date.now())
					};
				}
				token =
					xmlValues(xml, 'IsTruncated')[0] === 'true'
						? xmlValues(xml, 'NextContinuationToken')[0]
						: undefined;
			} while (token);
		},

		url: (key, options) => signedGet(key, options),

		async serve(_request, key, options: ServeOptions) {
			const window = signedUrlWindow();
			const location = await signedGet(key, options, window);
			return new Response(null, {
				status: 302,
				headers: {
					location,
					// The redirect itself is kept until shortly before the signed URL stops working.
					'cache-control': options.disposition
						? 'private, no-store'
						: `private, max-age=${window.cacheSeconds}`
				}
			});
		},

		async directUpload(key, contentType): Promise<DirectUpload> {
			const url = await presign(key, 'PUT', {}, signedUrlWindow(3600, 0));
			return { url, method: 'PUT', headers: { 'content-type': contentType } };
		},

		async test() {
			const key = `tmp/storage-test-${Date.now()}.txt`;
			try {
				await this.put(key, Buffer.from('ok'), { contentType: 'text/plain' });
				const back = await this.read(key);
				await this.delete([key]);
				return back?.toString() === 'ok' ? null : 'The test file came back different.';
			} catch (error) {
				return (error as Error).message;
			}
		},

		/**
		 * Lets this site's pages upload straight to the bucket (CORS). Leaves rules that already
		 * allow it alone, and doesn't replace a bucket's other rules. Returns a problem, or null.
		 */
		async configureCors(origin) {
			const url = `${bucketUrl}/?cors`;
			const current = await send(url);
			const xml = current.ok ? await current.text() : '';
			const rules = xml.match(/<CORSRule>[\s\S]*?<\/CORSRule>/g) ?? [];
			const allows = rules.some(
				(rule) =>
					xmlValues(rule, 'AllowedMethod').includes('PUT') &&
					xmlValues(rule, 'AllowedOrigin').some((o) => o === '*' || o === origin)
			);
			if (allows) return null;
			const ours =
				'<CORSRule>' +
				`<AllowedOrigin>${origin}</AllowedOrigin>` +
				['GET', 'HEAD', 'PUT'].map((m) => `<AllowedMethod>${m}</AllowedMethod>`).join('') +
				'<AllowedHeader>*</AllowedHeader><ExposeHeader>ETag</ExposeHeader>' +
				'<MaxAgeSeconds>3600</MaxAgeSeconds></CORSRule>';
			const body = `<CORSConfiguration>${rules.join('')}${ours}</CORSConfiguration>`;
			const md5 = (await import('node:crypto')).createHash('md5').update(body).digest('base64');
			const response = await send(url, {
				method: 'PUT',
				body,
				headers: { 'content-type': 'application/xml', 'content-md5': md5 }
			});
			if (response.ok) return null;
			return `The bucket doesn’t allow uploads from ${origin} yet, and setting that up failed (${await problem(response)}). Add a CORS rule allowing PUT from ${origin} in your storage provider’s settings.`;
		}
	};
}

/** The origins pages talk to: where uploads go and where media is served from. */
export function s3Origins(config: S3Config): string[] {
	const endpoint = new URL(config.endpoint);
	return [
		config.pathStyle ? endpoint.origin : `${endpoint.protocol}//${config.bucket}.${endpoint.host}`
	];
}
