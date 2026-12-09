<script lang="ts">
	import { cn, type WithElementRef } from "#lib/cn.js";
	import type { HTMLThAttributes } from "svelte/elements";

	let {
		ref = $bindable(null),
		class: className,
		children,
		...restProps
	}: WithElementRef<HTMLThAttributes> = $props();
</script>

<th bind:this={ref} data-slot="table-head" class={cn("label-caps px-4 py-[0.85rem] text-left align-middle whitespace-nowrap text-subtle [&:has([role=checkbox])]:pr-0", className)} {...restProps}>
	{@render children?.()}
</th>
