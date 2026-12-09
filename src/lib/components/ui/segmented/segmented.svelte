<script lang="ts" generics="T extends string">
	import type { Component } from 'svelte';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';

	interface Option {
		value: T;
		label: string;
		/** A Lucide icon shown instead of the label, which becomes its spoken name and tooltip. */
		icon?: Component<{ size?: number; strokeWidth?: number }>;
	}

	interface Props {
		options: Option[];
		value: T;
		/** Submits the choice with a form, as a hidden input. */
		name?: string;
		/** Spoken name of the group. */
		label?: string;
		/** Lets many segments wrap onto more lines. */
		wrap?: boolean;
		class?: string;
		onchange?: (value: T) => void;
	}

	let {
		options,
		value = $bindable(),
		name,
		label,
		wrap = false,
		class: className,
		onchange
	}: Props = $props();
</script>

<!--
	A segmented control (segmented-controls.md): equal-width segments on a recessed track, the chosen
	one raised. One segment is always chosen, so clicking the chosen one again changes nothing.
-->
<ToggleGroup.Root
	type="single"
	bind:value={
		() => value,
		(next) => {
			if (!next || next === value) return;
			value = next as T;
			onchange?.(value);
		}
	}
	aria-label={label}
	data-wrap={wrap}
	class={className}
>
	{#each options as option (option.value)}
		{#if option.icon}
			<ToggleGroup.Item
				value={option.value}
				aria-label={option.label}
				title={option.label}
				class="px-2.5 coarse:min-h-11 coarse:min-w-11"
			>
				<option.icon size={15} strokeWidth={1.5} />
			</ToggleGroup.Item>
		{:else}
			<ToggleGroup.Item value={option.value}>{option.label}</ToggleGroup.Item>
		{/if}
	{/each}
</ToggleGroup.Root>
{#if name}<input type="hidden" {name} {value} />{/if}
