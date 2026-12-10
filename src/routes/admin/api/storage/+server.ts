import { error } from '@sveltejs/kit';
import { requireAdmin } from '#lib/server/guard.js';
import { runningJob } from '#lib/server/jobs.js';
import { parseStorageForm } from '#lib/server/storage/form.js';
import { saveStorageConfig, storage, storageFor } from '#lib/server/storage/index.js';
import { filesToMove, startMove } from '#lib/server/storage/move.js';
import type { Storage, StorageConfig } from '#lib/server/storage/types.js';
import type { RequestHandler } from './$types';

/** Checks new storage settings: a test file, and (for a bucket) uploads from this site. */
async function check(config: StorageConfig, origin: string) {
	const store = storageFor(config) as Storage & {
		configureCors?: (origin: string) => Promise<string | null>;
	};
	const problem = await store.test();
	if (problem) return { problem, warning: null };
	const warning = store.configureCors ? await store.configureCors(origin) : null;
	return { problem: null, warning };
}

/**
 * Settings → Storage. `test` tries new settings; `switch` moves to them, copying every file across
 * first (a job the page follows) when there's anything to copy and `copy` is set.
 */
export const POST: RequestHandler = async ({ request, locals, url }) => {
	requireAdmin(locals);
	const body = await request.json().catch(() => null);
	const parsed = parseStorageForm(body?.config);
	if (!parsed.ok) error(400, parsed.error);
	switch (body?.action) {
		case 'test':
			return Response.json(await check(parsed.config, url.origin));
		case 'switch': {
			if (await runningJob(0))
				error(409, 'Files are already being copied. Wait for that to finish.');
			const { problem, warning } = await check(parsed.config, url.origin);
			if (problem) error(400, problem);
			const files = body.copy ? await filesToMove(storage()) : [];
			if (files.length) return Response.json({ job: await startMove(parsed.config), warning });
			await saveStorageConfig(parsed.config);
			return Response.json({ switched: true, warning });
		}
		default:
			error(400, 'Unknown action');
	}
};
