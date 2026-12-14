<script lang="ts">
	import '../app.css';
	import { onMount, untrack } from 'svelte';
	import { readAdminHint } from '#lib/admin-hint.svelte.js';
	import { pageStart } from '#lib/load-failures.js';
	import { navigating, page } from '$app/state';
	import type { LayoutProps } from './$types';

	let { children, data }: LayoutProps = $props();

	// The site's appearance, the admin's in the admin area, or an album's own theme on its pages.
	const theme = $derived(page.data.theme ?? data.theme);
	// Theme colours are checked against a strict pattern and font names are reduced to letters,
	// numbers and spaces (themes.ts, fonts.ts), so nothing in the CSS can close the element.
	const style = $derived(`<style id="appearance">${theme.css}</style>`);

	// A page keeps the Content Security Policy it was loaded with, however it navigates after.
	// Signing in, finishing setup or switching storage changes which storage origins it may reach
	// (the uploader's Blob or bucket address is only allowed for the admin), so reload to get the
	// new policy rather than have uploads refused.
	const loadedWith = untrack(() => data.storageCsp);
	onMount(readAdminHint);
	onMount(() => {
		pageStart.done = true;
	});
	$effect(() => {
		if (data.storageCsp !== loadedWith) location.reload();
	});
</script>

<svelte:head>
	{#each theme.fonts as font (font)}
		<link rel="preload" href={font} as="font" type="font/woff2" crossorigin="anonymous" />
	{/each}
	<!-- eslint-disable-next-line svelte/no-at-html-tags -->
	{@html style}
	{#if theme.scheme === 'system'}
		<meta name="theme-color" media="(prefers-color-scheme: light)" content={theme.color.light} />
		<meta name="theme-color" media="(prefers-color-scheme: dark)" content={theme.color.dark} />
	{:else}
		<meta name="theme-color" content={theme.color[theme.scheme]} />
	{/if}
	<link rel="icon" href={theme.icons.favicon} type="image/svg+xml" />
	<link rel="apple-touch-icon" href={theme.icons.touch} />
</svelte:head>

{#if navigating.to}
	<div
		class="fixed top-0 left-0 z-200 h-0.5 w-full origin-left [transform:scaleX(0)] animate-nav-progress bg-foreground"
		aria-hidden="true"
	></div>
{/if}

{@render children()}
