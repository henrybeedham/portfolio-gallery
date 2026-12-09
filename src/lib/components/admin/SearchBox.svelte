<!--
	A search field for admin lists. The text is mirrored into the URL as ?q= (without a navigation),
	so reloading, sharing or coming back from a detail page keeps the search.
-->
<script lang="ts">
	import { replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import Search from '@lucide/svelte/icons/search';
	import X from '@lucide/svelte/icons/x';
	import * as InputGroup from '#lib/components/ui/input-group/index.js';

	let {
		value = $bindable(''),
		label,
		placeholder = 'Search'
	}: { value?: string; label: string; placeholder?: string } = $props();

	let input = $state<HTMLInputElement | null>(null);
	let timer: ReturnType<typeof setTimeout> | undefined;

	function sync() {
		clearTimeout(timer);
		timer = setTimeout(() => {
			const url = new URL(page.url.href);
			if (value.trim()) url.searchParams.set('q', value.trim());
			else url.searchParams.delete('q');
			if (url.search !== page.url.search) replaceState(url, page.state);
		}, 250);
	}

	function clear() {
		value = '';
		sync();
		input?.focus();
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && value) {
			event.preventDefault();
			clear();
		}
	}
</script>

<InputGroup.Root class="min-h-9 w-[min(100%,300px)]">
	<InputGroup.Addon class="text-subtle">
		<Search size={15} strokeWidth={1.5} aria-hidden="true" />
	</InputGroup.Addon>
	<InputGroup.Input
		bind:ref={input}
		bind:value
		oninput={sync}
		{onkeydown}
		type="search"
		aria-label={label}
		{placeholder}
		autocomplete="off"
		spellcheck="false"
		class="min-h-0 py-1.5 text-[0.88rem] [&::-webkit-search-cancel-button]:hidden"
	/>
	{#if value}
		<InputGroup.Addon align="inline-end">
			<InputGroup.Button size="icon-sm" onclick={clear} aria-label="Clear search">
				<X size={14} strokeWidth={1.5} />
			</InputGroup.Button>
		</InputGroup.Addon>
	{/if}
</InputGroup.Root>
