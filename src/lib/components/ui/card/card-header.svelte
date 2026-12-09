<script lang="ts">
	import { cn, type WithElementRef } from '#lib/cn.js';
	import type { HTMLAttributes } from 'svelte/elements';
	import { cardVariant } from './card.svelte';

	let {
		ref = $bindable(null),
		class: className,
		children,
		...restProps
	}: WithElementRef<HTMLAttributes<HTMLDivElement>> = $props();

	const variant = cardVariant();
</script>

<div
	bind:this={ref}
	data-slot="card-header"
	class={cn(
		'border-b *:[h2]:text-[1.5rem]',
		variant === 'form' && 'grid gap-[0.35rem] pb-4',
		variant === 'panel' &&
			'flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-6 py-[1.1rem]',
		className
	)}
	{...restProps}
>
	{@render children?.()}
</div>
