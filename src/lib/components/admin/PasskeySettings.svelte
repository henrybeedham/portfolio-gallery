<!--
	Settings → Sign-in: adds and removes passkeys (passkeys.ts). It sits inside the settings form, so
	its buttons are type="button" and its input has no name.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import { invalidate } from '$app/navigation';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import { api, feedback } from './feedback.svelte.js';
	import { createPasskey, isCancelled, passkeysSupported } from '#lib/passkey-client.js';
	import { formatDateTime } from '#lib/utils.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';

	interface Passkey {
		id: string;
		name: string;
		createdAt: string;
		lastUsedAt: string | null;
	}

	let { passkeys }: { passkeys: Passkey[] } = $props();

	let supported = $state<boolean | null>(null);
	let name = $state('');
	let busy = $state(false);

	onMount(() => (supported = passkeysSupported()));

	async function add() {
		busy = true;
		try {
			const options = await api<Parameters<typeof createPasskey>[0]>('/admin/api/passkeys', {
				action: 'options'
			});
			const response = await createPasskey(options);
			const added = await api<Passkey>('/admin/api/passkeys', {
				action: 'register',
				response,
				name: name.trim() || 'Passkey'
			});
			name = '';
			await invalidate('admin:passkeys');
			feedback.toast(`Added “${added.name}”`);
		} catch (error) {
			if (isCancelled(error)) return;
			const message =
				error instanceof DOMException && error.name === 'InvalidStateError'
					? 'This device already has a passkey for the site.'
					: (error as Error).message;
			feedback.toast(message, 'error');
		} finally {
			busy = false;
		}
	}

	async function remove(passkey: Passkey) {
		const ok = await feedback.confirm({
			title: `Remove “${passkey.name}”?`,
			message:
				'It can no longer sign in here. Delete it from the device’s password manager too, or it will keep being offered.',
			confirmLabel: 'Remove Passkey',
			danger: true
		});
		if (!ok) return;
		try {
			await api('/admin/api/passkeys', { action: 'delete', id: passkey.id });
			await invalidate('admin:passkeys');
			feedback.toast(`Removed “${passkey.name}”`);
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		}
	}
</script>

<div class="passkeys">
	{#if supported === false}
		<p class="hint">
			This browser can’t add passkeys here. Passkeys need a secure (https) address and a recent
			browser.
		</p>
	{:else if supported}
		<div class="add">
			<Field.Field>
				<Field.Label for="passkey-name">Name <span class="ui-optional">optional</span></Field.Label>
				<Input
					id="passkey-name"
					bind:value={name}
					maxlength={60}
					placeholder="e.g. iPhone or MacBook"
					onkeydown={(event) => {
						if (event.key === 'Enter') {
							event.preventDefault();
							add();
						}
					}}
				/>
			</Field.Field>
			<Button type="button" onclick={add} disabled={busy} variant="default" size="sm">
				{#if busy}<span class="spinner"></span>{:else}<KeyRound size={14} strokeWidth={1.5} />{/if}
				Add Passkey
			</Button>
		</div>
	{/if}

	{#if passkeys.length}
		<div class="list">
			<Table.Root>
				<Table.Header>
					<Table.Row>
						<Table.Head>Passkey</Table.Head>
						<Table.Head>Added</Table.Head>
						<Table.Head>Last used</Table.Head>
						<Table.Head class="w-px whitespace-nowrap">
							<span class="visually-hidden">Actions</span>
						</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each passkeys as passkey (passkey.id)}
						<Table.Row>
							<Table.Cell>{passkey.name}</Table.Cell>
							<Table.Cell class="text-[0.82rem] whitespace-nowrap text-muted-foreground">
								{formatDateTime(passkey.createdAt)}
							</Table.Cell>
							<Table.Cell class="text-[0.82rem] whitespace-nowrap text-muted-foreground">
								{passkey.lastUsedAt ? formatDateTime(passkey.lastUsedAt) : 'Never'}
							</Table.Cell>
							<Table.Cell class="w-px whitespace-nowrap">
								<Button
									type="button"
									onclick={() => remove(passkey)}
									title="Remove"
									aria-label="Remove {passkey.name}"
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
		</div>
	{/if}
</div>

<style>
	.passkeys {
		display: grid;
		gap: 1rem;
	}

	.add {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: 0.75rem;
	}

	.add :global([data-slot='field']) {
		flex: 1 1 14rem;
	}

	.add :global([data-slot='button']) {
		min-height: 44px;
	}

	.list {
		border: 1px solid var(--border);
		border-radius: var(--radius);
	}
</style>
