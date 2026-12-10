/** Storage settings from the Storage page or the setup wizard, checked. */
import { serverless } from '../runtime.js';
import { storageConfig } from './index.js';
import type { StorageConfig } from './types.js';

type Parsed = { ok: true; config: StorageConfig } | { ok: false; error: string };

const PRESETS = new Set(['aws', 'r2', 'b2', 'wasabi', 'other']);

function text(value: unknown, max = 500) {
	return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

/**
 * Secrets left blank keep the ones already saved (the form never shows them), as long as the
 * storage is otherwise the same.
 */
export function parseStorageForm(input: unknown): Parsed {
	const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
	const current = storageConfig();

	if (raw.kind === 'local') {
		if (serverless) {
			return { ok: false, error: 'Serverless hosting has no disk of its own to keep photos on.' };
		}
		return { ok: true, config: { kind: 'local' } };
	}

	if (raw.kind === 'blob') {
		let token = text(raw.token, 300);
		if (!token && current?.kind === 'blob') token = current.token;
		if (token && !/^vercel_blob_rw_[A-Za-z0-9_]+$/.test(token)) {
			return {
				ok: false,
				error: 'That doesn’t look like a Blob read-write token (vercel_blob_rw_…).'
			};
		}
		if (!token && !process.env.BLOB_READ_WRITE_TOKEN && !process.env.VERCEL_OIDC_TOKEN) {
			return { ok: false, error: 'Add the Blob store’s read-write token.' };
		}
		return { ok: true, config: { kind: 'blob', token } };
	}

	if (raw.kind === 's3') {
		const preset = PRESETS.has(String(raw.preset)) ? String(raw.preset) : 'other';
		const endpoint = text(raw.endpoint).replace(/\/+$/, '');
		let url: URL;
		try {
			url = new URL(endpoint);
		} catch {
			return {
				ok: false,
				error: 'Enter the service’s endpoint, like https://s3.eu-west-2.amazonaws.com.'
			};
		}
		if (url.protocol !== 'https:' && url.protocol !== 'http:') {
			return { ok: false, error: 'The endpoint should start with https://.' };
		}
		const bucket = text(raw.bucket, 63);
		if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) {
			return {
				ok: false,
				error: 'Check the bucket name: lowercase letters, numbers, dots and hyphens.'
			};
		}
		const accessKeyId = text(raw.accessKeyId, 200);
		let secretAccessKey = text(raw.secretAccessKey, 200);
		if (
			!secretAccessKey &&
			current?.kind === 's3' &&
			current.accessKeyId === accessKeyId &&
			current.endpoint === endpoint
		) {
			secretAccessKey = current.secretAccessKey;
		}
		if (!accessKeyId || !secretAccessKey) {
			return { ok: false, error: 'Add the access key ID and secret access key.' };
		}
		return {
			ok: true,
			config: {
				kind: 's3',
				preset,
				endpoint,
				region: text(raw.region, 60) || (preset === 'r2' ? 'auto' : 'us-east-1'),
				bucket,
				accessKeyId,
				secretAccessKey,
				pathStyle: raw.pathStyle === true || raw.pathStyle === 'on'
			}
		};
	}

	return { ok: false, error: 'Choose where to keep photos.' };
}
