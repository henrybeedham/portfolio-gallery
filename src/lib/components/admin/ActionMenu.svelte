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
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { Button } from '#lib/components/ui/button/index.js';

	interface Props {
		items: MenuItem[];
		/** Spoken name of the button, e.g. “More for Exeter Light”. */
		label: string;
	}

	let { items, label }: Props = $props();
</script>

<!--
	A pull-down menu (pull-down-buttons.md): the overflow actions behind one “More” button, opening
	below it, or above when there's no room.
-->
<DropdownMenu.Root>
	<DropdownMenu.Trigger>
		{#snippet child({ props })}
			<Button {...props} variant="ghost" size="icon" aria-label={label} title="More">
				<Ellipsis strokeWidth={1.5} />
			</Button>
		{/snippet}
	</DropdownMenu.Trigger>
	<DropdownMenu.Content align="end" aria-label={label}>
		{#each items as item (item.label)}
			{#if item.href && !item.disabled}
				<DropdownMenu.Item variant={item.danger ? 'destructive' : 'default'}>
					{#snippet child({ props })}
						<a {...props} href={item.href} download={item.download}>
							{#if item.icon}<item.icon size={15} strokeWidth={1.5} />{/if}
							{item.label}
						</a>
					{/snippet}
				</DropdownMenu.Item>
			{:else}
				<DropdownMenu.Item
					variant={item.danger ? 'destructive' : 'default'}
					disabled={item.disabled}
					onSelect={() => item.onclick?.()}
				>
					{#if item.icon}<item.icon size={15} strokeWidth={1.5} />{/if}
					{item.label}
				</DropdownMenu.Item>
			{/if}
		{/each}
	</DropdownMenu.Content>
</DropdownMenu.Root>
