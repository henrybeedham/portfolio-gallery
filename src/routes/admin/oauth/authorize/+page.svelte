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

<main class="grid min-h-svh place-content-center px-(--gutter) py-8">
	<div
		class="fade-up w-[min(100vw-2rem,480px)] rounded-md border bg-card p-[clamp(2rem,6vw,3rem)] [&_h1]:mt-[0.85rem] [&_h1]:text-[2.2rem] [&_h1]:wrap-anywhere"
	>
		<p class="eyebrow">{data.settings.siteTitle}</p>
		{#if form?.location}
			<h1>Returning to the app</h1>
			<p class="muted mt-[0.85rem] text-[0.92rem]">
				If nothing happens, <a href={form.location}>continue to the app</a>.
			</p>
		{:else if problem}
			<h1>Can’t connect</h1>
			<Alert.Root role="alert" variant="destructive" class="mt-6">{problem}</Alert.Root>
		{:else}
			{#if data.kind === 'app'}
				<h1>Sign in to the app?</h1>
				<p class="muted mt-[0.85rem] text-[0.92rem]">
					The Gallery app on this {data.device} will have full access to the site, as you do here: it
					can change and delete anything, including photos, backups and settings.
				</p>
				<p class="muted mt-[0.85rem] text-[0.85rem]">
					Only continue if you started this from the app. You can sign it out at any time under Apps
					→ iPhone App.
				</p>
			{:else}
				<h1>Connect {data.app}?</h1>
				<p class="muted mt-[0.85rem] text-[0.92rem]">
					{data.app} wants to use this site through MCP. Once connected, it can read and change your galleries,
					sections, jobs, invoices and enquiries, and see your analytics, as you can here. It can’t delete
					anything.
				</p>
				<p class="muted mt-[0.85rem] text-[0.85rem]">
					It will return to <strong>{data.returnsTo}</strong>. You can disconnect it at any time
					under Apps → MCP.
				</p>
			{/if}
			<form
				class="mt-8 flex justify-end gap-3"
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
