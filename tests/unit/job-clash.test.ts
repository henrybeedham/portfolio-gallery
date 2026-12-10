import { expect, test } from 'vitest';
import { clashesFor, type ClashJob } from '#lib/job-clash.js';

const job = (id: number, startsAt: string | null, endsAt: string | null = null): ClashJob => ({
	id,
	title: `Job ${id}`,
	startsAt,
	endsAt,
	status: 'confirmed'
});

test('overlapping times are a clash, listed before same-day jobs', () => {
	const others = [
		job(2, '2026-05-01T09:00', '2026-05-01T10:00'),
		job(3, '2026-05-01T19:00', '2026-05-01T22:00')
	];
	const clashes = clashesFor(job(1, '2026-05-01T18:00', '2026-05-01T20:00'), others);
	expect(clashes.map((c) => [c.job.id, c.overlap])).toEqual([
		[3, true],
		[2, false]
	]);
});

test('touching ends are not a clash', () => {
	const [clash] = clashesFor(job(1, '2026-05-01T17:00', '2026-05-01T19:00'), [
		job(2, '2026-05-01T19:00', '2026-05-01T21:00')
	]);
	expect(clash.overlap).toBe(false);
});

test('a job with no end is assumed to last two hours', () => {
	const others = [job(2, '2026-05-01T19:30')];
	expect(clashesFor(job(1, '2026-05-01T18:00'), others)[0].overlap).toBe(true);
	expect(clashesFor(job(1, '2026-05-01T17:00'), others)[0].overlap).toBe(false);
});

test('an end before the start runs past midnight', () => {
	const [clash] = clashesFor(job(1, '2026-05-01T22:00', '2026-05-01T01:00'), [
		job(2, '2026-05-01T23:30', '2026-05-01T23:59')
	]);
	expect(clash.overlap).toBe(true);
});

test('date-only jobs share the day but never overlap', () => {
	const [clash] = clashesFor(job(1, '2026-05-01'), [job(2, '2026-05-01T10:00')]);
	expect(clash).toMatchObject({ overlap: false });
});

test('other days, cancelled jobs and the job itself are ignored', () => {
	const others = [
		job(1, '2026-05-01T18:00'),
		job(2, '2026-05-02T18:00'),
		{ ...job(3, '2026-05-01T18:00'), status: 'cancelled' as const }
	];
	expect(clashesFor(job(1, '2026-05-01T18:00'), others)).toEqual([]);
	expect(clashesFor({ ...job(9, '2026-05-01T18:00'), status: 'cancelled' }, others)).toEqual([]);
	expect(clashesFor(job(9, null), others)).toEqual([]);
});
