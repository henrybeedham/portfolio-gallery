import { describe, expect, test } from 'vitest';
import { seededShuffle, sortAdminPhotos } from '#lib/sort.js';
import type { AdminPhoto } from '#lib/types.js';

describe('seededShuffle', () => {
	const items = Array.from({ length: 50 }, (_, i) => i);

	test('the same seed gives the same order, so random pages stay stable', () => {
		expect(seededShuffle(items, 42)).toEqual(seededShuffle(items, 42));
	});

	test('different seeds give different orders', () => {
		expect(seededShuffle(items, 1)).not.toEqual(seededShuffle(items, 2));
	});

	test('is a permutation and leaves the input alone', () => {
		const copy = items.slice();
		const shuffled = seededShuffle(items, 7);
		expect(items).toEqual(copy);
		expect([...shuffled].sort((a, b) => a - b)).toEqual(items);
	});
});

describe('sortAdminPhotos', () => {
	const photo = (id: number, fields: Partial<AdminPhoto>): AdminPhoto => ({
		id,
		key: `k${id}`,
		v: 1,
		w: 10,
		h: 10,
		name: `IMG_${id}.jpg`,
		alt: '',
		tags: [],
		size: 1,
		downloads: 0,
		opens: 0,
		takenAt: null,
		createdAt: '2026-01-01T00:00:00Z',
		...fields
	});
	const photos = [
		photo(1, { takenAt: '2026-01-03', downloads: 5, opens: 1, name: 'IMG_10.jpg' }),
		photo(2, { takenAt: '2026-01-01', downloads: 9, opens: 1, name: 'IMG_2.jpg' }),
		photo(3, { takenAt: null, createdAt: '2026-01-02', downloads: 5, opens: 7, name: 'img_1.jpg' })
	];
	const ids = (list: AdminPhoto[]) => list.map((p) => p.id);

	test('oldest and newest use the capture date, falling back to upload', () => {
		expect(ids(sortAdminPhotos(photos, 'oldest'))).toEqual([2, 3, 1]);
		expect(ids(sortAdminPhotos(photos, 'newest'))).toEqual([1, 3, 2]);
	});

	test('downloads and opens, most first', () => {
		expect(ids(sortAdminPhotos(photos, 'downloads'))).toEqual([2, 1, 3]);
		expect(ids(sortAdminPhotos(photos, 'opens'))).toEqual([3, 2, 1]);
	});

	test('names sort naturally, ignoring case', () => {
		expect(ids(sortAdminPhotos(photos, 'name'))).toEqual([3, 2, 1]);
	});

	test('random follows the seed', () => {
		expect(sortAdminPhotos(photos, 'random', 5)).toEqual(sortAdminPhotos(photos, 'random', 5));
	});
});
