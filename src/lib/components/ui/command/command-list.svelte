<script lang="ts">
	import { Command as CommandPrimitive } from 'bits-ui';
	import { cn } from '#lib/cn.js';

	let {
		ref = $bindable(null),
		class: className,
		...restProps
	}: CommandPrimitive.ListProps = $props();
</script>

<CommandPrimitive.List
	bind:ref
	data-slot="command-list"
	class={cn(
		'max-h-[min(60vh,420px)] scroll-py-1.5 overflow-x-hidden overflow-y-auto p-1.5 outline-none',
		className
	)}
	{...restProps}
/>
