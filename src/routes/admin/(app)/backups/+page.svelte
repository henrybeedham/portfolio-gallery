<script lang="ts">
	import { invalidate, invalidateAll } from '$app/navigation';
	import DatabaseBackup from '@lucide/svelte/icons/database-backup';
	import Download from '@lucide/svelte/icons/download';
	import HardDriveDownload from '@lucide/svelte/icons/hard-drive-download';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Upload from '@lucide/svelte/icons/upload';
	import { api, feedback } from '#lib/components/admin/feedback.svelte.js';
	import { formatBytes, formatDateTime } from '#lib/utils.js';
	import type { PageProps } from './$types';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Button } from '#lib/components/ui/button/index.js';

	let { data }: PageProps = $props();
	let busy = $state<string | null>(null);

	type Backup = (typeof data.backups)[number];

	const REASONS: Record<Backup['reason'], string> = {
		update: 'Before an update',
		manual: 'Made by hand',
		restore: 'Before a restore',
		upload: 'Uploaded'
	};

	async function send(action: string, name: string | null, message: string) {
		busy = name ?? action;
		try {
			await api('/admin/api/backups', { action, name });
			// A restore changes everything, settings included.
			if (action === 'restore') await invalidateAll();
			else await invalidate('admin:backups');
			feedback.toast(message);
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		} finally {
			busy = null;
		}
	}

	async function restore(backup: Backup) {
		const ok = await feedback.confirm({
			title: `Restore the backup from ${formatDateTime(backup.createdAt)}?`,
			message:
				'Albums, jobs, invoices, settings and analytics go back to how they were then. Photos and videos added since stay on disk but drop out of their albums. What’s there now is backed up first.',
			confirmLabel: 'Restore Backup',
			danger: true
		});
		if (ok) await send('restore', backup.name, 'Backup restored');
	}

	let fileInput = $state<HTMLInputElement>();

	/** Adds a backup file from elsewhere (another install, or the SQLite version), then offers to restore it. */
	async function upload(file: File) {
		busy = 'upload';
		try {
			const response = await fetch('/admin/api/backups/upload', {
				method: 'POST',
				headers: { 'content-type': 'application/octet-stream' },
				body: file
			});
			const data = await response.json().catch(() => null);
			if (!response.ok) throw new Error(data?.message ?? `Upload failed (${response.status})`);
			await invalidate('admin:backups');
			busy = null;
			const backup = data && (await findBackup(data.name));
			if (backup) await restore(backup);
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		} finally {
			busy = null;
			if (fileInput) fileInput.value = '';
		}
	}

	async function findBackup(name: string) {
		return data.backups.find((backup) => backup.name === name);
	}

	async function remove(backup: Backup) {
		const ok = await feedback.confirm({
			title: 'Delete this backup?',
			message: `The backup from ${formatDateTime(backup.createdAt)} is deleted for good.`,
			confirmLabel: 'Delete Backup',
			danger: true
		});
		if (ok) await send('delete', backup.name, 'Backup deleted');
	}
</script>

<svelte:head>
	<title>Backups — {data.settings.siteTitle}</title>
</svelte:head>

<header class="mb-9 flex flex-wrap items-end justify-between gap-4">
	<div>
		<p class="eyebrow">Maintenance</p>
		<h1 class="mt-2 text-page-title">Backups</h1>
	</div>
	<div class="flex flex-wrap gap-2">
		<input
			bind:this={fileInput}
			type="file"
			accept=".gz,.db,application/gzip"
			class="hidden"
			onchange={(event) => {
				const file = event.currentTarget.files?.[0];
				if (file) void upload(file);
			}}
		/>
		<Button onclick={() => fileInput?.click()} disabled={!!busy} variant="secondary">
			{#if busy === 'upload'}<span class="spinner"></span>{:else}<Upload size={14} />{/if}
			Restore From a File
		</Button>
		<Button href="/admin/api/backups/everything" download variant="secondary">
			<HardDriveDownload size={14} /> Download Everything
		</Button>
		<Button
			onclick={() => send('create', null, 'Backup saved')}
			disabled={!!busy}
			variant="default"
		>
			{#if busy === 'create'}<span class="spinner"></span>{:else}<DatabaseBackup size={14} />{/if}
			Back Up Now
		</Button>
	</div>
</header>

<div class="muted mb-8 grid max-w-[68ch] gap-3 leading-[1.7]">
	<p>
		The database (albums, jobs, invoices, settings and analytics) is backed up here automatically
		before every update, and the last ten of those are kept. Photos and videos aren’t in these
		backups.
	</p>
	<p>
		These backups sit on the same disk as everything else. Now and then, use Download Everything for
		a full copy to keep somewhere else: the database plus {formatBytes(data.originalBytes)} of original
		photos and videos.
	</p>
	<p>
		A backup restores into any installation of the app, whatever database it uses, so it’s also how
		to move a site. Restore From a File takes one downloaded here or elsewhere, or a
		<code>gallery.db</code> from before the move to Postgres.
	</p>
</div>

<Card.Root tag="section" variant="panel">
	{#if data.backups.length}
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head>Saved</Table.Head>
					<Table.Head>Kind</Table.Head>
					<Table.Head class="text-right whitespace-nowrap tabular-nums">Size</Table.Head>
					<Table.Head class="w-px whitespace-nowrap">
						<span class="visually-hidden">Actions</span>
					</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each data.backups as backup (backup.name)}
					<Table.Row>
						<Table.Cell class="whitespace-nowrap">{formatDateTime(backup.createdAt)}</Table.Cell>
						<Table.Cell>
							{REASONS[backup.reason]}{#if backup.legacy}
								<span class="text-muted-foreground"> · SQLite</span>{/if}
						</Table.Cell>
						<Table.Cell class="text-right whitespace-nowrap tabular-nums">
							{formatBytes(backup.size)}
						</Table.Cell>
						<Table.Cell class="w-px whitespace-nowrap">
							<div class="flex justify-end gap-1">
								<Button
									href="/admin/api/backups/{backup.name}"
									download
									title="Download"
									aria-label="Download the backup from {formatDateTime(backup.createdAt)}"
									variant="ghost"
									size="icon"
								>
									<Download size={15} strokeWidth={1.5} />
								</Button>
								<Button
									onclick={() => restore(backup)}
									disabled={!!busy}
									title="Restore"
									aria-label="Restore the backup from {formatDateTime(backup.createdAt)}"
									variant="ghost"
									size="icon"
								>
									{#if busy === backup.name}<span class="spinner"></span>{:else}<RotateCcw
											size={15}
											strokeWidth={1.5}
										/>{/if}
								</Button>
								<Button
									onclick={() => remove(backup)}
									disabled={!!busy}
									title="Delete"
									aria-label="Delete the backup from {formatDateTime(backup.createdAt)}"
									variant="ghostDestructive"
									size="icon"
								>
									<Trash2 size={15} strokeWidth={1.5} />
								</Button>
							</div>
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	{:else}
		<div
			class="grid justify-items-center gap-[0.85rem] px-4 py-16 text-center text-muted-foreground [&_[data-slot=button]]:mt-3"
		>
			<DatabaseBackup size={28} strokeWidth={1} />
			<h3 class="text-[1.6rem] text-foreground">No backups yet</h3>
			<p>One is made automatically before the next update, or you can make one now.</p>
		</div>
	{/if}
</Card.Root>
