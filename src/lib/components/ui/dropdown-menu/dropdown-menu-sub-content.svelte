<script lang="ts">
	import { DropdownMenu as DropdownMenuPrimitive } from 'bits-ui';
	import { cn, type WithoutChildrenOrChild } from '#lib/cn.js';
	import DropdownMenuPortal from './dropdown-menu-portal.svelte';
	import type { ComponentProps } from 'svelte';

	let {
		ref = $bindable(null),
		class: className,
		align = 'start',
		alignOffset = -3,
		portalProps,
		...restProps
	}: DropdownMenuPrimitive.SubContentProps & {
		portalProps?: WithoutChildrenOrChild<ComponentProps<typeof DropdownMenuPortal>>;
	} = $props();
</script>

<DropdownMenuPortal {...portalProps}>
	<DropdownMenuPrimitive.SubContent
		bind:ref
		data-slot="dropdown-menu-sub-content"
		{align}
		{alignOffset}
		class={cn(
			'z-50 min-w-[160px] origin-(--bits-dropdown-menu-content-transform-origin) overflow-hidden rounded-[calc(var(--radius)+5px)] border border-[var(--glass-edge)] bg-[var(--glass-menu)] p-[5px] text-popover-foreground shadow-[var(--glass-shine),var(--float-shadow)] backdrop-blur-[24px] backdrop-saturate-150 duration-200 ease-editorial data-open:animate-in data-open:fade-in-0 data-open:zoom-in-[0.97] data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-[0.97]',
			className
		)}
		{...restProps}
	/>
</DropdownMenuPortal>
