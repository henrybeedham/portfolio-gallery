/** An album's maintenance jobs (album → Maintenance), run through jobs.ts. */
import path from 'node:path';
import { defineJob } from './jobs.js';
import {
	addPhoto,
	bumpVersion,
	detectMedia,
	getPhoto,
	refreshMetadata,
	regenerateVariants
} from './photos.js';

/** Makes thumbnails (and video posters and previews) again. Items are photo ids. */
export const regenerateJob = defineJob<number>('regenerate', {
	label: 'Regenerating thumbnails',
	worker: async (id) => {
		const row = await getPhoto(id);
		if (row) await bumpVersion(row.id, await regenerateVariants(row));
	}
});

/** Reads dates, captions and keywords from the files again. Items are photo ids. */
export const metadataJob = defineJob<number>('metadata', {
	label: 'Re-extracting metadata',
	concurrency: 4,
	worker: async (id) => {
		const row = await getPhoto(id);
		if (row) await refreshMetadata(row);
	}
});

/** Imports files from a folder on the server. Items are file names in `dir`. */
export const importJob = defineJob<string, { albumId: number; dir: string }>('import', {
	label: 'Importing from server folder',
	worker: async (name, { albumId, dir }) => {
		const file = path.join(dir, name);
		const type = await detectMedia(file);
		if (!type) throw new Error(`${name} isn’t a supported photo or video`);
		// If it fails, the file stays in the import folder.
		await addPhoto(albumId, file, name, type);
	}
});
