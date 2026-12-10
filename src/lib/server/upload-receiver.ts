/**
 * Receives a file in pieces, so each request stays small (proxies such as Traefik limit how long
 * one may take, and serverless hosts how big one may be) and an interrupted upload carries on where
 * it stopped. Used by the admin uploader (with storage on this server's disk), the Lightroom plugin
 * and backup uploads.
 *
 * Each piece is the raw request body, with `x-upload-id` (32 hex characters, chosen by the
 * client), `x-upload-offset`, `x-upload-size` (the whole file) and `x-filename` (URI encoded). A
 * piece that doesn't start where the last one ended gets 409 with the bytes received so far. Once
 * the whole file is in, the caller gets it as a file on this machine.
 *
 * A server appends the pieces to a file in DATA_DIR/tmp. Serverless instances don't share a disk,
 * so there each piece is saved to the storage (`uploads/<id>/…`) with the progress in shared state,
 * and the pieces are joined in the instance's /tmp once the last one arrives.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { error } from '@sveltejs/kit';
import { paths } from './config.js';
import { put, read, remove } from './ephemeral.js';
import { tempFile } from './images.js';
import { detectMedia, type MediaType } from './photos.js';
import { serverless } from './runtime.js';
import { storage } from './storage/index.js';

const UPLOAD_ID = /^[a-f0-9]{32}$/;
const STALE_AFTER = 24 * 60 * 60 * 1000;

/** How big a piece may be: 8 MB, or 4 MB on serverless hosting (Vercel takes at most 4.5 MB). */
export function chunkSize() {
	return serverless ? 4 * 1024 * 1024 : 8 * 1024 * 1024;
}

/** Uploads that were never finished, a day on. */
async function removeStaleUploads() {
	const cutoff = Date.now() - STALE_AFTER;
	for (const name of await fsp.readdir(paths.tmp).catch(() => [] as string[])) {
		if (!name.startsWith('upload-') || !name.endsWith('.part')) continue;
		const file = path.join(paths.tmp, name);
		const stat = await fsp.stat(file).catch(() => null);
		if (stat && stat.mtimeMs < cutoff) await fsp.rm(file, { force: true });
	}
}

interface Piece {
	id: string;
	offset: number;
	size: number;
	name: string;
	body: ReadableStream<Uint8Array>;
}

function readPiece(request: Request): Piece {
	if (!request.body) error(400, 'Missing file');
	const id = request.headers.get('x-upload-id') ?? '';
	const offset = Number(request.headers.get('x-upload-offset'));
	const size = Number(request.headers.get('x-upload-size'));
	if (
		!UPLOAD_ID.test(id) ||
		!Number.isSafeInteger(offset) ||
		!Number.isSafeInteger(size) ||
		offset < 0 ||
		offset > size
	) {
		error(400, 'Invalid upload');
	}
	let name = 'file';
	try {
		name = decodeURIComponent(request.headers.get('x-filename') ?? '') || name;
	} catch {
		// keep the default name
	}
	name = name.replace(/[/\\]/g, '_').slice(0, 255);
	return { id, offset, size, name, body: request.body };
}

const tooLarge = (name: string) =>
	error(400, `${name} was larger than expected. Please upload it again.`);

/** Appends the piece to a file on this machine's disk. */
async function receiveOnDisk(piece: Piece): Promise<{ file: string } | Response> {
	await fsp.mkdir(paths.tmp, { recursive: true });
	const part = path.join(paths.tmp, `upload-${piece.id}.part`);
	const received = async () => (await fsp.stat(part).catch(() => null))?.size ?? 0;
	if ((await received()) !== piece.offset) {
		return Response.json({ received: await received() }, { status: 409 });
	}
	if (piece.offset === 0) await removeStaleUploads();
	try {
		await pipeline(
			Readable.fromWeb(piece.body as unknown as NodeReadableStream<Uint8Array>),
			fs.createWriteStream(part, { flags: piece.offset ? 'a' : 'w' })
		);
	} catch {
		// The connection dropped part-way; the client asks where to carry on from.
		return Response.json({ received: await received() }, { status: 409 });
	}
	const total = await received();
	if (total < piece.size) return Response.json({ received: total });
	if (total > piece.size) {
		await fsp.rm(part, { force: true });
		tooLarge(piece.name);
	}
	return { file: part };
}

interface Relay {
	received: number;
	parts: number[];
}

const RELAY_TTL = STALE_AFTER;
const partKey = (id: string, offset: number) =>
	`uploads/${id}/part-${String(offset).padStart(12, '0')}`;

/** Saves the piece to the storage; joins them on this machine once they're all in (serverless). */
async function receiveRelayed(piece: Piece): Promise<{ file: string } | Response> {
	const stateKey = `upload:${piece.id}`;
	const state: Relay = JSON.parse((await read(stateKey)) ?? '{"received":0,"parts":[]}');
	if (state.received !== piece.offset) {
		return Response.json({ received: state.received }, { status: 409 });
	}
	const data = Buffer.from(await new Response(piece.body).arrayBuffer());
	if (!data.length && piece.size)
		return Response.json({ received: state.received }, { status: 409 });
	if (state.received + data.length > piece.size) tooLarge(piece.name);

	const store = storage();
	if (data.length) {
		await store.put(partKey(piece.id, piece.offset), data, {
			contentType: 'application/octet-stream'
		});
		state.parts.push(piece.offset);
		state.received += data.length;
	}
	if (state.received < piece.size) {
		await put(stateKey, JSON.stringify(state), RELAY_TTL);
		return Response.json({ received: state.received });
	}

	const file = tempFile('part');
	const keys = state.parts.map((offset) => partKey(piece.id, offset));
	try {
		const out = fs.createWriteStream(file);
		for (const key of keys) {
			const part = await store.read(key);
			if (!part) throw new Error('A piece of the upload went missing. Please upload it again.');
			if (!out.write(part)) await new Promise((resolve) => out.once('drain', resolve));
		}
		await new Promise<void>((resolve, reject) =>
			out.end((err?: Error | null) => (err ? reject(err) : resolve()))
		);
	} finally {
		await remove(stateKey);
		await store.delete(keys).catch(() => {});
	}
	return { file };
}

/**
 * Takes one piece. Resolves with a response for the client (keep going, or carry on from here),
 * or, once the whole file is in, with the file on this machine and its name. The caller owns the
 * file then.
 */
export async function receivePieces(
	request: Request
): Promise<Response | { file: string; name: string }> {
	const piece = readPiece(request);
	const result = serverless ? await receiveRelayed(piece) : await receiveOnDisk(piece);
	return result instanceof Response ? result : { file: result.file, name: piece.name };
}

/** Takes a photo or video in pieces; once it's all in, `complete` takes it in. */
export async function receiveUpload(
	request: Request,
	complete: (file: string, name: string, type: MediaType) => Promise<Response>
): Promise<Response> {
	const result = await receivePieces(request);
	if (result instanceof Response) return result;
	const { file, name } = result;
	try {
		const type = await detectMedia(file);
		if (!type) error(415, `${name} isn’t a supported photo or video`);
		return await complete(file, name, type);
	} catch (err) {
		if (err && typeof err === 'object' && 'status' in err) throw err;
		console.error(`[gallery] Upload of ${name} failed:`, err);
		error(422, `Could not process ${name}`);
	} finally {
		// Taken over by then if it worked; otherwise it's no longer wanted.
		await fsp.rm(file, { force: true });
	}
}
