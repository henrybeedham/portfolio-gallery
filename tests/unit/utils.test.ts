import { describe, expect, test } from 'vitest';
import {
	addDays,
	copyrightText,
	expiryLabel,
	expiryNotice,
	formatBytes,
	formatDay,
	formatDuration,
	formatJobDate,
	formatShortDay,
	invoiceDueDate,
	invoiceLabel,
	isExpired,
	isIsoDay,
	jobEndFromHours,
	jobHours,
	lastShootDay,
	matchesSearch,
	mediaUrl,
	paragraphs,
	plural,
	siteInitials,
	slugify,
	thumbnailSize,
	thumbSrcset,
	todayIso,
	viewQuery
} from '#lib/utils.js';

describe('slugify', () => {
	test.each([
		['Summer Ball 2026', 'summer-ball-2026'],
		['Café Crème', 'cafe-creme'],
		['Rock & Roll', 'rock-and-roll'],
		['  --Hello,   World!--  ', 'hello-world'],
		['Ünïcödé', 'unicode'],
		['日本', '']
	])('%s → %s', (input, slug) => {
		expect(slugify(input)).toBe(slug);
	});

	test('is at most 80 characters', () => {
		expect(slugify('a'.repeat(200))).toHaveLength(80);
	});
});

describe('thumbnails', () => {
	test('keeps the short edge at the target and never enlarges', () => {
		expect(thumbnailSize(6000, 4000, 'thumb')).toEqual({ width: 1080, height: 720 });
		expect(thumbnailSize(4000, 6000, 'tiny')).toEqual({ width: 240, height: 360 });
		expect(thumbnailSize(300, 200, 'thumb')).toEqual({ width: 300, height: 200 });
	});

	test('caps the long edge of panoramas', () => {
		const size = thumbnailSize(12000, 2000, 'thumb');
		expect(size.width).toBe(1600);
		expect(size.height).toBeLessThan(720);
	});

	test('srcset lists each useful size once, widest last', () => {
		const image = { key: 'abc', v: 2, w: 6000, h: 4000 };
		const srcset = thumbSrcset(image, { medium: true })!;
		const widths = srcset.split(', ').map((entry) => Number(entry.split(' ')[1].slice(0, -1)));
		expect(widths).toEqual([...widths].sort((a, b) => a - b));
		expect(new Set(widths).size).toBe(widths.length);
		expect(srcset).toContain('/media/abc/medium?v=2');
	});

	test('srcset leaves out sizes a small photo doesn’t need', () => {
		expect(thumbSrcset({ key: 'abc', v: 1, w: 200, h: 150 })).toBe('/media/abc/tiny?v=1 200w');
		expect(thumbSrcset({ key: 'abc', v: 1, w: 0, h: 0 })).toBeUndefined();
	});

	test('cropped srcset describes the short edge', () => {
		// The tiny thumbnail of a 3:2 photo is 360 × 240; a square tile needs its 240px side.
		const srcset = thumbSrcset({ key: 'k', v: 1, w: 6000, h: 4000 }, { crop: true })!;
		expect(srcset).toContain('/media/k/tiny?v=1 240w');
		expect(thumbSrcset({ key: 'k', v: 1, w: 6000, h: 4000 })).toContain('/media/k/tiny?v=1 360w');
	});

	test('mediaUrl carries the version for cache busting', () => {
		expect(mediaUrl({ key: 'abc', v: 3, w: 1, h: 1 }, 'original')).toBe('/media/abc/original?v=3');
	});
});

