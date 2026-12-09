<script lang="ts">
	import { Tabs as TabsPrimitive } from 'bits-ui';
	import { cn } from '#lib/cn.js';
	import { tabsListVariant } from './tabs-list.svelte';

	let {
		ref = $bindable(null),
		class: className,
		...restProps
	}: TabsPrimitive.TriggerProps = $props();

	const variant = tabsListVariant();
</script>

<TabsPrimitive.Trigger
	bind:ref
	data-slot="tabs-trigger"
	class={cn(
		'relative inline-flex cursor-pointer items-center justify-center gap-2 whitespace-nowrap text-muted-foreground transition-[background-color,color,border-color,box-shadow] duration-250 ease-editorial group-data-vertical/tabs:w-full group-data-vertical/tabs:justify-start hover:text-foreground focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 data-active:text-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*="size-"])]:size-4',
		variant === 'default' &&
			'min-h-8 flex-1 rounded-sm px-[0.85rem] py-[0.3rem] text-[0.8rem] data-active:bg-elevated data-active:shadow-[0_0_0_0.5px_color-mix(in_srgb,var(--text)_14%,transparent),0_1px_3px_color-mix(in_srgb,#000_14%,transparent)]',
		variant === 'line' &&
			'-mb-px border-b-2 border-transparent px-4 py-[0.85rem] text-[0.72rem] font-medium tracking-[0.14em] uppercase data-active:border-foreground',
		className
	)}
	{...restProps}
/>
