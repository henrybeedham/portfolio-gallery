import { all, get, run } from './db.js';
import { placeholderFrom, processing } from './images.js';
import { background } from './runtime.js';
import { keys, storage } from './storage/index.js';

const queue = new Set<number>();
let running = false;

/** A tiny WebP of a photo's thumbnail, as a data URL. New uploads get theirs as they're made. */
async function makePlaceholder(key: string): Promise<string> {
	const thumbnail = await storage().read(keys.variant(key, 'thumb'));
	if (!thumbnail) throw new Error('The thumbnail is missing');
	return processing.run(() => placeholderFrom(thumbnail));
}

async function drain() {
	if (running) return;
	running = true;
	try {
		while (queue.size) {
			const id = queue.values().next().value!;
			queue.delete(id);
			const row = await get<{ key: string; version: number }>(
				'SELECT key, version FROM photos WHERE id = ? AND placeholder IS NULL',
				id
			);
			if (!row) continue;
			try {
				const placeholder = await makePlaceholder(row.key);
				// Skipped if the thumbnails changed meanwhile; that change queues the photo again.
				await run(
					'UPDATE photos SET placeholder = ? WHERE id = ? AND version = ?',
					placeholder,
					id,
					row.version
				);
			} catch (error) {
				// A missing thumbnail is made again when it's next requested, which queues this again.
				console.warn(`[gallery] Couldn't make a placeholder for photo ${id}:`, error);
			}
		}
	} finally {
		running = false;
	}
}

/** Makes a photo's placeholder in the background, once its thumbnail exists. */
export async function queuePlaceholder(photoId: number) {
	queue.add(photoId);
	await background(drain());
}

/** Photos uploaded before placeholders existed, or whose thumbnails have changed since. */
export async function queueMissingPlaceholders() {
	for (const { id } of await all<{ id: number }>(
		'SELECT id FROM photos WHERE placeholder IS NULL'
	)) {
		queue.add(id);
	}
	void drain();
}
