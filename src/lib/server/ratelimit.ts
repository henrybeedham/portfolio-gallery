import net from 'node:net';
import { increment } from './ephemeral.js';

/**
 * Returns false once `key` has been seen more than `limit` times within `windowMs`. Counted in
 * memory, or in the database on serverless hosting (ephemeral.ts).
 */
export async function rateLimit(key: string, limit: number, windowMs: number): Promise<boolean> {
	return (await increment(`rate:${key}`, windowMs)) <= limit;
}

/**
 * The address to count a visitor by. One IPv6 customer has at least a /64 to themselves, so those
 * are counted as one address (`2001:db8:1:2::/64`). IPv4 written as IPv6 (`::ffff:192.0.2.1`)
 * is the IPv4 address, and anything that isn't an address is left alone.
 */
export function addressKey(address: string): string {
	const [bare] = address.split('%'); // Without a zone id (fe80::1%eth0).
	if (!net.isIPv6(bare)) return address;
	// The URL parser writes it in one way: lower case, hex throughout, the longest run of zeros as ::
	const [head, tail] = new URL(`http://[${bare}]`).hostname.slice(1, -1).split('::');
	const before = head ? head.split(':') : [];
	const after = tail ? tail.split(':') : [];
	const groups = [...before, ...Array(8 - before.length - after.length).fill('0'), ...after];
	if (groups.slice(0, 5).every((group) => group === '0') && groups[5] === 'ffff') {
		return groups
			.slice(6)
			.map((group) => parseInt(group, 16))
			.flatMap((group) => [group >> 8, group & 255])
			.join('.');
	}
	return `${groups.slice(0, 4).join(':')}::/64`;
}

/** The visitor's address as `addressKey` gives it, for rate limits and counting visitors. */
export function clientIp(event: { getClientAddress: () => string }) {
	try {
		return addressKey(event.getClientAddress());
	} catch {
		return 'unknown';
	}
}
