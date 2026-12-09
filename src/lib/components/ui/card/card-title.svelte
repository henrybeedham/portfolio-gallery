<script lang="ts">
	import { cn, type WithElementRef } from "#lib/cn.js";
	import type { HTMLAttributes } from "svelte/elements";

	let {
		ref = $bindable(null),
		class: className,
		children,
		...restProps
	}: WithElementRef<HTMLAttributes<HTMLDivElement>> = $props();
</script>

<div
	bind:this={ref}
	data-slot="card-title"
	class={cn("font-serif text-2xl leading-tight font-normal", className)}
	{...restProps}
>
	{@render children?.()}
</div>
