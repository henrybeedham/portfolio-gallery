import { beforeEach, describe, expect, test } from 'vitest';
import { run, transaction } from '#lib/server/db.js';
import {
	changesPages,
	keepPage,
	keptPage,
	pageGeneration,
	pagesChanged
} from '#lib/server/page-cache.js';

const later = () => Date.now() + 60_000;
const keep = (key: string, response = new Response(key), until = later()) =>
	keepPage(key, response, until, pageGeneration());

beforeEach(() => pagesChanged());

describe('keeping pages', () => {
	test('sends the same body and headers again', async () => {
		const first = await keep('/a', new Response('hello', { headers: { 'x-test': '1' } }));
		expect(await first.text()).toBe('hello');
		for (let i = 0; i < 2; i++) {
			const kept = keptPage('/a')!;
			expect(kept.headers.get('x-test')).toBe('1');
			expect(await kept.text()).toBe('hello');
		}
		expect(keptPage('/b')).toBeNull();
	});

	test('not errors, pages that set cookies, or past their time', async () => {
		await keep('/error', new Response('', { status: 404 }));
		await keep('/cookie', new Response('', { headers: { 'set-cookie': 'a=1' } }));
		await keep('/old', new Response(''), Date.now() - 1);
		for (const key of ['/error', '/cookie', '/old']) expect(keptPage(key)).toBeNull();
	});

	test('not one that was being rendered when something changed', async () => {
		const since = pageGeneration();
		pagesChanged();
		const response = await keepPage('/a', new Response('stale'), later(), since);
		expect(await response.text()).toBe('stale');
		expect(keptPage('/a')).toBeNull();
	});

	test('drops the least recently used when it’s full', async () => {
		const page = () => new Response(new Uint8Array(2 * 1024 * 1024));
		for (let i = 0; i < 16; i++) await keep(`/${i}`, page());
		expect(keptPage('/0')).not.toBeNull();
		await keep('/16', page());
		expect(keptPage('/1')).toBeNull();
		expect(keptPage('/0')).not.toBeNull();
		expect(keptPage('/16')).not.toBeNull();
	});
});

describe('what clears them', () => {
	test('writes to anything public pages show, and anything unknown', () => {
		for (const sql of [
			'UPDATE albums SET title = $1',
			'\n\tUPDATE photos SET placeholder = $1',
			'INSERT INTO settings (key, value) VALUES ($1, $2)',
			'DELETE FROM photo_tags WHERE tag_id = $1',
			'TRUNCATE albums',
			'WITH x AS (SELECT 1) UPDATE albums SET title = $1'
		])
			expect(changesPages(sql), sql).toBe(true);
	});

	test('not reads, counters or private tables', () => {
		for (const sql of [
			'SELECT * FROM albums',
			'UPDATE albums SET views = views + 1,\n first_viewed_at = $1',
			'UPDATE photos SET opens = opens + 1 WHERE id = $1',
			'INSERT INTO album_daily_stats (album_id) VALUES ($1)',
			'UPDATE bookings SET title = $1'
		])
			expect(changesPages(sql), sql).toBe(false);
	});

	test('a query clears them when it runs, and again when its transaction commits', async () => {
		await keep('/a');
		await run('UPDATE albums SET views = views + 1');
		expect(keptPage('/a')).not.toBeNull();
		await run("UPDATE albums SET title = 'New'");
		expect(keptPage('/a')).toBeNull();

		await transaction(async () => {
			await run("UPDATE albums SET title = 'Newer'");
			// Another visitor's request, which can't see the change yet.
			await keep('/a');
		});
		expect(keptPage('/a')).toBeNull();
	});
});
