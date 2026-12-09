<script lang="ts">
	import { cn, type WithElementRef } from '#lib/cn.js';
	import type { HTMLAttributes } from 'svelte/elements';

	let {
		ref = $bindable(null),
		class: className,
		variant = 'legend',
		children,
		...restProps
	}: WithElementRef<HTMLAttributes<HTMLLegendElement>> & {
		variant?: 'legend' | 'label';
	} = $props();
</script>

<legend
	bind:this={ref}
	data-slot="field-legend"
	data-variant={variant}
	class={cn(
		'mb-1.5 font-serif text-xl data-[variant=label]:font-sans data-[variant=label]:label-caps data-[variant=label]:text-muted-foreground',
		className
	)}
	{...restProps}
>
	{@render children?.()}
</legend>
