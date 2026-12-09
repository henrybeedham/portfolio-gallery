<script lang="ts">
	import { DropdownMenu as DropdownMenuPrimitive } from 'bits-ui';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import { cn } from '#lib/cn.js';

	let {
		ref = $bindable(null),
		class: className,
		inset,
		children,
		...restProps
	}: DropdownMenuPrimitive.SubTriggerProps & {
		inset?: boolean;
	} = $props();
</script>

<DropdownMenuPrimitive.SubTrigger
	bind:ref
	data-slot="dropdown-menu-sub-trigger"
	data-inset={inset}
	class={cn(
		"relative flex min-h-[38px] w-full cursor-pointer items-center gap-[0.65rem] rounded-md px-[0.7rem] py-[0.45rem] text-left text-[0.88rem] text-foreground no-underline outline-hidden select-none focus:bg-foreground/9 data-highlighted:bg-foreground/9 data-inset:pl-8 data-open:bg-foreground/9 data-disabled:pointer-events-none data-disabled:opacity-45 coarse:min-h-11 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg]:text-muted-foreground [&_svg:not([class*='size-'])]:size-[15px]",
		className
	)}
	{...restProps}
>
	{@render children?.()}
	<ChevronRightIcon class="ml-auto" strokeWidth={1.5} />
</DropdownMenuPrimitive.SubTrigger>
