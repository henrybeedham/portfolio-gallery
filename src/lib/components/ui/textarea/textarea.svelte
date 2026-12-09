<script lang="ts">
	import { cn, type WithElementRef, type WithoutChildren } from '#lib/cn.js';
	import type { HTMLTextareaAttributes } from 'svelte/elements';

	let {
		ref = $bindable(null),
		value = $bindable(),
		class: className,
		'data-slot': dataSlot = 'textarea',
		...restProps
	}: WithoutChildren<WithElementRef<HTMLTextareaAttributes>> = $props();
</script>

<textarea
	bind:this={ref}
	data-slot={dataSlot}
	class={cn(
		'flex min-h-11 min-h-[120px] w-full min-w-0 resize-y rounded-md border border-border bg-elevated px-[0.85rem] py-[0.65rem] text-[0.95rem] leading-[1.6] text-foreground transition-colors duration-200 ease-editorial outline-none placeholder:text-subtle hover:border-border-strong focus:border-foreground focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive',
		className
	)}
	bind:value
	{...restProps}></textarea>
