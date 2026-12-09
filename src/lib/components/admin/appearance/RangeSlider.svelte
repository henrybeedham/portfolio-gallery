<script lang="ts">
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

	// The drag position, so the filled part of the track follows the thumb before saving.
	let dragging = $state<number | null>(null);
	const current = $derived(dragging ?? value);
	const fill = $derived(((current - min) / (max - min)) * 100);
</script>

<!--
	A slider in the content layer, so it's solid at rest and takes on a Liquid Glass lens only while
	it's being dragged (materials.md › Liquid Glass).
-->
<input
	class="range"
	type="range"
	{min}
	{max}
	{step}
	{value}
	aria-label={label}
	style:--fill="{fill}%"
	oninput={(e) => {
		dragging = Number(e.currentTarget.value);
		oninput?.(dragging);
	}}
	onchange={(e) => {
		const next = Number(e.currentTarget.value);
		dragging = null;
		onchange?.(next);
	}}
/>

<style>
	.range {
		--track: 6px;
		--thumb-w: 34px;
		--thumb-h: 22px;
		--on: var(--highlight, var(--text));
		appearance: none;
		-webkit-appearance: none;
		flex: 1;
		width: 100%;
		/* A 44px target around a thin track. */
		height: 44px;
		margin: 0;
		background: transparent;
		cursor: pointer;
	}

	.range::-webkit-slider-runnable-track {
		height: var(--track);
		border-radius: var(--track);
		background: linear-gradient(
			to right,
			var(--on) var(--fill),
			color-mix(in srgb, var(--text) 14%, transparent) var(--fill)
		);
	}

	.range::-moz-range-track {
		height: var(--track);
		border-radius: var(--track);
		background: color-mix(in srgb, var(--text) 14%, transparent);
	}

	.range::-moz-range-progress {
		height: var(--track);
		border-radius: var(--track);
		background: var(--on);
	}

	.range::-webkit-slider-thumb {
		-webkit-appearance: none;
		width: var(--thumb-w);
		height: var(--thumb-h);
		margin-top: calc((var(--track) - var(--thumb-h)) / 2);
		border: 0;
		border-radius: var(--thumb-h);
		background: #fff;
		box-shadow:
			0 0 0 0.5px rgba(0, 0, 0, 0.12),
			0 2px 6px rgba(0, 0, 0, 0.18);
		transition:
			transform 0.35s var(--ease),
			background-color 0.35s var(--ease),
			box-shadow 0.35s var(--ease);
	}

	.range::-moz-range-thumb {
		width: var(--thumb-w);
		height: var(--thumb-h);
		border: 0;
		border-radius: var(--thumb-h);
		background: #fff;
		box-shadow:
			0 0 0 0.5px rgba(0, 0, 0, 0.12),
			0 2px 6px rgba(0, 0, 0, 0.18);
		transition:
			transform 0.35s var(--ease),
			background-color 0.35s var(--ease);
	}

	/* While dragged, the thumb swells into a clear lens with a bright rim. */
	.range:active::-webkit-slider-thumb {
		transform: scale(1.35);
		background: rgba(255, 255, 255, 0.28);
		box-shadow:
			inset 0 0 0 1px rgba(255, 255, 255, 0.85),
			inset 0 1px 2px rgba(255, 255, 255, 0.9),
			0 4px 14px rgba(0, 0, 0, 0.22);
	}

	.range:active::-moz-range-thumb {
		transform: scale(1.35);
		background: rgba(255, 255, 255, 0.28);
		box-shadow:
			inset 0 0 0 1px rgba(255, 255, 255, 0.85),
			0 4px 14px rgba(0, 0, 0, 0.22);
	}

	.range:focus-visible {
		outline: none;
	}

	.range:focus-visible::-webkit-slider-thumb {
		outline: 2px solid var(--on);
		outline-offset: 2px;
	}

	.range:focus-visible::-moz-range-thumb {
		outline: 2px solid var(--on);
		outline-offset: 2px;
	}

	@media (prefers-reduced-transparency: reduce), (prefers-contrast: more) {
		.range:active::-webkit-slider-thumb {
			background: #fff;
		}

		.range:active::-moz-range-thumb {
			background: #fff;
		}
	}
</style>
