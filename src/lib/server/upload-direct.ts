/**
 * Uploads that go straight from the browser to the storage, skipping the app: a presigned PUT to
 * an S3 bucket, or Vercel Blob's client upload. The page asks how to send each file (`uploadPlan`),
 * sends it, then asks the app to take it in (`finishDirectUpload`), which reads it from the storage,
 * makes its thumbnails and records it.
 *
 * With storage on this machine's disk, files go up in pieces to the app instead
 * (upload-receiver.ts).
 */
import crypto from 'node:crypto';
import { error } from '@sveltejs/kit';
import { hasTools } from './video.js';
import { withLocalFile } from './images.js';
import { addPhoto, detectMedia, replacePhoto, type PhotoRow, type VideoHint } from './photos.js';
import { blobToken } from './storage/blob.js';
import { keys, storage, storageConfig } from './storage/index.js';
import { chunkSize } from './upload-receiver.js';

export type UploadPlan =
	| { mode: 'chunks'; chunkSize: number }
	| {
			mode: 'direct';
			key: string;
			url: string;
			method: 'PUT';
			headers: Record<string, string>;
			/** Videos need a frame from the browser: there's no ffmpeg here (serverless). */
			poster: boolean;
	  }
	| { mode: 'blob'; key: string; poster: boolean };

/** How the browser should send a file. */
export async function uploadPlan(name: string, type: string, size: number): Promise<UploadPlan> {
	const store = storage();
	if (store.local) return { mode: 'chunks', chunkSize: chunkSize() };
	const key = keys.upload(crypto.randomBytes(12).toString('hex'), name);
	const poster = !(await hasTools());
	if (store.kind === 'blob') {
		// Blob's client upload needs a read-write token; a store connected only through Vercel's
		// OIDC credentials takes pieces through the app instead.
		const config = storageConfig();
		const token = config?.kind === 'blob' ? blobToken(config) : undefined;
		return token ? { mode: 'blob', key, poster } : { mode: 'chunks', chunkSize: chunkSize() };
	}
	const upload = await store.directUpload(key, type || 'application/octet-stream', size);
	if (!upload) return { mode: 'chunks', chunkSize: chunkSize() };
	return { mode: 'direct', key, ...upload, poster };
}

/** Whether a key is one `uploadPlan` handed out. */
export function isUploadKey(key: unknown): key is string {
	return typeof key === 'string' && /^uploads\/[a-f0-9]{24}\/[\w.-]{1,80}$/.test(key);
}

/** A video's details sent by the browser: a frame as a data URL, its size and length. */
export function videoHint(value: unknown): VideoHint | undefined {
	if (!value || typeof value !== 'object') return undefined;
	const raw = value as Record<string, unknown>;
	const number = (n: unknown) =>
		typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : undefined;
	let poster: Buffer | undefined;
	if (typeof raw.poster === 'string') {
		const match = /^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(raw.poster);
		if (match) poster = Buffer.from(match[1], 'base64');
	}
	return {
		poster,
		width: number(raw.width),
		height: number(raw.height),
		duration: number(raw.duration) ?? null
	};
}

/**
 * Takes in a file uploaded straight to the storage, as a new photo, or in place of `replacing`.
 * The uploaded copy is moved into place, or removed if it isn't a photo or video.
 */
export async function finishDirectUpload(options: {
	key: string;
	name: string;
	albumId: number;
	sectionId?: number | null;
	video?: VideoHint;
	replacing?: PhotoRow;
}) {
	const store = storage();
	if (!(await store.stat(options.key))) error(404, 'The upload didn’t arrive. Please try again.');
	try {
		return await withLocalFile(options.key, async (file) => {
			const type = await detectMedia(file);
			if (!type) error(415, `${options.name} isn’t a supported photo or video`);
			const source = { stored: options.key, file };
			return options.replacing
				? await replacePhoto(options.replacing, source, options.name, type, {
						video: options.video
					})
				: addPhoto(options.albumId, source, options.name, type, {
						sectionId: options.sectionId,
						video: options.video
					}).then((photo) => photo);
		});
	} catch (problem) {
		await store.delete([options.key]).catch(() => {});
		throw problem;
	}
}
