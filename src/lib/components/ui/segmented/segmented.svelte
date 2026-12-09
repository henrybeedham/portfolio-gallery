<script lang="ts" generics="T extends string">
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';

	interface Option {
		value: T;
		label: string;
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
		<ToggleGroup.Item value={option.value}>{option.label}</ToggleGroup.Item>
	{/each}
</ToggleGroup.Root>
{#if name}<input type="hidden" {name} {value} />{/if}
