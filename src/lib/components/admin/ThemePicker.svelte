<script lang="ts">
	import type { Snippet } from 'svelte';
	import Link from '@lucide/svelte/icons/link-2';
	import Swatch from './appearance/Swatch.svelte';
	import type { Scheme, ThemeSummary } from '#lib/types.js';

	interface Props {
		themes: ThemeSummary[];
		name: string;
		value?: string;
		/** Which side is in use, so it can be marked: both for `system`. */
		scheme?: Scheme;
		/** Smaller cards, for pickers inside dense forms. */
		compact?: boolean;
		/**
		 * Adds a first choice with the value '' that follows another theme (like the site's), drawn in
		 * that theme's colours.
		 */
		inherit?: { label: string; theme: ThemeSummary | undefined };
		/** Buttons shown on each card, such as Duplicate and Edit. */
		actions?: Snippet<[ThemeSummary]>;
		onchange?: (value: string) => void;
	}

	let {
		themes,
		name,
		value = $bindable(''),
		scheme = 'system',
		compact = false,
		inherit,
		actions,
		onchange
	}: Props = $props();
</script>

{#snippet card(id: string, theme: ThemeSummary | undefined, title: string)}
	<div class="theme" class:checked={value === id}>
		<label title={theme?.description}>
			<input type="radio" {name} value={id} bind:group={value} onchange={() => onchange?.(id)} />
			{#if theme}
				<span class="pair">
					<span class="side" class:on={scheme !== 'dark'}>
						<Swatch swatch={theme.swatch.light} small />
					</span>
					<span class="side" class:on={scheme !== 'light'}>
						<Swatch swatch={theme.swatch.dark} small />
					</span>
				</span>
			{/if}
			<span class="theme-label">
				{#if !id}<Link size={14} strokeWidth={1.5} />{/if}
				<span class="name">{title}</span>
			</span>
		</label>
		{#if theme && id && actions}
			<div class="actions">{@render actions(theme)}</div>
		{/if}
	</div>
{/snippet}

<div class="themes" class:compact role="radiogroup">
	{#if inherit}
		{@render card('', inherit.theme, inherit.label)}
	{/if}
	{#each themes as theme (theme.id)}
		{@render card(theme.id, theme, theme.name)}
	{/each}
</div>

<style>
	.themes {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 220px), 1fr));
		gap: 1rem;
	}

	.themes.compact {
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 150px), 1fr));
		gap: 0.6rem;
	}

	/* The label's parts sit in the card's grid, so the name and the actions share a row. */
	.theme {
		position: relative;
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		gap: 0.75rem 0.5rem;
		padding: 0.75rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		transition: border-color 0.2s var(--ease);
	}

	.theme:hover {
		border-color: var(--border-strong);
	}

	.theme.checked {
		border-color: var(--highlight, var(--text));
		outline: 1px solid var(--highlight, var(--text));
	}

	.theme:has(input:focus-visible) {
		outline: 1px solid var(--highlight, var(--text));
		outline-offset: 3px;
	}

	label {
		display: contents;
		cursor: pointer;
	}

	.compact.themes .theme {
		gap: 0.5rem;
		padding: 0.5rem;
	}

	input {
		position: absolute;
		opacity: 0;
		pointer-events: none;
	}

	.pair {
		grid-column: 1 / -1;
		cursor: pointer;
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.4rem;
	}

	/* A short rule under the side (or sides) in use. */
	.side {
		display: grid;
		gap: 4px;
	}

	.side::after {
		content: '';
		justify-self: center;
		width: 24%;
		height: 2px;
		border-radius: 1px;
		background: transparent;
		transition: background 0.3s var(--ease);
	}

	.checked .side.on::after {
		background: var(--highlight, var(--text));
	}

	.theme-label {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-width: 0;
		min-height: 2.25rem;
		font-size: 0.86rem;
		cursor: pointer;
	}

	/* The whole name, wrapping onto a second line if it must. */
	.name {
		min-width: 0;
		overflow-wrap: anywhere;
		line-height: 1.3;
	}

	.compact .theme-label {
		min-height: 1.6rem;
		font-size: 0.8rem;
	}

	.actions {
		display: flex;
		align-self: center;
		margin-right: -0.35rem;
	}
</style>
