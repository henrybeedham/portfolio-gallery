<script lang="ts">
	import { cn, type WithElementRef, type WithoutChildren } from "#lib/cn.js";
	import type { HTMLTextareaAttributes } from "svelte/elements";

	let {
		ref = $bindable(null),
		value = $bindable(),
		class: className,
		"data-slot": dataSlot = "textarea",
		...restProps
	}: WithoutChildren<WithElementRef<HTMLTextareaAttributes>> = $props();
</script>

<textarea
	bind:this={ref}
	data-slot={dataSlot}
	class={cn(
		"w-full min-w-0 min-h-11 rounded-md border border-border bg-elevated px-[0.85rem] py-[0.65rem] text-[0.95rem] text-foreground transition-colors duration-200 ease-editorial outline-none placeholder:text-subtle hover:border-border-strong focus:border-foreground focus-visible:outline-none aria-invalid:border-destructive disabled:cursor-not-allowed disabled:opacity-50 flex min-h-[120px] resize-y leading-[1.6]",
		className
	)}
	bind:value
	{...restProps}></textarea>
