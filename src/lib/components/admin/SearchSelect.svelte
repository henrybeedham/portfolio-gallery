<!--
	A type-to-filter picker, for lists too long for a plain <select> (linking an album, a job or an
	invoice). Choosing an option calls `onselect` and clears the field.
-->
<script lang="ts" module>
	export interface SearchOption {
		value: string;
		label: string;
		/** A quieter second line, e.g. the date or client. */
		detail?: string;
		/** Extra text to match on that isn't shown. */
		keywords?: string;
	}
</script>

<script lang="ts">
	import Search from '@lucide/svelte/icons/search';
	import { matchesSearch } from '#lib/utils.js';
	import * as InputGroup from '#lib/components/ui/input-group/index.js';

	let {
		options,
		onselect,
		label,
		placeholder = 'Search…',
		disabled = false,
		id
	}: {
		options: SearchOption[];
		onselect: (value: string) => void;
		label: string;
		placeholder?: string;
		disabled?: boolean;
		id?: string;
	} = $props();

	const listId = $props.id();
	let query = $state('');
	let open = $state(false);
	let active = $state(0);
	let list = $state<HTMLUListElement>();

	const matches = $derived(
		options
			.filter((option) => matchesSearch(query, option.label, option.detail, option.keywords))
			.slice(0, 50)
	);

	$effect(() => {
		void query;
		active = 0;
	});

	$effect(() => {
		list?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
	});

	function choose(option: SearchOption) {
		query = '';
		open = false;
		onselect(option.value);
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'ArrowDown') {
			event.preventDefault();
			open = true;
			active = Math.min(active + 1, matches.length - 1);
		} else if (event.key === 'ArrowUp') {
			event.preventDefault();
			active = Math.max(active - 1, 0);
		} else if (event.key === 'Enter' && open && matches[active]) {
			event.preventDefault();
			choose(matches[active]);
		} else if (event.key === 'Escape' && open) {
			event.preventDefault();
			open = false;
		}
	}
</script>

<div class="relative min-w-0 flex-1 text-subtle">
	<InputGroup.Root>
		<InputGroup.Addon class="text-subtle">
			<Search size={15} strokeWidth={1.5} aria-hidden="true" />
		</InputGroup.Addon>
		<InputGroup.Input
			{id}
			type="text"
			role="combobox"
			aria-label={label}
			aria-expanded={open}
			aria-controls={listId}
			aria-autocomplete="list"
			aria-activedescendant={open && matches[active] ? `${listId}-${active}` : undefined}
			autocomplete="off"
			spellcheck="false"
			{placeholder}
			{disabled}
			bind:value={query}
			oninput={() => (open = true)}
			onfocus={() => (open = true)}
			onblur={() => (open = false)}
			{onkeydown}
		/>
	</InputGroup.Root>
	{#if open}
		<ul
			class="absolute top-[calc(100%-1px)] right-0 left-0 z-30 m-0 max-h-[280px] list-none overflow-y-auto rounded-md border border-foreground bg-card py-1 text-foreground"
			role="listbox"
			id={listId}
			bind:this={list}
		>
			{#each matches as option, i (option.value)}
				<li
					id="{listId}-{i}"
					role="option"
					aria-selected={i === active}
					class={[
						'grid cursor-pointer gap-[0.1rem] px-[0.85rem] py-[0.55rem] text-[0.9rem]',
						i === active && 'bg-surface'
					]}
					data-index={i}
					onpointerdown={(event) => {
						// Before the input's blur closes the list.
						event.preventDefault();
						choose(option);
					}}
					onpointermove={() => (active = i)}
				>
					<span>{option.label}</span>
					{#if option.detail}<span class="text-[0.78rem] text-subtle">{option.detail}</span>{/if}
				</li>
			{:else}
				<li
					class="grid px-[0.85rem] py-[0.55rem] text-[0.9rem] text-muted-foreground"
					role="presentation"
				>
					Nothing matches “{query}”.
				</li>
			{/each}
		</ul>
	{/if}
</div>
