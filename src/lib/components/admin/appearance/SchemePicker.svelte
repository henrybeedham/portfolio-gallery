<script lang="ts">
	import Swatch from './Swatch.svelte';
	import { Segmented } from '#lib/components/ui/segmented/index.js';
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
	const segments = choices.map((choice) => ({ value: choice.id, label: choice.label }));
</script>

{#if compact}
	<!-- '' (follow the other scheme) can't be a segment's value, so it's "inherit" here. -->
	<Segmented
		options={[...(inherit ? [{ value: 'inherit' as const, label: inherit }] : []), ...segments]}
		bind:value={
			() => (value === '' ? 'inherit' : value),
			(next) => {
				value = next === 'inherit' ? '' : next;
				onchange?.(value);
			}
		}
		label="Colour scheme"
	/>
	<input type="hidden" {name} {value} />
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
	.cards input {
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

	.card:has(input:focus-visible) {
		outline: 1px solid var(--highlight, var(--text));
		outline-offset: 3px;
	}

	.card-label {
		text-align: center;
		font-size: 0.82rem;
	}
</style>
