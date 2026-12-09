<script lang="ts">
	import { Command as CommandPrimitive } from 'bits-ui';
	import * as InputGroup from '#lib/components/ui/input-group/index.js';
	import SearchIcon from '@lucide/svelte/icons/search';
	import { cn } from '#lib/cn.js';

	let {
		ref = $bindable(null),
		class: className,
		value = $bindable(''),
		...restProps
	}: CommandPrimitive.InputProps = $props();
</script>

<div data-slot="command-input-wrapper">
	<InputGroup.Root
		class="min-h-14! rounded-none! border-0! border-b! border-border! bg-transparent! shadow-none! *:data-[slot=input-group-addon]:px-[1.1rem]!"
	>
		<CommandPrimitive.Input
			{value}
			data-slot="command-input"
			class={cn(
				'w-full text-[1.02rem] outline-hidden placeholder:text-subtle disabled:cursor-not-allowed disabled:opacity-50',
				className
			)}
			{...restProps}
		>
			{#snippet child({ props })}
				<InputGroup.Input {...props} bind:value bind:ref />
			{/snippet}
		</CommandPrimitive.Input>
		<InputGroup.Addon class="text-subtle">
			<SearchIcon class="size-[17px] shrink-0" strokeWidth={1.5} />
		</InputGroup.Addon>
		<InputGroup.Addon align="inline-end" class="max-[520px]:hidden">
			<kbd
				class="rounded-sm border border-border-strong px-[0.4rem] py-[0.15rem] font-sans text-[0.6875rem] tracking-[0.08em] text-subtle"
			>
				Esc
			</kbd>
		</InputGroup.Addon>
	</InputGroup.Root>
</div>
