<script lang="ts" module>
	import type { Component } from 'svelte';

	export interface MenuItem {
		label: string;
		icon?: Component<{ size?: number; strokeWidth?: number }>;
		/** A link, optionally a download. */
		href?: string;
		download?: string;
		onclick?: () => void;
		danger?: boolean;
		disabled?: boolean;
	}
</script>

<script lang="ts">
	import Ellipsis from '@lucide/svelte/icons/ellipsis';

	interface Props {
		items: MenuItem[];
		/** Spoken name of the button, e.g. “More for Exeter Light”. */
		label: string;
	}

	let { items, label }: Props = $props();

	const id = $props.id();
	let button = $state<HTMLButtonElement>();
	let menu = $state<HTMLDivElement>();

	/**
	 * A pull-down menu (pull-down-buttons.md): the overflow actions behind one “More” button. It's a
	 * native popover, so Escape and clicking elsewhere close it; it opens below the button, or above
	 * it when there's no room.
	 */
	function place(event: ToggleEvent) {
		if (event.newState !== 'open' || !button || !menu) return;
		const anchor = button.getBoundingClientRect();
		const width = menu.offsetWidth;
		const height = menu.offsetHeight;
		const below = anchor.bottom + 6 + height <= window.innerHeight;
		menu.style.top = `${below ? anchor.bottom + 6 : Math.max(8, anchor.top - 6 - height)}px`;
		menu.style.left = `${Math.min(Math.max(8, anchor.right - width), window.innerWidth - width - 8)}px`;
		menu.querySelector<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])')?.focus();
	}

	function close() {
		menu?.hidePopover();
	}

	function keys(event: KeyboardEvent) {
		if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
		event.preventDefault();
		const entries = [...(menu?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
		const at = entries.indexOf(document.activeElement as HTMLElement);
		const next = (at + (event.key === 'ArrowDown' ? 1 : -1) + entries.length) % entries.length;
		entries[next]?.focus();
	}
</script>

<button
	bind:this={button}
	type="button"
	class="ui-icon-btn"
	popovertarget="menu-{id}"
	aria-haspopup="menu"
	aria-label={label}
	title="More"
>
	<Ellipsis size={17} strokeWidth={1.5} />
</button>

<!-- svelte-ignore a11y_interactive_supports_focus -->
<div
	bind:this={menu}
	id="menu-{id}"
	class="menu"
	popover="auto"
	role="menu"
	aria-label={label}
	ontoggle={place}
	onkeydown={keys}
>
	{#each items as item (item.label)}
		{#if item.href && !item.disabled}
			<a
				class="item"
				class:danger={item.danger}
				role="menuitem"
				href={item.href}
				download={item.download}
				onclick={close}
			>
				{#if item.icon}<item.icon size={15} strokeWidth={1.5} />{/if}
				{item.label}
			</a>
		{:else}
			<button
				type="button"
				class="item"
				class:danger={item.danger}
				role="menuitem"
				disabled={item.disabled}
				aria-disabled={item.disabled}
				onclick={() => {
					close();
					item.onclick?.();
				}}
			>
				{#if item.icon}<item.icon size={15} strokeWidth={1.5} />{/if}
				{item.label}
			</button>
		{/if}
	{/each}
</div>

<style>
	.menu {
		position: fixed;
		inset: auto;
		margin: 0;
		min-width: 190px;
		padding: 5px;
		border: 1px solid var(--glass-edge);
		border-radius: calc(var(--radius) + 5px);
		/* A menu floats over everything: Liquid Glass, firm enough for its labels. */
		background: color-mix(in srgb, var(--bg-elevated) 75%, var(--glass-fill));
		-webkit-backdrop-filter: var(--glass-blur);
		backdrop-filter: var(--glass-blur);
		color: var(--text);
		box-shadow:
			var(--glass-shine),
			0 16px 40px rgba(0, 0, 0, 0.18);
	}

	.item {
		display: flex;
		align-items: center;
		gap: 0.65rem;
		width: 100%;
		min-height: 38px;
		padding: 0.45rem 0.7rem;
		border: 0;
		border-radius: var(--radius);
		background: none;
		color: var(--text);
		font: inherit;
		font-size: 0.88rem;
		text-align: left;
		text-decoration: none;
		cursor: pointer;
	}

	.item :global(svg) {
		color: var(--text-muted);
	}

	.item:hover:not(:disabled),
	.item:focus-visible {
		outline: none;
		background: color-mix(in srgb, var(--text) 9%, transparent);
	}

	.item.danger,
	.item.danger :global(svg) {
		color: var(--danger);
	}

	.item:disabled {
		opacity: 0.45;
		cursor: default;
	}

	@media (pointer: coarse) {
		.item {
			min-height: 44px;
		}
	}
</style>