describe('formatting', () => {
	test('durations', () => {
		expect(formatDuration(42)).toBe('0:42');
		expect(formatDuration(3725)).toBe('1:02:05');
		expect(formatDuration(null)).toBe('');
		expect(formatDuration(NaN)).toBe('');
	});

	test('bytes', () => {
		expect(formatBytes(0)).toBe('0 B');
		expect(formatBytes(512)).toBe('512 B');
		expect(formatBytes(1536)).toBe('1.5 KB');
		expect(formatBytes(250 * 1024 * 1024)).toBe('250 MB');
	});

	test('days are never shifted by the time zone', () => {
		expect(formatDay('2026-01-01')).toBe('1 January 2026');
		expect(formatDay('2026-12-31T23:30')).toBe('31 December 2026');
		expect(formatShortDay('2026-11-04')).toBe('4 Nov 2026');
		expect(formatDay('nonsense')).toBe('nonsense');
		expect(formatDay(null)).toBe('');
	});

	test('job dates and times', () => {
		// ICU versions differ on the comma after the weekday.
		const day = /^Tue,? 8 Dec 2026$/;
		expect(formatJobDate('2026-12-08T18:15')).toEqual({
			day: expect.stringMatching(day),
			time: '18:15'
		});
		expect(formatJobDate('2026-12-08T18:15', '2026-12-08T23:00').time).toBe('18:15–23:00');
		expect(formatJobDate('2026-12-08')).toEqual({ day: expect.stringMatching(day), time: '' });
		expect(formatJobDate('2026-12-08T00:00').time).toBe('');
		expect(formatJobDate(null)).toEqual({ day: '', time: '' });
	});

	test('plural', () => {
		expect(plural(1, 'photo')).toBe('1 photo');
		expect(plural(2, 'photo')).toBe('2 photos');
		expect(plural(1200, 'copy', 'copies')).toBe('1,200 copies');
	});

	test('paragraphs split on blank lines', () => {
		expect(paragraphs('One\n\n  Two  \n \nThree\nstill three')).toEqual([
			'One',
			'Two',
			'Three\nstill three'
		]);
	});

	test('copyright fills in the year and title', () => {
		const year = new Date().getFullYear();
		expect(copyrightText('© {year} {title}', 'Jane $& Doe')).toBe(`© ${year} Jane $& Doe`);
	});

	test('invoice labels', () => {
		expect(invoiceLabel('')).toBe('No number');
		expect(invoiceLabel('12345678')).toBe('12345678');
	});
});

describe('site initials', () => {
	test.each([
		['Jane Doe Photography', 'JD'],
		['The Studio', 'TS'],
		['Émile Zola Films', 'EZ'],
		['photography', 'P'],
		['', 'G'],
		['   ', 'G'],
		['A B C D', 'AB']
	])('%s → %s', (title, initials) => {
		expect(siteInitials(title)).toBe(initials);
	});
});

describe('expiry', () => {
	const now = Date.parse('2026-06-01T12:00:00Z');
	const inHours = (h: number) => new Date(now + h * 36e5).toISOString();

	test('isExpired', () => {
		expect(isExpired(null, now)).toBe(false);
		expect(isExpired(inHours(-1), now)).toBe(true);
		expect(isExpired(inHours(0), now)).toBe(true);
		expect(isExpired(inHours(1), now)).toBe(false);
	});

	test('labels only appear within a month', () => {
		expect(expiryLabel(null, now)).toBeNull();
		expect(expiryLabel(inHours(-1), now)).toBe('Expired');
		expect(expiryLabel(inHours(0.5), now)).toBe('Expires in less than an hour');
		expect(expiryLabel(inHours(1), now)).toBe('Expires in 1 hour');
		expect(expiryLabel(inHours(30), now)).toBe('Expires in 30 hours');
		expect(expiryLabel(inHours(24 * 5), now)).toBe('Expires in 5 days');
		expect(expiryLabel(inHours(24 * 40), now)).toBeNull();
	});

	test('notices for visitors', () => {
		expect(expiryNotice(null, now)).toBeNull();
		expect(expiryNotice('not a date', now)).toBeNull();
		const expired = expiryNotice(inHours(-2), now)!;
		expect(expired).toMatchObject({ expired: true, soon: true, left: null });
		expect(expiryNotice(inHours(5), now)).toMatchObject({ left: '5 hours left', soon: true });
		expect(expiryNotice(inHours(24 * 3), now)).toMatchObject({ left: '3 days left', soon: true });
		expect(expiryNotice(inHours(24 * 20), now)).toMatchObject({
			left: '20 days left',
			soon: false
		});
	});
});

