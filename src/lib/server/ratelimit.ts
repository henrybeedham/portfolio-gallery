import { increment } from './ephemeral.js';

/**
 * Returns false once `key` has been seen more than `limit` times within `windowMs`. Counted in
 * memory, or in the database on serverless hosting (ephemeral.ts).
 */
export async function rateLimit(key: string, limit: number, windowMs: number): Promise<boolean> {
	return (await increment(`rate:${key}`, windowMs)) <= limit;
}

export function clientIp(event: { getClientAddress: () => string }) {
	try {
		return event.getClientAddress();
	} catch {
		return 'unknown';
	}
}
