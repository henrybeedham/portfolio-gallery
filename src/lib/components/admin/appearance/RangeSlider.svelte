<script lang="ts">
	import { Slider } from '#lib/components/ui/slider/index.js';

	interface Props {
		value: number;
		min: number;
		max: number;
		step?: number;
		label: string;
		/** While dragging. */
		oninput?: (value: number) => void;
		/** When let go. */
		onchange?: (value: number) => void;
	}

	let { value, min, max, step = 1, label, oninput, onchange }: Props = $props();

	// The drag position, so the thumb follows the pointer before the new value is saved.
	let dragging = $state<number | null>(null);
</script>

<!--
	A slider in the content layer (components/ui/slider), so it's solid at rest and takes on a Liquid
	Glass lens only while it's being dragged (materials.md › Liquid Glass).
-->
<Slider
	type="single"
	{min}
	{max}
	{step}
	bind:value={
		() => dragging ?? value,
		(next) => {
			dragging = next;
			oninput?.(next);
		}
	}
	onValueCommit={(next) => {
		dragging = null;
		onchange?.(next);
	}}
	aria-label={label}
	class="flex-1"
/>
