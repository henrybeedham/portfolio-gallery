import { getStats } from '#lib/server/albums.js';
import { requireAdmin } from '#lib/server/guard.js';
import { runningJob } from '#lib/server/jobs.js';
import { serverless } from '#lib/server/runtime.js';
import { describeStorage, publicStorageConfig, storageConfig } from '#lib/server/storage/index.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, depends }) => {
	requireAdmin(locals);
	depends('admin:storage');
	const config = storageConfig();
	return {
		current: publicStorageConfig(config),
		description: describeStorage(config),
		bytes: (await getStats()).bytes,
		serverless,
		blobInEnvironment: Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID),
		job: await runningJob(0)
	};
};
