/** Password hashing (scrypt) for the admin account and album passwords. */
import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt) as (
	password: crypto.BinaryLike,
	salt: crypto.BinaryLike,
	keylen: number,
	options: crypto.ScryptOptions
) => Promise<Buffer>;

const PARAMS = { N: 16384, r: 8, p: 1 };

export function hashPassword(password: string): string {
	const salt = crypto.randomBytes(16);
	const hash = crypto.scryptSync(password, salt, 32, PARAMS);
	return `scrypt$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

/** Runs off the main thread so a burst of attempts can't stall the server. */
export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
	if (!stored) return false;
	const [scheme, salt, hash] = stored.split('$');
	if (scheme !== 'scrypt' || !salt || !hash) return false;
	const expected = Buffer.from(hash, 'base64url');
	const actual = await scrypt(password, Buffer.from(salt, 'base64url'), expected.length, PARAMS);
	return crypto.timingSafeEqual(actual, expected);
}
