<script lang="ts">
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import { formatColor, parseColor, toHex } from '#lib/color.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';

	interface Props {
		id: string;
		label: string;
		/** The colour set here, or '' to use `fallback`. */
		value: string;
		/** What the colour is when nothing is set: derived from the seeds. */
		fallback?: string;
		/** Shows a button that clears the value, going back to the fallback. */
		resettable?: boolean;
		onchange: (value: string) => void;
	}

	let { id, label, value, fallback = '', resettable = false, onchange }: Props = $props();

	const shown = $derived(value || fallback);
	const valid = $derived(!value || parseColor(value) !== null);

	/** The picker only knows #rrggbb, so a translucent colour keeps its transparency. */
	function picked(hex: string) {
		const alpha = parseColor(shown)?.a ?? 1;
		const rgb = parseColor(hex);
		if (!rgb) return;
		onchange(formatColor({ ...rgb, a: alpha }));
	}
</script>

<div class="color-field" class:invalid={!valid}>
	<label
		class="swatch"
		style:--c={valid ? shown : 'transparent'}
		title="Pick {label.toLowerCase()}"
	>
		<input type="color" value={toHex(shown)} oninput={(e) => picked(e.currentTarget.value)} />
		<span class="visually-hidden">Pick {label}</span>
	</label>
	<label class="name" for={id}>{label}</label>
	<Input
		{id}
		{value}
		placeholder={fallback}
		spellcheck="false"
		autocomplete="off"
		onchange={(e) => onchange(e.currentTarget.value.trim())}
		class="code"
	/>
	{#if resettable}
		<Button
			type="button"
			onclick={() => onchange('')}
			title="Use the derived colour"
			aria-label="Reset {label}"
			variant="ghost"
			size="icon"
			class={[{ hidden: !value }]}
		>
			<RotateCcw size={14} strokeWidth={1.5} />
		</Button>
	{/if}
</div>

<style>
	.color-field {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) minmax(0, 11.5rem) auto;
		align-items: center;
		gap: 0.75rem;
	}

	.swatch {
		position: relative;
		width: 30px;
		height: 30px;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		/* A checkerboard under the colour, so transparency shows. */
		background:
			linear-gradient(var(--c), var(--c)),
			repeating-conic-gradient(var(--surface-strong) 0% 25%, var(--bg-elevated) 0% 50%) 50% / 10px
				10px;
		cursor: pointer;
		overflow: hidden;
	}

	.swatch input {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		opacity: 0;
		cursor: pointer;
	}

	.name {
		font-size: 0.86rem;
		color: var(--text-muted);
	}

	.code {
		min-height: 34px;
		padding: 0.35rem 0.6rem;
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		font-size: 0.78rem;
	}

	.invalid .code {
		border-color: var(--danger);
	}

	.hidden {
		visibility: hidden;
	}

	@media (max-width: 480px) {
		.color-field {
			grid-template-columns: auto minmax(0, 1fr) auto;
		}

		.code {
			grid-column: 2 / -1;
			grid-row: 2;
		}
	}
</style>
