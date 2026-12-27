/**
 * Short-lived shared state: rate-limit counters, one-time codes, visitors seen recently, invoice
 * previews, upload progress and maintenance jobs. A long-running server keeps it in memory, as it
 * always has; serverless hosting runs many instances at once, so there it goes in the database's
 * `ephemeral` table, where every instance sees it. Entries expire by themselves.
 */
import { get, run } from './db.js';
import { serverless } from './runtime.js';

interface Entry {
	value: string;
	expires: number;
}

const memory = new Map<string, Entry>();

let memorySweptAt = 0;

/**
 * Only once there are many entries, and not on every call: while they're all still live, a sweep
 * walks the whole map and frees nothing.
 */
function sweepMemory(now: number) {
	if (memory.size < 20_000 || now - memorySweptAt < 30_000) return;
	memorySweptAt = now;
	for (const [key, entry] of memory) if (entry.expires <= now) memory.delete(key);
}

let sweptAt = 0;

/** Expired rows are cleared now and then, by whichever request comes along. */
async function sweepDatabase(now: number) {
	if (now - sweptAt < 60_000) return;
	sweptAt = now;
	await run('DELETE FROM ephemeral WHERE expires_at <= ?', now);
}

/** Saves a value for `ttl` milliseconds. */
export async function put(key: string, value: string, ttl: number) {
	const expires = Date.now() + ttl;
	if (!serverless) {
		sweepMemory(Date.now());
		memory.set(key, { value, expires });
		return;
	}
	await run(
		`INSERT INTO ephemeral (key, value, expires_at) VALUES (?, ?, ?)
		 ON CONFLICT (key) DO UPDATE SET value = excluded.value, expires_at = excluded.expires_at`,
		key,
		value,
		expires
	);
}

export async function read(key: string): Promise<string | null> {
	const now = Date.now();
	if (!serverless) {
		const entry = memory.get(key);
		return entry && entry.expires > now ? entry.value : null;
	}
	const row = await get<{ value: string }>(
		'SELECT value FROM ephemeral WHERE key = ? AND expires_at > ?',
		key,
		now
	);
	return row?.value ?? null;
}

export async function remove(key: string) {
	if (!serverless) memory.delete(key);
	else await run('DELETE FROM ephemeral WHERE key = ?', key);
}

/**
 * Claims `key` for `ttl` milliseconds. True if it was free (never claimed, or expired): a code
 * used for the first time, a visitor not seen lately.
 */
export async function claim(key: string, ttl: number): Promise<boolean> {
	const now = Date.now();
	if (!serverless) {
		sweepMemory(now);
		const entry = memory.get(key);
		if (entry && entry.expires > now) return false;
		memory.set(key, { value: '1', expires: now + ttl });
		return true;
	}
	await sweepDatabase(now);
	const row = await get<{ key: string }>(
		`INSERT INTO ephemeral (key, value, expires_at) VALUES (?, '1', ?)
		 ON CONFLICT (key) DO UPDATE SET value = '1', expires_at = excluded.expires_at
		   WHERE ephemeral.expires_at <= ?
		 RETURNING key`,
		key,
		now + ttl,
		now
	);
	return row !== undefined;
}

/**
 * Adds one to a counter that starts again `ttl` milliseconds after its first count. Returns the
 * count, this one included.
 */
export async function increment(key: string, ttl: number): Promise<number> {
	const now = Date.now();
	if (!serverless) {
		sweepMemory(now);
		const entry = memory.get(key);
		if (!entry || entry.expires <= now) {
			memory.set(key, { value: '1', expires: now + ttl });
			return 1;
		}
		entry.value = String(Number(entry.value) + 1);
		return Number(entry.value);
	}
	await sweepDatabase(now);
	const row = await get<{ value: string }>(
		`INSERT INTO ephemeral (key, value, expires_at) VALUES (?, '1', ?)
		 ON CONFLICT (key) DO UPDATE SET
		   value = CASE WHEN ephemeral.expires_at <= ? THEN '1'
		                ELSE (ephemeral.value::bigint + 1)::text END,
		   expires_at = CASE WHEN ephemeral.expires_at <= ? THEN excluded.expires_at
		                     ELSE ephemeral.expires_at END
		 RETURNING value`,
		key,
		now + ttl,
		now,
		now
	);
	return Number(row?.value ?? 1);
}
