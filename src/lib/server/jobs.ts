/**
 * Maintenance jobs (regenerating thumbnails, re-reading metadata, importing from a folder, moving
 * storage) that work through a list of items while the admin page polls their progress.
 *
 * Each kind of job is defined once (`defineJob`) with a worker for one item. Items are plain data,
 * so a job can be saved and picked up again:
 *  - a long-running server runs it in the background, in memory, as it always has;
 *  - serverless hosting keeps it in shared state (ephemeral.ts), and each poll from the admin page
 *    (`getJob`) works through items for a few seconds before answering, so the page's polling
 *    drives the job. A lease stops two polls working on it at once.
 */
import crypto from 'node:crypto';
import { claim, put, read, remove } from './ephemeral.js';
import { serverless } from './runtime.js';
import type { JobStatus } from '#lib/types.js';

interface Definition<T, C> {
	label: string;
	concurrency?: number;
	worker: (item: T, context: C) => Promise<void>;
	/** Runs once every item has been tried, before the job shows as done. */
	onFinish?: (job: JobStatus, context: C) => Promise<void>;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const definitions = new Map<string, Definition<any, any>>();

/** Defines a kind of job. Call at module level, so every server instance knows it. */
export function defineJob<T, C = null>(kind: string, definition: Definition<T, C>) {
	definitions.set(kind, definition);
	return (options: { albumId: number; items: T[]; context?: C }) =>
		startJob(kind, options.albumId, options.items, options.context ?? null);
}

interface Job extends JobStatus {
	albumId: number;
	finishedAt: number | null;
	/** Items not yet tried (serverless). */
	items: unknown[];
	context: unknown;
}

function publicJob(job: Job): JobStatus {
	const { albumId: _a, finishedAt: _f, items: _i, context: _c, ...rest } = job;
	return { ...rest };
}

/* ---------------------------------------------------------------- in memory */

const jobs = new Map<string, Job>();

function prune() {
	const cutoff = Date.now() - 60 * 60 * 1000;
	for (const [id, job] of jobs) if (job.finishedAt && job.finishedAt < cutoff) jobs.delete(id);
}

function runInMemory(job: Job, definition: Definition<unknown, unknown>) {
	const queue = job.items.slice();
	job.items = [];
	const next = async (): Promise<void> => {
		const item = queue.shift();
		if (item === undefined) return;
		await attempt(job, definition, item);
		return next();
	};
	void Promise.all(Array.from({ length: Math.max(1, definition.concurrency ?? 2) }, next))
		.then(() => finish(job, definition))
		.catch((error) => {
			job.status = 'error';
			job.message = (error as Error).message;
		})
		.finally(() => {
			job.finishedAt = Date.now();
		});
}

async function attempt(job: Job, definition: Definition<unknown, unknown>, item: unknown) {
	try {
		await definition.worker(item, job.context);
	} catch (error) {
		job.failed++;
		job.message = (error as Error).message;
		console.warn(`[gallery] ${job.kind} failed:`, (error as Error).message);
	}
	job.done++;
}

async function finish(job: Job, definition: Definition<unknown, unknown>) {
	await definition.onFinish?.(publicJob(job), job.context);
	job.status = 'done';
}

/* --------------------------------------------------------------- serverless */

const STATE_TTL = 24 * 60 * 60 * 1000;
/** How long one poll works on a job before answering. */
const SLICE = 20_000;

async function save(job: Job) {
	await put(`job:${job.id}`, JSON.stringify(job), STATE_TTL);
	if (job.status === 'running') await put(`job-album:${job.albumId}`, job.id, STATE_TTL);
	else await remove(`job-album:${job.albumId}`);
}

async function load(id: string): Promise<Job | null> {
	const value = await read(`job:${id}`);
	return value ? (JSON.parse(value) as Job) : null;
}

/** Works through the job for a while, if no other request is (serverless). */
async function advance(job: Job): Promise<Job> {
	const definition = definitions.get(job.kind);
	if (!definition || job.status !== 'running') return job;
	if (!(await claim(`job-lease:${job.id}`, SLICE + 15_000))) return job;
	try {
		const deadline = Date.now() + SLICE;
		const concurrency = Math.max(1, definition.concurrency ?? 2);
		while (job.items.length && Date.now() < deadline) {
			const batch = job.items.splice(0, concurrency);
			await Promise.all(batch.map((item) => attempt(job, definition, item)));
			await save(job);
		}
		if (!job.items.length) {
			try {
				await finish(job, definition);
			} catch (error) {
				job.status = 'error';
				job.message = (error as Error).message;
			}
			job.finishedAt = Date.now();
			await save(job);
		}
	} finally {
		await remove(`job-lease:${job.id}`);
	}
	return job;
}

/* ------------------------------------------------------------------- public */

async function startJob(kind: string, albumId: number, items: unknown[], context: unknown) {
	const definition = definitions.get(kind);
	if (!definition) throw new Error(`Unknown job: ${kind}`);
	const job: Job = {
		id: crypto.randomUUID(),
		albumId,
		kind,
		label: definition.label,
		total: items.length,
		done: 0,
		failed: 0,
		status: 'running',
		message: null,
		finishedAt: null,
		items,
		context
	};
	if (serverless) {
		await save(job);
	} else {
		prune();
		jobs.set(job.id, job);
		runInMemory(job, definition);
	}
	return publicJob(job);
}

/** A job's progress. On serverless hosting, asking moves it along (see above). */
export async function getJob(id: string): Promise<JobStatus | null> {
	if (!serverless) {
		const job = jobs.get(id);
		return job ? publicJob(job) : null;
	}
	const job = await load(id);
	return job ? publicJob(await advance(job)) : null;
}

/** The job running for an album (0 for site-wide jobs such as moving storage), if any. */
export async function runningJob(albumId: number): Promise<JobStatus | null> {
	if (!serverless) {
		for (const job of jobs.values()) {
			if (job.albumId === albumId && job.status === 'running') return publicJob(job);
		}
		return null;
	}
	const id = await read(`job-album:${albumId}`);
	const job = id ? await load(id) : null;
	return job?.status === 'running' ? publicJob(job) : null;
}
