<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import { Button } from '#lib/components/ui/button/index.js';
	import { listPath, listUrl, type ListName } from './list-memory.js';

	let { list, label }: { list: ListName; label: string } = $props();

	// Rendered without the filter on the server; the remembered one is filled in once mounted.
	let href = $state(untrack(() => listPath(list)));
	onMount(() => {
		href = listUrl(list);
	});
</script>

<Button variant="link" {href}><ArrowLeft size={14} strokeWidth={1.5} /> {label}</Button>
