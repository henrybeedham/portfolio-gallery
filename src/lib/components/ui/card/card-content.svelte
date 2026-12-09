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
	data-slot="card-content"
	class={cn('grid gap-5 px-6 pt-5 pb-6', className)}
	{...restProps}
>
	{@render children?.()}
</div>
