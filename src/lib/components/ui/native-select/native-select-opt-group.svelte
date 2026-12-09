<script lang="ts">
	import { cn, type WithElementRef } from '#lib/cn.js';
	import type { HTMLOptgroupAttributes } from 'svelte/elements';

	let {
		ref = $bindable(null),
		class: className,
		children,
		...restProps
	}: WithElementRef<HTMLOptgroupAttributes> = $props();
</script>

<optgroup
	bind:this={ref}
	data-slot="native-select-optgroup"
	class={cn('', className)}
	{...restProps}
>
	{@render children?.()}
</optgroup>
