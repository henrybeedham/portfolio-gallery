/**
 * Where photos, videos, thumbnails, the hero image and backups are kept: this machine's disk
 * (DATA_DIR), an S3-compatible bucket, or Vercel Blob. Chosen in the setup wizard or under
 * Settings → Storage, and kept in the `storage` settings row (a restore never replaces it, since it
 * belongs to the installation). With no row, a server uses its disk, and a serverless deployment
 * uses Vercel Blob when its token is in the environment.
 *
 * Every file has a key, the same as its path under DATA_DIR always was
 * (`photos/originals/ab/abcd….jpg`), so local storage is exactly the folder the app has always
 * used, and moving to a bucket keeps the same names.
 */
import path from 'node:path';
import { dataDir } from '../config.js';
import { serverless } from '../runtime.js';
import { saveSetting, setting } from '../snapshot.js';
import { BLOB_ORIGINS, blobStorage, blobToken } from './blob.js';
import { localStorage } from './local.js';
import { s3Origins, s3Storage } from './s3.js';
import type { Storage, StorageConfig } from './types.js';
import type { ImageRef } from '#lib/types.js';

export type { Storage, StorageConfig, StorageKind } from './types.js';

/* --------------------------------------------------------------------- keys */

function shard(key: string) {
	return key.slice(0, 2).toLowerCase();
}

export type Variant = 'tiny' | 'small' | 'thumb' | 'medium';

const VARIANT_DIRS: Record<Variant, string> = {
	tiny: 'photos/tiny',
	small: 'photos/small',
	thumb: 'photos/thumbs',
	medium: 'photos/medium'
};

export const keys = {
	original: (key: string, ext: string) => `photos/originals/${shard(key)}/${key}.${ext}`,
	variant: (key: string, variant: Variant) => `${VARIANT_DIRS[variant]}/${shard(key)}/${key}.webp`,
	/** A video's smaller copy for playing in the browser (video-preview.ts). */
	preview: (key: string) => `photos/previews/${shard(key)}/${key}.mp4`,
	hero: (size: 'large' | 'small') => `site/hero-${size}.webp`,
	backup: (name: string) => `backups/${name}`,
	/** A file uploaded straight to the storage, before it's taken in as a photo. */
	upload: (id: string, name: string) => `uploads/${id}/${name.replace(/[^\w.-]/g, '_').slice(-80)}`
};

const IMAGE_VARIANTS: Variant[] = ['tiny', 'small', 'thumb', 'medium'];

/**
 * Adds signed URLs for each photo's thumbnails and medium size when the storage is a bucket or
 * Blob store, so pages load them from there rather than asking /media/… for a redirect to the same
 * place: one request per image instead of two, and none to the app (on serverless hosting, each of
 * those was a function call). Only for photos the page may show; the URLs last six hours or more.
 * Ones for which `open` is true are left at /media/…, where the CDN keeps them (`openImages`).
 */
export async function withImageUrls<T extends ImageRef>(
	refs: T[],
	open: (ref: T, index: number) => boolean = () => false
): Promise<T[]> {
	if (!refs.length) return refs;
	const store = storage();
	if (store.local) return refs;
	// Matches what the media route serves them with; signed in, so the URL stays the same.
	const options = { type: 'image/webp', cacheControl: 'private, max-age=31536000, immutable' };
	return Promise.all(
		refs.map(async (ref, index) => {
			if (open(ref, index)) return ref;
			const urls = await Promise.all(
				IMAGE_VARIANTS.map((variant) => store.url(keys.variant(ref.key, variant), options))
			);
			const src = Object.fromEntries(
				IMAGE_VARIANTS.map((variant, i) => [variant, urls[i]]).filter(([, url]) => url)
			);
			return { ...ref, src };
		})
	);
}

/** Every file a photo has: its original, thumbnails and any video preview. */
export function photoKeys(key: string, ext: string) {
	return [
		keys.original(key, ext),
		keys.variant(key, 'tiny'),
		keys.variant(key, 'small'),
		keys.variant(key, 'thumb'),
		keys.variant(key, 'medium'),
		keys.preview(key)
	];
}

