<script lang="ts">
	import BackLink from '#lib/components/admin/BackLink.svelte';
	import AlbumForm from '#lib/components/admin/AlbumForm.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head>
	<title>New album — {data.settings.siteTitle}</title>
</svelte:head>

<div class="max-w-[760px]">
	<BackLink list="galleries" label="Galleries" />
	<header class="mt-6 mb-10 [&_a]:text-foreground [&_a]:underline-offset-3">
		<p class="eyebrow">Albums</p>
		<h1 class="mt-2 mb-3 text-page-title">New album</h1>
		<p class="muted">
			Set up the album, then upload photos on the next screen.
			{#if data.job}It will be linked to <a href="/admin/jobs/{data.job.id}">
					{data.job.title}
				</a>.{/if}
		</p>
	</header>

	<AlbumForm
		mode="create"
		initial={data.defaults}
		themes={data.themes}
		siteTheme={data.siteTheme}
		siteScheme={data.siteScheme}
		origin={data.origin}
		error={form?.error ?? null}
		errorField={form?.field ?? null}
	/>
</div>
