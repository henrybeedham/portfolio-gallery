/** The in-memory store for short-lived state (ephemeral.ts). */
import { afterEach, expect, test, vi } from 'vitest';
import { increment, put, read } from '#lib/server/ephemeral.js';

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

test('a full store is swept now and then, not on every call', async () => {
	vi.useFakeTimers();
	for (let i = 0; i < 10_000; i++) await put(`short:${i}`, '1', 1000);
	for (let i = 0; i < 10_000; i++) await put(`long:${i}`, '1', 60 * 60 * 1000);

	/** The store's size at each walk through it (going through a Map calls its iterator). */
	const sweeps: number[] = [];
	const iterate = Map.prototype[Symbol.iterator];
	vi.spyOn(Map.prototype, Symbol.iterator).mockImplementation(function (this: Map<any, any>) {
		if (this.size >= 10_000) sweeps.push(this.size);
		return iterate.call(this);
	});

	// Everything is still live, so there's nothing to free: one look is enough.
	for (let i = 0; i < 50; i++) await increment('counter', 60 * 60 * 1000);
	expect(sweeps).toHaveLength(1);

	vi.advanceTimersByTime(31_000);
	await increment('counter', 60 * 60 * 1000);
	expect(sweeps).toHaveLength(2);
	expect(await increment('counter', 60 * 60 * 1000)).toBe(52);
	expect(await read('short:1')).toBeNull();
	expect(await read('long:1')).toBe('1');
	// The expired half has gone, so the store is below the size that needs sweeping.
	vi.advanceTimersByTime(31_000);
	await increment('counter', 60 * 60 * 1000);
	expect(sweeps).toHaveLength(2);
});
