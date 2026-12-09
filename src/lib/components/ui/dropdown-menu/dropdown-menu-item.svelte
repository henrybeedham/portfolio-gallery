<script lang="ts">
	import { DropdownMenu as DropdownMenuPrimitive } from "bits-ui";
	import { cn } from "#lib/cn.js";

	let {
		ref = $bindable(null),
		class: className,
		inset,
		variant = "default",
		...restProps
	}: DropdownMenuPrimitive.ItemProps & {
		inset?: boolean;
		variant?: "default" | "destructive";
	} = $props();
</script>

<DropdownMenuPrimitive.Item
	bind:ref
	data-slot="dropdown-menu-item"
	data-inset={inset}
	data-variant={variant}
	class={cn(
		"relative flex min-h-[38px] w-full cursor-pointer items-center gap-[0.65rem] rounded-md px-[0.7rem] py-[0.45rem] text-left text-[0.88rem] text-foreground no-underline outline-hidden select-none coarse:min-h-11 data-highlighted:bg-foreground/9 focus:bg-foreground/9 data-disabled:pointer-events-none data-disabled:opacity-45 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg]:text-muted-foreground [&_svg:not([class*='size-'])]:size-[15px] data-[variant=destructive]:text-destructive data-[variant=destructive]:[&_svg]:text-destructive data-inset:pl-8 group/dropdown-menu-item",
		className
	)}
	{...restProps}
/>