describe('days', () => {
	test('todayIso is the local date', () => {
		expect(todayIso(new Date(2026, 0, 31, 23, 59))).toBe('2026-01-31');
	});

	test('addDays crosses months, years and leap days', () => {
		expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
		expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
		expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
		expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
		expect(addDays('2026-03-29', 30)).toBe('2026-04-28');
	});

	test('isIsoDay', () => {
		expect(isIsoDay('2026-02-28')).toBe(true);
		expect(isIsoDay('2026-2-28')).toBe(false);
		expect(isIsoDay('2026-13-01')).toBe(false);
		expect(isIsoDay('')).toBe(false);
	});

	test('due dates follow the shoot or the payment terms', () => {
		const terms = { dueOnShootDate: true, paymentTermsDays: 30 };
		expect(invoiceDueDate('2026-03-01', '2026-03-20', terms)).toBe('2026-03-20');
		expect(invoiceDueDate('2026-03-01', '2026-03-01', terms)).toBe('2026-03-01');
		// The shoot has passed: payment terms apply.
		expect(invoiceDueDate('2026-03-01', '2026-02-20', terms)).toBe('2026-03-31');
		expect(invoiceDueDate('2026-03-01', null, terms)).toBe('2026-03-31');
		expect(
			invoiceDueDate('2026-03-01', '2026-03-20', { dueOnShootDate: false, paymentTermsDays: 14 })
		).toBe('2026-03-15');
	});

	test('lastShootDay picks the latest dated job', () => {
		expect(
			lastShootDay([
				{ startsAt: '2026-03-01T10:00' },
				{ startsAt: null },
				{ startsAt: '2026-04-02' }
			])
		).toBe('2026-04-02');
		expect(lastShootDay([{ startsAt: null }])).toBeUndefined();
	});
});

describe('job hours', () => {
	test('length between naive local times', () => {
		expect(jobHours('2026-03-14T18:00', '2026-03-14T23:30')).toBe(5.5);
		expect(jobHours('2026-03-14T22:00', '2026-03-15T02:00')).toBe(4);
		expect(jobHours('2026-03-14T18:00', null)).toBeNull();
		expect(jobHours('2026-03-14T18:00', '2026-03-14T17:00')).toBeNull();
	});

	test('end from hours', () => {
		expect(jobEndFromHours('2026-03-14T18:00', 2.5)).toBe('2026-03-14T20:30');
		expect(jobEndFromHours('2026-03-14T22:00', 4)).toBe('2026-03-15T02:00');
		expect(jobEndFromHours('2026-03-14', 2)).toBeNull();
		expect(jobEndFromHours('2026-03-14T00:00', 2)).toBeNull();
		expect(jobEndFromHours('2026-03-14T18:00', 24)).toBeNull();
		expect(jobEndFromHours('2026-03-14T18:00', 0)).toBeNull();
	});
});

describe('search', () => {
	test('every word must match, ignoring case and accents', () => {
		expect(matchesSearch('cafe ball', 'Café', 'Summer Ball')).toBe(true);
		expect(matchesSearch('cafe dinner', 'Café', 'Summer Ball')).toBe(false);
		expect(matchesSearch('', 'anything')).toBe(true);
		expect(matchesSearch('x', null, undefined)).toBe(false);
	});
});

describe('viewQuery', () => {
	test('leaves defaults out', () => {
		expect(viewQuery({ tag: null, sort: 'oldest', seed: null }, { sort: 'oldest' })).toBe('');
	});

	test('keeps tag, sort and the random seed', () => {
		expect(viewQuery({ tag: 4, sort: 'random', seed: 99 }, { sort: 'oldest' })).toBe(
			'?tag=4&sort=random&seed=99'
		);
		expect(
			viewQuery({ tag: null, sort: 'oldest', seed: null }, { sort: 'newest' }, { p: '2' })
		).toBe('?sort=oldest&p=2');
	});
});
