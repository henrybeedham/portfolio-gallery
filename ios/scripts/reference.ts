/**
 * What the site's own code makes of some samples, for the app's tests to compare its Swift copies
 * with (theme colours, shuffling, dates, money). Run it again after changing any of those:
 *
 *     bun ios/scripts/reference.ts
 */
import { writeFileSync } from 'node:fs';
import { deriveColors, oppositeSeeds, type Seeds } from '../../src/lib/theme-colors.js';
import { seededShuffle } from '../../src/lib/sort.js';
import {
	expiryLabel,
	formatBytes,
	formatDay,
	formatDuration,
	formatJobDate,
	formatShortDay,
	jobHours,
	slugify
} from '../../src/lib/utils.js';
import { formatMoney, formatQuantity, invoiceTotal, parseMoney } from '../../src/lib/money.js';

const seeds: Seeds[] = [
	{ bg: '#e9eff4', text: '#14243a', accent: '#0f6e78' },
	{ bg: '#f6f1e8', text: '#26231f', accent: '#26231f' },
	{ bg: '#dbe8d5', text: '#122a1c', accent: '#8f6c18' },
	{ bg: '#141311', text: '#ece5d9', accent: '#e2c068' },
	{ bg: '#ffffff', text: '#000000', accent: '#ff0000' },
	{ bg: '#22142a', text: '#f6ecf3', accent: '#ffb58a' }
];
const table = <T, R>(inputs: T[], run: (input: T) => R) =>
	inputs.map((input) => ({ input, output: run(input) }));
const now = Date.parse('2026-06-01T12:00:00Z');
const items = [
	{ description: '', quantity: 2.5, rate: 6000 },
	{ description: '', quantity: 1, rate: 1999 }
];

export const reference = {
	colors: seeds.map((s) => ({
		seeds: s,
		light: deriveColors(s, 'light'),
		dark: deriveColors(s, 'dark'),
		oppositeOfLight: oppositeSeeds(s, 'light'),
		oppositeOfDark: oppositeSeeds(s, 'dark')
	})),
	shuffles: [1, 2, 99, 123456].map((seed) => ({
		seed,
		order: seededShuffle([...Array(20).keys()], seed)
	})),
	slugs: table(['Emma & James — Wedding', 'Crème Brûlée 2026', '  --a  B--', 'ﬁne'], slugify),
	bytes: table([0, 512, 1536, 1048576, 157286400, 5368709120], formatBytes),
	durations: table([0, 42, 61.4, 3725], formatDuration),
	days: table(['2026-11-14', '2026-02-01'], formatDay),
	shortDays: table(['2026-11-14', '2026-02-01'], formatShortDay),
	jobDates: table(
		[
			['2026-12-08T18:15', '2026-12-08T23:00'],
			['2026-12-08T18:15', null],
			['2026-12-08', null]
		],
		([start, end]) => formatJobDate(start, end)
	),
	jobHours: table(
		[
			['2026-12-08T18:15', '2026-12-08T23:00'],
			['2026-12-08T18:15', '2026-12-09T01:00'],
			['2026-12-08T18:15', null]
		],
		([start, end]) => jobHours(start, end)
	),
	expiries: table(
		[
			'2026-05-31T12:00:00Z',
			'2026-06-01T12:30:00Z',
			'2026-06-02T12:00:00Z',
			'2026-06-10T12:00:00Z',
			'2026-09-01T12:00:00Z'
		],
		(at) => expiryLabel(at, now)
	),
	money: table([0, 5, 125050, -300], formatMoney),
	parsed: table(['£1,250.50', '1250.5', '60', '', 'sixty', '.5'], parseMoney),
	quantities: table([4, 2.5, 0.125], formatQuantity),
	totals: [
		{ kind: 'percent', value: 12.5 } as const,
		{ kind: 'amount', value: 2500 } as const,
		{ kind: 'amount', value: 9_999_999 } as const
	].map((discount) => ({ discount, total: invoiceTotal(items, discount) })),
	total: invoiceTotal(items, null)
};

if (process.argv[1]?.endsWith('reference.ts')) {
	writeFileSync(
		new URL('../GalleryTests/Fixtures/reference.json', import.meta.url),
		JSON.stringify(reference, null, '\t') + '\n'
	);
}