/* ------------------------------------------------------------------- config */

/** What's used when nothing has been chosen. Null on serverless hosting without Blob. */
export function defaultStorageConfig(): StorageConfig | null {
	if (!serverless) return { kind: 'local' };
	if (process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID) {
		return { kind: 'blob', token: '' };
	}
	return null;
}

export function storageConfig(): StorageConfig | null {
	const raw = setting('storage');
	if (raw) {
		try {
			const parsed = JSON.parse(raw) as StorageConfig;
			if (parsed?.kind === 'local' || parsed?.kind === 's3' || parsed?.kind === 'blob') {
				return parsed;
			}
		} catch {
			// fall through to the default
		}
	}
	return defaultStorageConfig();
}

export async function saveStorageConfig(config: StorageConfig) {
	await saveSetting('storage', JSON.stringify(config));
}

const drivers = new Map<string, Storage>();

/** A driver for a configuration, kept so its connections and signing tokens are reused. */
export function storageFor(config: StorageConfig): Storage {
	const id = JSON.stringify(config);
	let driver = drivers.get(id);
	if (!driver) {
		driver =
			config.kind === 'local'
				? localStorage(dataDir)
				: config.kind === 's3'
					? s3Storage(config)
					: blobStorage(config);
		if (drivers.size > 8) drivers.clear();
		drivers.set(id, driver);
	}
	return driver;
}

export class StorageMissingError extends Error {
	constructor() {
		super(
			'No storage is set up for photos. On serverless hosting, connect a Vercel Blob store or add an S3 bucket under Settings → Storage.'
		);
	}
}

/** The storage in use. */
export function storage(): Storage {
	const config = storageConfig();
	if (!config) throw new StorageMissingError();
	return storageFor(config);
}

/** A file's path on this machine, when the storage is local; otherwise null. */
export function localPath(key: string): string | null {
	return storage().local ? path.join(dataDir, key) : null;
}

/** Origins the pages need to reach for media and uploads (added to the CSP). */
export function storageOrigins(config = storageConfig()): { serve: string[]; upload: string[] } {
	if (!config || config.kind === 'local') return { serve: [], upload: [] };
	if (config.kind === 's3') {
		const origins = s3Origins(config);
		return { serve: origins, upload: origins };
	}
	return BLOB_ORIGINS;
}

/**
 * What the CSP lets a page reach in the storage: videos play from it (media-src) and, for the
 * admin, the uploader sends files to it (connect-src). `key` names that set; the root layout hands
 * it to the page, which reloads when it changes (signing in, switching storage), because a page
 * keeps the policy it was first loaded with however it navigates afterwards.
 */
export function storageCsp(admin: boolean) {
	const origins = storageOrigins();
	const media = origins.serve;
	const connect = admin ? origins.upload : [];
	return { media, connect, key: `${media.join(' ')}|${connect.join(' ')}` };
}

/** The settings as the Storage page shows them: secrets left out. */
export function publicStorageConfig(config = storageConfig()) {
	if (!config) return null;
	if (config.kind === 's3') {
		const { secretAccessKey: _secret, ...rest } = config;
		return { ...rest, hasSecret: Boolean(config.secretAccessKey) };
	}
	if (config.kind === 'blob') {
		return {
			kind: 'blob' as const,
			hasToken: Boolean(blobToken(config)),
			fromEnvironment: !config.token && Boolean(process.env.BLOB_READ_WRITE_TOKEN)
		};
	}
	return config;
}

export function describeStorage(config = storageConfig()): string {
	if (!config) return 'Not set up';
	if (config.kind === 'local') return 'This server’s disk';
	if (config.kind === 'blob') return 'Vercel Blob';
	return `${PRESET_NAMES[config.preset] ?? 'S3'} bucket “${config.bucket}”`;
}

export const PRESET_NAMES: Record<string, string> = {
	aws: 'Amazon S3',
	r2: 'Cloudflare R2',
	b2: 'Backblaze B2',
	wasabi: 'Wasabi',
	other: 'S3-compatible'
};
