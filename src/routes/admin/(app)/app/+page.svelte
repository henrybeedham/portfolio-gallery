<script lang="ts">
	import { invalidate } from '$app/navigation';
	import Copy from '@lucide/svelte/icons/copy';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import { api, feedback } from '#lib/components/admin/feedback.svelte.js';
	import { formatDateTime } from '#lib/utils.js';
	import type { PageProps } from './$types';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';

	let { data }: PageProps = $props();

	async function copy() {
		try {
			await navigator.clipboard.writeText(data.address);
			feedback.toast('Address copied');
		} catch {
			feedback.toast('Couldn’t copy the address. Select it and copy it by hand.', 'error');
		}
	}

	async function signOut(device: (typeof data.devices)[number]) {
		const ok = await feedback.confirm({
			title: `Sign out “${device.name}”?`,
			message: 'The app on it loses access straight away. Sign in again to use it.',
			confirmLabel: 'Sign Out',
			danger: true
		});
		if (!ok) return;
		try {
			await api('/admin/api/app', { action: 'revoke', id: device.id });
			await invalidate('admin:app');
			feedback.toast(`Signed out “${device.name}”`);
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		}
	}
</script>

<svelte:head>
	<title>iPhone App — {data.settings.siteTitle}</title>
</svelte:head>

<header class="mb-8 max-w-[760px]">
	<p class="eyebrow">Apps</p>
	<h1 class="mt-2 mb-4 text-page-title">iPhone App</h1>
	<p class="muted leading-[1.7]">
		Everything here, on an iPhone or iPad, with widgets, Shortcuts and sharing from Photos.
	</p>
</header>

<div class="grid max-w-[980px] grid-cols-1 gap-6">
	<Card.Root tag="section">
		<Card.Header>
			<h2>Connect a device</h2>
		</Card.Header>
		<p class="muted">Open the app, enter this address and sign in as you do here.</p>
		<div class="flex gap-2 max-[560px]:flex-wrap [&_input]:min-w-0 [&_input]:flex-1">
			<Input value={data.address} readonly aria-label="Site address" />
			<Button onclick={copy} variant="default">
				<Copy size={14} strokeWidth={1.5} /> Copy
			</Button>
		</div>
	</Card.Root>

	<Card.Root tag="section" variant="panel">
		<Card.Header>
			<h2>Devices</h2>
		</Card.Header>
		{#if data.devices.length}
			<Table.Root>
				<Table.Header>
					<Table.Row>
						<Table.Head>Device</Table.Head>
						<Table.Head>Signed in</Table.Head>
						<Table.Head>Last used</Table.Head>
						<Table.Head class="w-px whitespace-nowrap">
							<span class="visually-hidden">Actions</span>
						</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each data.devices as device (device.id)}
						<Table.Row>
							<Table.Cell>{device.name}</Table.Cell>
							<Table.Cell class="text-[0.82rem] whitespace-nowrap text-muted-foreground">
								{formatDateTime(device.createdAt)}
							</Table.Cell>
							<Table.Cell class="text-[0.82rem] whitespace-nowrap text-muted-foreground">
								{device.lastUsedAt ? formatDateTime(device.lastUsedAt) : 'Not yet'}
							</Table.Cell>
							<Table.Cell class="w-px whitespace-nowrap">
								<Button
									onclick={() => signOut(device)}
									title="Sign Out"
									aria-label="Sign out {device.name}"
									variant="ghostDestructive"
									size="icon"
								>
									<Trash2 size={15} strokeWidth={1.5} />
								</Button>
							</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		{:else}
			<Card.Content>
				<p class="muted">No devices are signed in to the app.</p>
			</Card.Content>
		{/if}
	</Card.Root>
</div>
