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
	data-slot="alert-dialog-header"
	class={cn('grid gap-3 text-left', className)}
	{...restProps}
>
	{@render children?.()}
</div>
