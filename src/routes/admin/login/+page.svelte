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

<main class="login">
	<div class="card fade-up">
		<p class="eyebrow">{data.settings.siteTitle}</p>
		<h1>Sign in</h1>
		<p class="muted">Manage albums, photos and settings.</p>

		<form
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
			<div class="passkey">
				<span class="or">or</span>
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

	<Button href="/" variant="link" class="back"><ArrowLeft size={14} /> Back to the gallery</Button>
</main>

<style>
	.login {
		min-height: 100svh;
		display: grid;
		place-content: center;
		justify-items: center;
		gap: 2rem;
		padding: 2rem var(--gutter);
	}

	.card {
		width: min(100vw - 2rem, 420px);
		padding: clamp(2rem, 6vw, 3rem);
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--bg-elevated);
	}

	h1 {
		font-size: 2.6rem;
		margin-top: 0.85rem;
	}

	.muted {
		margin-top: 0.5rem;
		font-size: 0.92rem;
	}

	form {
		display: grid;
		gap: 1.25rem;
		margin-top: 2rem;
	}

	.passkey {
		display: grid;
		gap: 1rem;
		margin-top: 1.5rem;
	}

	.or {
		display: flex;
		align-items: center;
		gap: 1rem;
		font-size: 0.6875rem;
		letter-spacing: 0.16em;
		text-transform: uppercase;
		color: var(--text-subtle);
	}

	.or::before,
	.or::after {
		content: '';
		flex: 1;
		border-top: 1px solid var(--border);
	}
</style>
