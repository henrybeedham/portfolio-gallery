<script lang="ts">
	import { Switch as SwitchPrimitive } from 'bits-ui';
	import { cn, type WithoutChildrenOrChild } from '#lib/cn.js';

	let {
		ref = $bindable(null),
		class: className,
		checked = $bindable(false),
		size = 'default',
		...restProps
	}: WithoutChildrenOrChild<SwitchPrimitive.RootProps> & {
		size?: 'sm' | 'default';
	} = $props();
</script>

<SwitchPrimitive.Root
	bind:ref
	bind:checked
	data-slot="switch"
	data-size={size}
	class={cn(
		'peer group/switch relative inline-flex h-[31px] w-[51px] shrink-0 items-center rounded-full bg-foreground/16 p-[2px] transition-colors duration-300 ease-editorial outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-switch contrast-more:shadow-[inset_0_0_0_1px_var(--border-strong)] data-checked:bg-switch data-disabled:pointer-events-none data-disabled:opacity-50',
		className
	)}
	{...restProps}
>
	<SwitchPrimitive.Thumb
		data-slot="switch-thumb"
		class={cn(
			'pointer-events-none block h-[27px] w-[27px] rounded-full bg-white shadow-[0_0_0_0.5px_rgba(0,0,0,0.06),0_3px_8px_rgba(0,0,0,0.15),0_1px_1px_rgba(0,0,0,0.16)] transition-[translate,width] duration-300 ease-editorial group-active/switch:w-[33px] data-checked:translate-x-5 group-active/switch:data-checked:translate-x-[14px]',
			''
		)}
	/>
</SwitchPrimitive.Root>
