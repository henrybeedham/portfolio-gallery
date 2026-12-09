<script lang="ts">
	import { RadioGroup as RadioGroupPrimitive } from "bits-ui";
	import CircleIcon from '@lucide/svelte/icons/circle';
	import { cn, type WithoutChildrenOrChild } from "#lib/cn.js";

	let {
		ref = $bindable(null),
		class: className,
		...restProps
	}: WithoutChildrenOrChild<RadioGroupPrimitive.ItemProps> = $props();
</script>

<RadioGroupPrimitive.Item
	bind:ref
	data-slot="radio-group-item"
	class={cn(
		"group/radio-group-item peer relative flex aspect-square size-[18px] shrink-0 rounded-full border border-border-strong outline-none enabled-hover:border-foreground data-checked:border-highlight data-checked:bg-highlight disabled:cursor-not-allowed disabled:opacity-50 after:absolute after:-inset-2",
		className
	)}
	{...restProps}
>
	{#snippet children({ checked })}
		<div data-slot="radio-group-indicator" class="flex size-4 items-center justify-center">
			{#if checked}
				<CircleIcon class="fill-background bg-background absolute top-1/2 left-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full" strokeWidth={1.5} />
			{/if}
		</div>
	{/snippet}
</RadioGroupPrimitive.Item>
