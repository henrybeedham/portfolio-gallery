<script lang="ts">
	import Swatch from './Swatch.svelte';
	import type { Scheme, ThemeSummary } from '#lib/types.js';

	interface Props {
		name: string;
		value?: Scheme | '';
		/** The theme the choices are drawn in. */
		theme: ThemeSummary | undefined;
		/** Adds a first choice, '', that follows another scheme, such as the site's. */
		inherit?: string;
		/** Buttons instead of drawn cards, for dense forms. */
		compact?: boolean;
		onchange?: (value: Scheme | '') => void;
	}

	let {
		name,
		value = $bindable('system'),
		theme,
		inherit,
		compact = false,
		onchange
	}: Props = $props();

	const choices: { id: Scheme; label: string }[] = [
		{ id: 'system', label: 'System' },
		{ id: 'light', label: 'Light' },
		{ id: 'dark', label: 'Dark' }
	];
</script>

{#if compact}
	<div class="segmented" role="radiogroup">
		{#if inherit}
			<label class:checked={value === ''}>
				<input type="radio" {name} value="" bind:group={value} onchange={() => onchange?.('')} />
				{inherit}
			</label>
		{/if}
		{#each choices as choice (choice.id)}
			<label class:checked={value === choice.id}>
				<input
					type="radio"
					{name}
					value={choice.id}
					bind:group={value}
					onchange={() => onchange?.(choice.id)}
				/>
				{choice.label}
			</label>
		{/each}
	</div>
{:else}
	<div class="cards" role="radiogroup">
		{#each choices as choice (choice.id)}
			<label class="card" class:checked={value === choice.id}>
				<input
					type="radio"
					{name}
					value={choice.id}
					bind:group={value}
					onchange={() => onchange?.(choice.id)}
				/>
				{#if theme}
					{#if choice.id === 'system'}
						<Swatch swatch={theme.swatch.light} dark={theme.swatch.dark} />
					{:else}
						<Swatch swatch={theme.swatch[choice.id]} />
					{/if}
				{/if}
				<span class="card-label">{choice.label}</span>
			</label>
		{/each}
	</div>
{/if}

<style>
	input {
		position: absolute;
		opacity: 0;
		pointer-events: none;
	}

	.cards {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 0.75rem;
	}

	@media (max-width: 520px) {
		.cards {
			gap: 0.5rem;
		}
	}

	.card {
		position: relative;
		display: grid;
		gap: 0.6rem;
		padding: 0.6rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		cursor: pointer;
		transition: border-color 0.2s var(--ease);
	}

	.card:hover {
		border-color: var(--border-strong);
	}

	.card.checked {
		border-color: var(--highlight, var(--text));
		outline: 1px solid var(--highlight, var(--text));
	}

	.card:has(input:focus-visible),
	.segmented label:has(input:focus-visible) {
		outline: 1px solid var(--highlight, var(--text));
		outline-offset: 3px;
	}

	.card-label {
		text-align: center;
		font-size: 0.82rem;
	}

	.segmented {
		display: inline-flex;
		flex-wrap: wrap;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		overflow: hidden;
	}

	.segmented label {
		position: relative;
		padding: 0.5rem 0.9rem;
		font-size: 0.66rem;
		font-weight: 500;
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: var(--text-muted);
		cursor: pointer;
		transition:
			background 0.2s var(--ease),
			color 0.2s var(--ease);
	}

	.segmented label + label {
		border-left: 1px solid var(--border-strong);
	}

	.segmented label:hover {
		color: var(--text);
	}

	.segmented label.checked {
		background: var(--accent);
		color: var(--accent-text);
	}
</style>
