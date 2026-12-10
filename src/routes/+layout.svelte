<script lang="ts">
	import '../app.css';
	import { navigating, page } from '$app/state';
	import type { LayoutProps } from './$types';

	let { children, data }: LayoutProps = $props();

	// The site's appearance, the admin's in the admin area, or an album's own theme on its pages.
	const theme = $derived(page.data.theme ?? data.theme);
	// Theme colours are checked against a strict pattern and font names are reduced to letters,
	// numbers and spaces (themes.ts, fonts.ts), so nothing in the CSS can close the element.
	const style = $derived(`<style id="appearance">${theme.css}</style>`);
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
