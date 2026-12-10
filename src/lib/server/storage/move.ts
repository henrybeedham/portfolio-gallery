/**
 * Moving to another storage (Settings → Storage): every photo, video, thumbnail, the hero image
 * and the backups are copied across, checked, and then the new storage is switched to. Copies
 * that are already there at the same size are skipped, so a move that stopped part-way carries on.
 * The old copies are left where they were.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { tempFile } from '../images.js';
import { defineJob } from '../jobs.js';
import { saveStorageConfig, storage, storageFor } from './index.js';
import type { Storage, StorageConfig } from './types.js';

/** What's moved: everything except unfinished uploads and scratch files. */
const PREFIXES = ['photos/', 'site/', 'backups/'];

const TYPES: Record<string, string> = {
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.png': 'image/png',
	'.gif': 'image/gif',
	'.webp': 'image/webp',
	'.mp4': 'video/mp4',
	'.m4v': 'video/mp4',
	'.mov': 'video/quicktime',
	'.webm': 'video/webm',
	'.gz': 'application/gzip',
	'.db': 'application/vnd.sqlite3'
};

export function contentType(key: string) {
	return TYPES[path.extname(key).toLowerCase()] ?? 'application/octet-stream';
}

/** Every file to move, with its size. */
export async function filesToMove(from: Storage) {
	const files: { key: string; size: number }[] = [];
	for (const prefix of PREFIXES) {
		for await (const object of from.list(prefix)) {
			if (!object.key.endsWith('.part')) files.push({ key: object.key, size: object.size });
		}
	}
	return files;
}

/** Copies one file across, unless it's already there. */
export async function copyFile(from: Storage, to: Storage, file: { key: string; size: number }) {
	const existing = await to.stat(file.key);
	if (existing?.size === file.size) return;
	const source = await from.stream(file.key);
	if (!source) throw new Error(`${file.key} disappeared`);
	const tmp = tempFile(path.extname(file.key).slice(1) || 'bin');
	try {
		await pipeline(source, fs.createWriteStream(tmp));
		await to.put(file.key, { file: tmp, move: true }, { contentType: contentType(file.key) });
	} finally {
		await fsp.rm(tmp, { force: true });
	}
	const copied = await to.stat(file.key);
	if (copied?.size !== file.size) {
		throw new Error(`${file.key} didn’t copy whole (${copied?.size ?? 0} of ${file.size} bytes)`);
	}
}

const moveJob = defineJob<{ key: string; size: number }, StorageConfig>('storage', {
	label: 'Copying photos to the new storage',
	concurrency: 4,
	worker: (file, config) => copyFile(storage(), storageFor(config), file),
	onFinish: async (job, config) => {
		if (job.failed) {
			console.warn(
				`[gallery] ${job.failed} files didn’t copy to the new storage, so it wasn’t switched to.`
			);
			return;
		}
		await saveStorageConfig(config);
		console.log(`[gallery] Moved ${job.total} files to the new storage and switched to it.`);
	}
});

/**
 * Copies everything to `config`'s storage (a job the Storage page follows), switching to it once
 * every file is there.
 */
export async function startMove(config: StorageConfig) {
	return moveJob({ albumId: 0, items: await filesToMove(storage()), context: config });
}
