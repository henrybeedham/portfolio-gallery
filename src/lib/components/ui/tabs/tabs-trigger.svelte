<script lang="ts">
	import { Tabs as TabsPrimitive } from "bits-ui";
	import { cn } from "#lib/cn.js";

	let {
		ref = $bindable(null),
		class: className,
		...restProps
	}: TabsPrimitive.TriggerProps = $props();
</script>

<TabsPrimitive.Trigger
	bind:ref
	data-slot="tabs-trigger"
	class={cn(
		"relative inline-flex min-h-8 flex-1 items-center justify-center gap-[0.4rem] rounded-sm px-[0.85rem] py-[0.3rem] text-[0.8rem] whitespace-nowrap text-muted-foreground transition-[background-color,color,box-shadow] duration-250 ease-editorial hover:text-foreground focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 group-data-vertical/tabs:w-full group-data-vertical/tabs:justify-start [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
		"group-data-[variant=line]/tabs-list:bg-transparent",
		"data-active:bg-elevated data-active:text-foreground group-data-[variant=default]/tabs-list:data-active:shadow-[0_0_0_0.5px_color-mix(in_srgb,var(--text)_14%,transparent),0_1px_3px_color-mix(in_srgb,#000_14%,transparent)]",
		"after:absolute after:bg-foreground after:opacity-0 after:transition-opacity group-data-horizontal/tabs:after:inset-x-0 group-data-horizontal/tabs:after:bottom-[-5px] group-data-horizontal/tabs:after:h-px group-data-[variant=line]/tabs-list:data-active:after:opacity-100",
		className
	)}
	{...restProps}
/>
