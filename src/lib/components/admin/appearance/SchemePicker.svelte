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
	<div class="grid grid-cols-3 gap-3 max-[520px]:gap-2" role="radiogroup">
		{#each choices as choice (choice.id)}
			<label
				class={[
					'relative grid cursor-pointer gap-[0.6rem] rounded-md border p-[0.6rem] transition-[border-color] duration-200 ease-editorial has-focus-visible:outline-1 has-focus-visible:outline-offset-3 has-focus-visible:outline-highlight',
					value === choice.id
						? 'border-highlight outline-1 outline-highlight'
						: 'hover:border-border-strong'
				]}
			>
				<input
					class="pointer-events-none absolute opacity-0"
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
				<span class="text-center text-[0.82rem]">{choice.label}</span>
			</label>
		{/each}
	</div>
{/if}
