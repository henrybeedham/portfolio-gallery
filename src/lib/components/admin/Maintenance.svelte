<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { invalidate } from '$app/navigation';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Camera from '@lucide/svelte/icons/camera';
	import FolderInput from '@lucide/svelte/icons/folder-input';
	import { api, feedback } from './feedback.svelte.js';
	import type { JobStatus } from '#lib/types.js';
	import { Button } from '#lib/components/ui/button/index.js';

	interface Props {
		/** Whether the server has a folder to import from (not on serverless hosting). */
		canImport?: boolean;
		albumId: number;
		photoCount: number;
		initialJob: JobStatus | null;
	}

	let { albumId, photoCount, initialJob, canImport = true }: Props = $props();

	let job = $state<JobStatus | null>(untrack(() => initialJob));
	let scan = $state<{ dir: string; files: number; sample: string[] } | null>(null);
	let scanning = $state(false);
	const running = $derived(job?.status === 'running');

	async function rescan() {
		scanning = true;
		try {
			scan = await api(`/admin/api/albums/${albumId}`, { action: 'import-scan' });
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		} finally {
			scanning = false;
		}
	}

	onMount(() => {
		if (canImport) void rescan();
	});

	async function start(action: string, confirmMessage?: string) {
		if (running) return;
		if (confirmMessage) {
			const ok = await feedback.confirm({
				title: 'Start maintenance task?',
				message: confirmMessage,
				confirmLabel: 'Start'
			});
			if (!ok) return;
		}
		try {
			const result = await api<{ job: JobStatus }>(`/admin/api/albums/${albumId}`, { action });
			job = result.job;
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		}
	}

	// Poll the running job until it finishes.
	$effect(() => {
		if (!job || job.status !== 'running') return;
		const id = job.id;
		let cancelled = false;
		const timer = setInterval(async () => {
			try {
				const response = await fetch(`/admin/api/jobs/${id}`);
				if (!response.ok || cancelled) return;
				const next: JobStatus = (await response.json()).job;
				job = next;
				if (next.status !== 'running') {
					clearInterval(timer);
					await invalidate('admin:album');
					if (next.kind === 'import') rescan();
					feedback.toast(
						`${next.label} finished — ${next.done - next.failed} done${next.failed ? `, ${next.failed} failed` : ''}`,
						next.failed ? 'error' : 'success'
					);
				}
			} catch {
				// try again on the next tick
			}
		}, 1000);
		return () => {
			cancelled = true;
			clearInterval(timer);
		};
	});

	const percent = $derived(job && job.total ? Math.round((job.done / job.total) * 100) : 0);
</script>

{#if job}
	<div
		class={[
			'mb-5 grid gap-[0.6rem] rounded-md border bg-card px-5 py-4',
			job.status === 'running' ? 'border-foreground' : 'border-border'
		]}
		aria-live="polite"
	>
		<div class="flex items-center gap-3 text-[0.88rem]">
			{#if running}<span class="spinner"></span>{/if}
			<strong class="font-medium">{job.label}</strong>
			<span class="subtle">
				{job.done} / {job.total}{job.failed ? ` · ${job.failed} failed` : ''}
			</span>
			<span class="ml-auto tabular-nums">{running ? `${percent}%` : 'Done'}</span>
		</div>
		<div class="h-[3px] bg-surface-strong">
			<span
				class="block h-full bg-foreground transition-[width] duration-400 ease-editorial"
				style:width="{running ? percent : 100}%"
			></span>
		</div>
		{#if job.message && job.failed}<p class="error-text">Last error: {job.message}</p>{/if}
	</div>
{/if}

<div
	class="grid rounded-md border bg-card [&_h4]:font-sans [&_h4]:text-[0.95rem] [&_h4]:font-medium [&_p]:mt-[0.3rem] [&_p]:text-[0.85rem] [&_p]:text-muted-foreground"
>
	<div
		class="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-4 border-b p-5 last:border-b-0 max-sm:grid-cols-1 [&>svg]:mt-[0.15rem] [&>svg]:text-muted-foreground max-sm:[&>svg]:hidden"
	>
		<RefreshCw size={18} strokeWidth={1.4} />
		<div>
			<h4>Regenerate thumbnails</h4>
			<p>Rebuild the thumbnail and medium-sized versions of every photo from the originals.</p>
		</div>
		<Button
			disabled={running || !photoCount}
			onclick={() =>
				start(
					'regenerate',
					`This re-processes all ${photoCount} photos and may take a while for large albums.`
				)}
			variant="secondary"
			size="sm"
		>
			Regenerate
		</Button>
	</div>

	<div
		class="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-4 border-b p-5 last:border-b-0 max-sm:grid-cols-1 [&>svg]:mt-[0.15rem] [&>svg]:text-muted-foreground max-sm:[&>svg]:hidden"
	>
		<Camera size={18} strokeWidth={1.4} />
		<div>
			<h4>Re-extract metadata</h4>
			<p>Read dimensions, file size, capture date and keywords again.</p>
		</div>
		<Button
			disabled={running || !photoCount}
			onclick={() => start('refresh-metadata')}
			variant="secondary"
			size="sm"
		>
			Re-extract
		</Button>
	</div>

	{#if canImport}
		<div
			class="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-4 border-b p-5 last:border-b-0 max-sm:grid-cols-1 [&>svg]:mt-[0.15rem] [&>svg]:text-muted-foreground max-sm:[&>svg]:hidden"
		>
			<FolderInput size={18} strokeWidth={1.4} />
			<div>
				<h4>Import from server folder</h4>
				<p>
					Imports JPEG, PNG, WebP and GIF files from
					<code class="bg-surface px-[0.35rem] py-[0.05rem] text-[0.8rem] break-all">
						{scan?.dir ?? '…'}
					</code>. Use a sub-folder named after this album's slug to keep imports separate. Imported
					files are moved out of the folder.
				</p>
				{#if scan}
					<p class="flex flex-wrap items-baseline gap-2 [&_[data-variant=link]]:text-[0.6875rem]">
						{#if scan.files}
							<strong>{scan.files}</strong> image{scan.files === 1 ? '' : 's'} ready to import
							{#if scan.sample.length}<span class="subtle">
									— {scan.sample.join(', ')}{scan.files > scan.sample.length ? ', …' : ''}
								</span>{/if}
						{:else}
							<span class="subtle">No images found in this folder.</span>
						{/if}
						<Button onclick={rescan} disabled={scanning} variant="link">
							{scanning ? 'Scanning…' : 'Rescan'}
						</Button>
					</p>
				{/if}
			</div>
			<Button
				disabled={running || !scan?.files}
				onclick={() => start('import', `Import ${scan?.files} image(s) into this album?`)}
				variant="secondary"
				size="sm"
			>
				Import
			</Button>
		</div>
	{/if}
</div>
