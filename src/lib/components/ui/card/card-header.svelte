<script lang="ts">
	import { cn, type WithElementRef } from '#lib/cn.js';
	import type { HTMLAttributes } from 'svelte/elements';

	let {
		ref = $bindable(null),
		class: className,
		children,
		...restProps
	}: WithElementRef<HTMLAttributes<HTMLDivElement>> = $props();
</script>

<div
	bind:this={ref}
	data-slot="card-header"
	class={cn(
		'border-b *:[h2]:text-2xl',
		'group-data-[variant=form]/card:grid group-data-[variant=form]/card:gap-[0.35rem] group-data-[variant=form]/card:pb-4',
		'group-data-[variant=panel]/card:flex group-data-[variant=panel]/card:flex-wrap group-data-[variant=panel]/card:items-center group-data-[variant=panel]/card:justify-between group-data-[variant=panel]/card:gap-x-4 group-data-[variant=panel]/card:gap-y-3 group-data-[variant=panel]/card:px-6 group-data-[variant=panel]/card:py-[1.1rem]',
		className
	)}
	{...restProps}
>
	{@render children?.()}
</div>
