<script lang="ts">
	import { enhance } from '$app/forms';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let submitting = $state(false);
	const problem = $derived(form?.problem ?? data.problem);

	// Back to the app once it's decided (see the action for why it isn't a redirect).
	$effect(() => {
		if (form?.location) location.href = form.location;
	});
</script>

<svelte:head>
	<title>Connect an app — {data.settings.siteTitle}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<main class="consent">
	<div class="card fade-up">
		<p class="eyebrow">{data.settings.siteTitle}</p>
		{#if form?.location}
			<h1>Returning to the app</h1>
			<p class="muted">
				If nothing happens, <a href={form.location}>continue to the app</a>. You can close this tab
				once it has connected.
			</p>
		{:else if problem}
			<h1>Can’t connect</h1>
			<Alert.Root role="alert" variant="destructive" class="mt-6">{problem}</Alert.Root>
		{:else}
			<h1>Connect {data.app}?</h1>
			<p class="muted">
				{data.app} wants to use this site through MCP. Once connected, it can read and change your galleries,
				sections, jobs, invoices and enquiries, and see your analytics, as you can here. It can’t delete
				anything.
			</p>
			<p class="muted small">
				It will return to <strong>{data.returnsTo}</strong>. You can disconnect it at any time under
				Apps → MCP.
			</p>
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
				{#each Object.entries(data.params ?? {}) as [name, value] (name)}
					<input type="hidden" {name} {value} />
				{/each}
				<Button type="submit" name="decision" value="deny" disabled={submitting}>Cancel</Button>
				<Button type="submit" name="decision" value="allow" disabled={submitting} variant="default">
					Allow
				</Button>
			</form>
		{/if}
	</div>
</main>

<style>
	.consent {
		min-height: 100svh;
		display: grid;
		place-content: center;
		padding: 2rem var(--gutter);
	}

	.card {
		width: min(100vw - 2rem, 480px);
		padding: clamp(2rem, 6vw, 3rem);
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--bg-elevated);
	}

	h1 {
		margin-top: 0.85rem;
		font-size: 2.2rem;
		overflow-wrap: anywhere;
	}

	.muted {
		margin-top: 0.85rem;
		font-size: 0.92rem;
	}

	.small {
		font-size: 0.85rem;
	}

	form {
		display: flex;
		justify-content: flex-end;
		gap: 0.75rem;
		margin-top: 2rem;
	}
</style>
