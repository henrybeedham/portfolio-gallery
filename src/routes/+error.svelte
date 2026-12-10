<script lang="ts">
	import { page } from '$app/state';
	import { Button } from '#lib/components/ui/button/index.js';
</script>

<svelte:head>
	<title>{page.status === 404 ? 'Not found' : 'Something went wrong'}</title>
</svelte:head>

<main
	class="grid min-h-screen place-content-center justify-items-center gap-5 p-(--gutter) text-center"
>
	<p class="eyebrow">Error {page.status}</p>
	<h1 class="max-w-[18ch] text-[clamp(2rem,5vw,3.25rem)]">
		{page.status === 404 ? 'This page could not be found' : 'Something went wrong'}
	</h1>
	<p class="muted max-w-[46ch]">
		{page.status === 404
			? 'The gallery or photo you were looking for may have moved or is no longer available.'
			: page.error?.message}
	</p>
	{#if page.error?.reference}
		<p class="subtle text-[0.8rem]">Reference {page.error.reference}</p>
	{/if}
	<Button href="/">Return home</Button>
</main>
