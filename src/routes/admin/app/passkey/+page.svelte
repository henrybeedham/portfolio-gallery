<!--
	Adds a passkey for the iPhone app. A passkey belongs to the site's own address, so iOS only lets
	the site make one: the app shows this page in a sheet, which closes on the way back to it.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import { api } from '#lib/components/admin/feedback.svelte.js';
	import { createPasskey, isCancelled, passkeysSupported } from '#lib/passkey-client.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let supported = $state(true);
	let busy = $state(false);
	let added = $state(false);
	let problem = $state('');

	const back = 'portfolio-gallery://passkey';

	onMount(() => (supported = passkeysSupported()));

	async function add() {
		busy = true;
		problem = '';
		try {
			const options = await api<Parameters<typeof createPasskey>[0]>('/admin/api/passkeys', {
				action: 'options'
			});
			const response = await createPasskey(options);
			await api('/admin/api/passkeys', { action: 'register', response, name: data.name });
			added = true;
			location.href = `${back}?added=1`;
		} catch (error) {
			if (isCancelled(error)) return;
			problem =
				error instanceof DOMException && error.name === 'InvalidStateError'
					? 'This device already has a passkey for the site.'
					: (error as Error).message;
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head>
	<title>Add a passkey — {data.settings.siteTitle}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<main class="grid min-h-svh place-content-center px-(--gutter) py-8">
	<div
		class="fade-up w-[min(100vw-2rem,480px)] rounded-md border bg-card p-[clamp(2rem,6vw,3rem)] [&_h1]:mt-[0.85rem] [&_h1]:text-[2.2rem] [&_h1]:wrap-anywhere"
	>
		<p class="eyebrow">{data.settings.siteTitle}</p>
		{#if added}
			<h1>Passkey added</h1>
			<p class="muted mt-[0.85rem] text-[0.92rem]">
				If nothing happens, <a href="{back}?added=1">go back to the app</a>.
			</p>
		{:else}
			<h1>Add a passkey?</h1>
			<p class="muted mt-[0.85rem] text-[0.92rem]">
				“{data.name}” will sign in to this site with Face ID, Touch ID or your device’s passcode.
				Your password still works.
			</p>
			{#if !supported}
				<Alert.Root role="alert" variant="destructive" class="mt-6">
					Passkeys need the site to have a secure (https) address.
				</Alert.Root>
			{:else if problem}
				<Alert.Root role="alert" variant="destructive" class="mt-6">{problem}</Alert.Root>
			{/if}
			<div class="mt-8 flex justify-end gap-3">
				<Button href={back}>Cancel</Button>
				<Button variant="default" onclick={add} disabled={busy || !supported}>
					{#if busy}<span class="spinner"></span>{:else}<KeyRound
							size={14}
							strokeWidth={1.5}
						/>{/if}
					Add Passkey
				</Button>
			</div>
		{/if}
	</div>
</main>
