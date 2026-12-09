<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import { Toggle } from '#lib/components/ui/toggle/index.js';

	interface Props {
		on: boolean;
		label: string;
		busy?: boolean;
		disabled?: boolean;
		onclick: () => void;
	}

	let { on, label, busy = false, disabled = false, onclick }: Props = $props();
</script>

<!-- A square check for the delivered and paid columns; the page saves the change and reloads. -->
<Toggle
	bind:pressed={() => on, () => onclick()}
	aria-label={label}
	title={label}
	disabled={disabled || busy}
	class="grid size-[26px] min-h-0 place-items-center rounded-sm border border-border-strong p-0 text-background shadow-none! hover:border-foreground hover:text-background disabled:opacity-50 data-[state=on]:border-highlight data-[state=on]:bg-highlight data-[state=on]:text-background"
>
	{#if busy}
		<span class="spinner" style:color={on ? 'var(--bg)' : 'var(--text-muted)'}></span>
	{:else if on}
		<Check size={14} strokeWidth={2} />
	{/if}
</Toggle>
