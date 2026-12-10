<script lang="ts">
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import { getPasskey, isCancelled, passkeysSupported } from '#lib/passkey-client.js';
	import type { PageProps } from './$types';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';

	let { data, form }: PageProps = $props();
	let submitting = $state(false);
	let supported = $state(false);
	let passkeyBusy = $state(false);
	let passkeyError = $state<string | null>(null);

	onMount(() => (supported = passkeysSupported()));

	async function post(body: unknown) {
		const response = await fetch('/admin/login/passkey', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body)
		});
		const result = await response.json().catch(() => ({}));
		if (!response.ok) throw new Error(result?.message ?? 'Signing in with a passkey failed.');
		return result;
	}

	async function signInWithPasskey() {
		passkeyBusy = true;
		passkeyError = null;
		// Read before signing in: once the session exists, this page's load redirects away and
		// `data` stops being the login page's.
		const next = data.next;
		try {
			const options = await post({ action: 'options' });
			const response = await getPasskey(options);
			await post({ action: 'verify', response });
			await goto(next, { invalidateAll: true });
		} catch (error) {
			if (!isCancelled(error)) passkeyError = (error as Error).message;
		} finally {
			passkeyBusy = false;
		}
	}
</script>

<svelte:head>
	<title>Sign in — {data.settings.siteTitle}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<main class="grid min-h-svh place-content-center justify-items-center gap-8 px-(--gutter) py-8">
	<div class="fade-up w-[min(100vw-2rem,420px)] rounded-md border bg-card p-[clamp(2rem,6vw,3rem)]">
		<p class="eyebrow">{data.settings.siteTitle}</p>
		<h1 class="mt-[0.85rem] text-[2.6rem]">Sign in</h1>
		<p class="muted mt-2 text-[0.92rem]">Manage albums, photos and settings.</p>

		<form
			class="mt-8 grid gap-5"
			method="POST"
			use:enhance={() => {
				submitting = true;
				return async ({ update }) => {
					await update({ reset: false });
					submitting = false;
				};
			}}
		>
			<Field.Field>
				<Field.Label for="username">Username</Field.Label>
				<Input
					id="username"
					name="username"
					autocomplete="username"
					value={form?.username ?? ''}
					required
				/>
			</Field.Field>
			<Field.Field>
				<Field.Label for="password">Password</Field.Label>
				<Input
					id="password"
					type="password"
					name="password"
					autocomplete="current-password"
					required
				/>
			</Field.Field>

			{#if form?.error}
				<Alert.Root role="alert" variant="destructive">{form.error}</Alert.Root>
			{/if}

			<Button type="submit" disabled={submitting} variant="default" class="mt-2">
				{#if submitting}<span class="spinner"></span> Signing in{:else}Sign in{/if}
			</Button>
		</form>

		{#if data.passkeys && supported}
			<div class="mt-6 grid gap-4">
				<span
					class="flex items-center gap-4 text-[0.6875rem] tracking-[0.16em] text-subtle uppercase before:flex-1 before:border-t before:content-[''] after:flex-1 after:border-t after:content-['']"
				>
					or
				</span>
				<Button onclick={signInWithPasskey} disabled={passkeyBusy}>
					{#if passkeyBusy}<span class="spinner"></span>{:else}<KeyRound size={14} />{/if}
					Sign In with Passkey
				</Button>
				{#if passkeyError}
					<Alert.Root role="alert" variant="destructive">{passkeyError}</Alert.Root>
				{/if}
			</div>
		{/if}
	</div>

	<Button href="/" variant="link"><ArrowLeft size={14} /> Back to the gallery</Button>
</main>
