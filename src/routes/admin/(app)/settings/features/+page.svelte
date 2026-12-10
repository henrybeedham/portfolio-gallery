<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import FeatureToggles from '#lib/components/admin/FeatureToggles.svelte';
	import { feedback } from '#lib/components/admin/feedback.svelte.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	let features = $state(untrack(() => ({ ...data.features })));
	let saving = $state(false);
</script>

<svelte:head>
	<title>Features — {data.settings.siteTitle}</title>
</svelte:head>

<header class="mb-8 max-w-[760px]">
	<p class="eyebrow">Settings</p>
	<h1 class="mt-2 mb-4 text-page-title">Features</h1>
	<p class="muted leading-[1.7]">
		Turn off what you don’t use. A feature that’s off leaves the admin, the site, search, widgets
		and connected apps altogether. Nothing is deleted: turn it back on and everything is as you left
		it.
	</p>
</header>

<form
	class="max-w-[760px]"
	method="POST"
	action="?/save"
	use:enhance={() => {
		saving = true;
		return async ({ result, update }) => {
			// Every page's data changes with this (the sidebar, the dashboard), so reload it all.
			await update({ reset: false, invalidateAll: true });
			saving = false;
			if (result.type === 'success') feedback.toast('Features saved');
			else feedback.toast('Something went wrong', 'error');
		};
	}}
>
	<Card.Root tag="section">
		<FeatureToggles bind:features />
	</Card.Root>
	<div
		class="sticky bottom-0 flex justify-end bg-linear-to-t from-background from-70% to-transparent py-4"
	>
		<Button type="submit" disabled={saving} variant="default">
			{#if saving}<span class="spinner"></span>{/if} Save Features
		</Button>
	</div>
</form>
