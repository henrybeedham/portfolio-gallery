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
	{@const checked = value === id}
	<!-- The label's parts sit in the card's grid, so the name and the actions share a row. -->
	<div
		class={[
			'relative grid grid-cols-[minmax(0,1fr)_auto] items-center rounded-md border transition-[border-color] duration-200 ease-editorial has-focus-visible:outline-1 has-focus-visible:outline-offset-3 has-focus-visible:outline-highlight',
			compact ? 'gap-2 p-2' : 'gap-x-2 gap-y-3 p-3',
			checked ? 'border-highlight outline-1 outline-highlight' : 'hover:border-border-strong'
		]}
	>
		<label class="contents cursor-pointer" title={theme?.description}>
			<input
				class="pointer-events-none absolute opacity-0"
				type="radio"
				{name}
				value={id}
				bind:group={value}
				onchange={() => onchange?.(id)}
			/>
			{#if theme}
				<span class="col-span-full grid cursor-pointer grid-cols-[1fr_1fr] gap-[0.4rem]">
					{@render side(theme.swatch.light, checked && scheme !== 'dark')}
					{@render side(theme.swatch.dark, checked && scheme !== 'light')}
				</span>
			{/if}
			<span
				class={[
					'flex min-w-0 cursor-pointer items-center gap-2',
					compact ? 'min-h-[1.6rem] text-[0.8rem]' : 'min-h-9 text-[0.86rem]'
				]}
			>
				{#if !id}<Link size={14} strokeWidth={1.5} />{/if}
				<!-- The whole name, wrapping onto a second line if it must. -->
				<span class="min-w-0 leading-[1.3] wrap-anywhere">{title}</span>
			</span>
		</label>
		{#if theme && id && actions}
			<div class="-mr-[0.35rem] flex self-center">{@render actions(theme)}</div>
		{/if}
	</div>
{/snippet}

<!-- A short rule under the side (or sides) in use. -->
{#snippet side(swatch: ThemeSummary['swatch']['light'], on: boolean)}
	<span
		class={[
			"grid gap-1 after:h-0.5 after:w-[24%] after:justify-self-center after:rounded-[1px] after:transition-[background-color] after:duration-300 after:ease-editorial after:content-['']",
			on ? 'after:bg-highlight' : 'after:bg-transparent'
		]}
	>
		<Swatch {swatch} small />
	</span>
{/snippet}

<div
	class={[
		'grid',
		compact
			? 'grid-cols-[repeat(auto-fill,minmax(min(100%,150px),1fr))] gap-[0.6rem]'
			: 'grid-cols-[repeat(auto-fill,minmax(min(100%,220px),1fr))] gap-4'
	]}
	role="radiogroup"
>
	{#if inherit}
		{@render card('', inherit.theme, inherit.label)}
	{/if}
	{#each themes as theme (theme.id)}
		{@render card(theme.id, theme, theme.name)}
	{/each}
</div>
