<script lang="ts">
	import { Popover as PopoverPrimitive } from 'bits-ui';
	import { cn, type WithoutChildrenOrChild } from '#lib/cn.js';
	import PopoverPortal from './popover-portal.svelte';
	import type { ComponentProps } from 'svelte';

	let {
		ref = $bindable(null),
		class: className,
		sideOffset = 4,
		align = 'center',
		portalProps,
		...restProps
	}: PopoverPrimitive.ContentProps & {
		portalProps?: WithoutChildrenOrChild<ComponentProps<typeof PopoverPortal>>;
	} = $props();
</script>

<PopoverPortal {...portalProps}>
	<PopoverPrimitive.Content
		bind:ref
		data-slot="popover-content"
		{sideOffset}
		{align}
		class={cn(
			'z-50 flex w-72 origin-(--bits-popover-content-transform-origin) flex-col gap-3 rounded-[calc(var(--radius)+5px)] border border-[var(--glass-edge)] bg-[var(--glass-menu)] p-4 text-sm text-popover-foreground shadow-[var(--glass-shine),var(--float-shadow)] outline-hidden backdrop-blur-[24px] backdrop-saturate-150 duration-200 ease-editorial data-open:animate-in data-open:fade-in-0 data-open:zoom-in-[0.97] data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-[0.97]',
			className
		)}
		{...restProps}
	/>
</PopoverPortal>
