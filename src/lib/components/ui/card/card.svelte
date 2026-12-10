<script lang="ts" module>
	import { getContext, setContext } from 'svelte';

	export type CardVariant = 'form' | 'panel';
	const KEY = Symbol('card');

	/** The variant of the card a header or content sits in, so they can lay out to match. */
	export function cardVariant(): CardVariant {
		return getContext<() => CardVariant>(KEY)?.() ?? 'form';
	}
</script>

<script lang="ts">
	import { cn, type WithElementRef } from '#lib/cn.js';
	import type { HTMLAttributes } from 'svelte/elements';

	let {
		ref = $bindable(null),
		class: className,
		children,
		variant = 'form',
		tag = 'div',
		...restProps
	}: WithElementRef<HTMLAttributes<HTMLElement>> & {
		/**
		 * `form`: a padded section of fields, as on the settings page. `panel`: a header strip over
		 * flush content such as a table, with its body in Card.Content.
		 */
		variant?: CardVariant;
		/** The element to render, e.g. `section`. */
		tag?: string;
	} = $props();

	setContext(KEY, () => variant);
</script>

<!-- Solid panels with a hairline and no shadow (DESIGN.md › Cards). -->
<svelte:element
	this={tag}
	bind:this={ref}
	data-slot="card"
	data-variant={variant}
	class={cn(
		'group/card rounded-md border border-border bg-card text-card-foreground',
		variant === 'form' && 'grid scroll-mt-6 grid-cols-1 gap-[1.4rem] p-[clamp(1.25rem,3vw,2rem)]',
		variant === 'panel' && 'flex flex-col [&+&]:mt-6',
		className
	)}
	{...restProps}
>
	{@render children?.()}
</svelte:element>
