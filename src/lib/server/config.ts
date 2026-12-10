import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, DATABASE_URL, POSTGRES_URL, IMPORT_DIR, SENTRY_DSN } from '$app/env/private';

export const dataDir = path.resolve(DATA_DIR);
/** Where errors are also sent, if anywhere (errors.ts). */
export const sentryDsn = SENTRY_DSN;
export const importDir = path.resolve(IMPORT_DIR ?? path.join(dataDir, 'import'));

/** The Postgres URL, or undefined for the embedded database in DATA_DIR. */
export function databaseUrl(): string | undefined {
	return DATABASE_URL ?? POSTGRES_URL;
}

export const paths = {
	root: dataDir,
	originals: path.join(dataDir, 'photos', 'originals'),
	thumbs: path.join(dataDir, 'photos', 'thumbs'),
	small: path.join(dataDir, 'photos', 'small'),
	tiny: path.join(dataDir, 'photos', 'tiny'),
	medium: path.join(dataDir, 'photos', 'medium'),
	previews: path.join(dataDir, 'photos', 'previews'),
	site: path.join(dataDir, 'site'),
	tmp: path.join(dataDir, 'tmp'),
	backups: path.join(dataDir, 'backups')
};

export function ensureDirs() {
	for (const dir of [dataDir, paths.originals, paths.thumbs, paths.medium, paths.site, paths.tmp]) {
		fs.mkdirSync(dir, { recursive: true });
	}
}
