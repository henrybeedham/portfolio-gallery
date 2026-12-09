<script lang="ts">
	import { Checkbox as CheckboxPrimitive } from 'bits-ui';
	import CheckIcon from '@lucide/svelte/icons/check';
	import MinusIcon from '@lucide/svelte/icons/minus';
	import { cn, type WithoutChildrenOrChild } from '#lib/cn.js';

	let {
		ref = $bindable(null),
		checked = $bindable(false),
		indeterminate = $bindable(false),
		class: className,
		...restProps
	}: WithoutChildrenOrChild<CheckboxPrimitive.RootProps> = $props();
</script>

<CheckboxPrimitive.Root
	bind:ref
	data-slot="checkbox"
	class={cn(
		'peer relative flex size-[18px] shrink-0 items-center justify-center rounded-sm border border-border-strong bg-transparent text-background transition-colors duration-150 ease-editorial outline-none after:absolute after:-inset-2 disabled:cursor-not-allowed disabled:opacity-50 data-checked:border-highlight data-checked:bg-highlight enabled-hover:border-foreground',
		className
	)}
	bind:checked
	bind:indeterminate
	{...restProps}
>
	{#snippet children({ checked, indeterminate })}
		<div
			data-slot="checkbox-indicator"
			class="grid place-content-center text-current transition-none [&>svg]:size-3.5"
		>
			{#if checked}
				<CheckIcon strokeWidth={2} />
			{:else if indeterminate}
				<MinusIcon strokeWidth={1.5} />
			{/if}
		</div>
	{/snippet}
</CheckboxPrimitive.Root>
