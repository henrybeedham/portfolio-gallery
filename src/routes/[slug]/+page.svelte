<script lang="ts">
	import { page } from '$app/state';
	import AlbumView from '#lib/components/AlbumView.svelte';
	import PasswordGate from '#lib/components/PasswordGate.svelte';
	import ExpiredNotice from '#lib/components/ExpiredNotice.svelte';
	import { mediaPath, mediaUrl } from '#lib/utils.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const settings = $derived(data.settings);
	const album = $derived(data.album);
	const shareImage = $derived(data.shareImage);
	const description = $derived(
		data.summary || `Photos from ${album.title} by ${settings.siteTitle}.`
	);
	// The medium variant fits inside 2048 × 2048.
	const shareScale = $derived(
		shareImage?.w && shareImage.h ? Math.min(1, 2048 / Math.max(shareImage.w, shareImage.h)) : 0
	);
</script>

<svelte:head>
	<title>{album.title} — {settings.siteTitle}</title>
	<meta property="og:title" content={album.title} />
	<meta property="og:site_name" content={settings.siteTitle} />
	<meta property="og:type" content="website" />
	<meta property="og:url" content="{data.origin}/{album.slug}" />
	{#if shareImage}
		<meta property="og:image" content="{data.origin}{mediaPath(shareImage, 'medium')}" />
		{#if shareScale}
			<meta property="og:image:width" content={String(Math.round(shareImage.w * shareScale))} />
			<meta property="og:image:height" content={String(Math.round(shareImage.h * shareScale))} />
		{/if}
		<meta name="twitter:card" content="summary_large_image" />
		<meta name="twitter:image" content="{data.origin}{mediaPath(shareImage, 'medium')}" />
	{/if}
	<!-- Link-only albums still get a description, for link previews. -->
	<meta name="description" content={description} />
	<meta property="og:description" content={description} />
	{#if data.indexable}
		<link rel="canonical" href="{data.origin}/{album.slug}" />
	{:else}
		<meta name="robots" content="noindex" />
	{/if}
</svelte:head>

{#if data.status === 'locked'}
	<PasswordGate
		title={album.title}
		siteTitle={settings.siteTitle}
		error={form?.error ?? null}
		next={page.url.pathname + page.url.search}
	/>
{:else if data.status === 'expired'}
	<ExpiredNotice title={album.title} expiresAt={album.expiresAt} contact={data.contact} />
{:else}
	<div class="relative isolate min-h-svh">
		{#if data.background}
			<!-- Blurred to a wash of colour, so the smallest thumbnail does, after everything else. -->
			<div
				class="pointer-events-none fixed inset-0 -z-1 overflow-hidden after:absolute after:inset-0 after:bg-[color-mix(in_srgb,var(--bg)_78%,transparent)] after:content-['']"
				aria-hidden="true"
			>
				<img
					class="size-full scale-125 object-cover opacity-60 blur-[56px] saturate-[1.15]"
					src={mediaUrl(data.background, 'tiny')}
					alt=""
					fetchpriority="low"
					decoding="async"
				/>
			</div>
		{/if}

		{#key album.id}
			<AlbumView {data} />
		{/key}
	</div>
{/if}
