<script lang="ts">
	import { invalidate } from '$app/navigation';
	import HardDrive from '@lucide/svelte/icons/hard-drive';
	import { api, feedback } from '#lib/components/admin/feedback.svelte.js';
	import StorageForm, {
		initialStorage,
		type StorageFormValue
	} from '#lib/components/admin/StorageForm.svelte';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { JobStatus } from '#lib/types.js';
	import { formatBytes } from '#lib/utils.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let value = $state<StorageFormValue>(initialStorage(null, false));
	$effect.pre(() => {
		value = initialStorage(data.current, data.serverless);
	});
	let busy = $state<'test' | 'switch' | null>(null);
	let result = $state<{ ok: boolean; message: string } | null>(null);
	let job = $state<JobStatus | null>(null);
	$effect.pre(() => {
		job = data.job;
	});

	const unchanged = $derived(
		data.current?.kind === value.kind &&
			(value.kind !== 's3' ||
				(data.current?.kind === 's3' &&
					data.current.bucket === value.bucket &&
					data.current.endpoint === value.endpoint &&
					!value.secretAccessKey))
	);

	async function test() {
		busy = 'test';
		result = null;
		try {
			const reply = await api<{ problem: string | null; warning: string | null }>(
				'/admin/api/storage',
				{ action: 'test', config: value }
			);
			result = reply.problem
				? { ok: false, message: reply.problem }
				: {
						ok: !reply.warning,
						message: reply.warning ?? 'It works: a test file was saved, read back and removed.'
					};
		} catch (error) {
			result = { ok: false, message: (error as Error).message };
		} finally {
			busy = null;
		}
	}

	async function switchTo() {
		const copy = data.bytes > 0;
		const ok = await feedback.confirm({
			title: copy ? 'Copy everything and switch?' : 'Switch storage?',
			message: copy
				? `Every photo, video, thumbnail and backup (${formatBytes(data.bytes)} of originals, plus thumbnails) is copied to the new storage, checked, and then used from there. That can take a while; the site carries on as normal meanwhile. The old copies are left where they are, for you to remove when you’re happy.`
				: 'New photos will be kept in the new storage.',
			confirmLabel: copy ? 'Copy and Switch' : 'Switch'
		});
		if (!ok) return;
		busy = 'switch';
		result = null;
		try {
			const reply = await api<{ job?: JobStatus; switched?: boolean; warning: string | null }>(
				'/admin/api/storage',
				{ action: 'switch', config: value, copy }
			);
			if (reply.warning) result = { ok: false, message: reply.warning };
			if (reply.job) job = reply.job;
			else {
				feedback.toast('Storage switched');
				await invalidate('admin:storage');
			}
		} catch (error) {
			result = { ok: false, message: (error as Error).message };
		} finally {
			busy = null;
		}
	}

	// Follow the copy until it finishes.
	$effect(() => {
		if (!job || job.status !== 'running') return;
		const id = job.id;
		const timer = setInterval(async () => {
			const response = await fetch(`/admin/api/jobs/${id}`);
			if (!response.ok) return;
			const next: JobStatus = (await response.json()).job;
			job = next;
			if (next.status !== 'running') {
				clearInterval(timer);
				if (next.status === 'done' && !next.failed) feedback.toast('Everything copied. Switched.');
				await invalidate('admin:storage');
			}
		}, 1500);
		return () => clearInterval(timer);
	});

	const percent = $derived(job && job.total ? Math.round((job.done / job.total) * 100) : 0);
</script>

<svelte:head>
	<title>Storage — {data.settings.siteTitle}</title>
</svelte:head>

<header class="mb-9">
	<p class="eyebrow">Maintenance</p>
	<h1 class="mt-2 text-page-title">Storage</h1>
</header>

<div class="grid max-w-[860px] gap-6">
	<Card.Root tag="section">
		<Card.Header>
			<h2>Where photos are kept</h2>
			<p class="hint">Originals, thumbnails, video previews, the hero image and backups.</p>
		</Card.Header>
		<div class="flex items-center gap-4">
			<HardDrive size={22} strokeWidth={1.25} class="text-muted-foreground" />
			<div>
				<p class="text-[1.05rem]">{data.description}</p>
				<p class="hint">{formatBytes(data.bytes)} of original photos and videos</p>
			</div>
		</div>
	</Card.Root>

	{#if job}
		<Card.Root tag="section">
			<Card.Header>
				<h2>{job.label}</h2>
				<p class="hint">
					{job.done} of {job.total} files{job.failed ? ` · ${job.failed} failed` : ''}
					{#if job.status === 'done' && !job.failed}· switched{/if}
				</p>
			</Card.Header>
			<div class="h-1 overflow-hidden rounded-sm bg-surface">
				<div
					class="h-full bg-highlight transition-[width] duration-500 ease-editorial"
					style:width="{percent}%"
				></div>
			</div>
			{#if job.failed && job.status !== 'running'}
				<p class="error-text mt-3">
					Some files didn’t copy{job.message ? ` (${job.message})` : ''}, so the storage wasn’t
					switched. Try again: files already copied are skipped.
				</p>
			{/if}
		</Card.Root>
	{/if}

	<Card.Root tag="section">
		<Card.Header>
			<h2>Change storage</h2>
			<p class="hint">
				Test the new settings first. Switching copies everything across before anything is read from
				the new place.
			</p>
		</Card.Header>
		<StorageForm
			bind:value
			current={data.current}
			serverless={data.serverless}
			blobInEnvironment={data.blobInEnvironment}
		/>
		{#if result}
			<Alert.Root class="mt-5" variant={result.ok ? 'default' : 'destructive'} role="status">
				{result.message}
			</Alert.Root>
		{/if}
		<div class="mt-6 flex flex-wrap justify-end gap-2">
			<Button onclick={test} disabled={!!busy || job?.status === 'running'}>
				{#if busy === 'test'}<span class="spinner"></span>{/if} Test Connection
			</Button>
			<Button
				variant="default"
				onclick={switchTo}
				disabled={!!busy || unchanged || job?.status === 'running'}
			>
				{#if busy === 'switch'}<span class="spinner"></span>{/if}
				{data.bytes > 0 ? 'Copy and Switch' : 'Switch'}
			</Button>
		</div>
	</Card.Root>
</div>
