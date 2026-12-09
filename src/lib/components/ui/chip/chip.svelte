<script lang="ts" module>
	import { tv } from 'tailwind-variants';

	/** Filter chips over lists (`?show=…`): small caps in a hairline, filled when chosen. */
	export const chipVariants = tv({
		base: 'inline-flex min-h-8 cursor-pointer items-center gap-[0.4rem] rounded-sm border border-border-strong bg-transparent px-[0.8rem] py-[0.35rem] text-[0.6875rem] font-medium tracking-[0.14em] text-muted-foreground uppercase no-underline transition-[border-color,color,background-color] duration-150 ease-editorial hover:border-foreground hover:text-foreground has-[input:focus-visible]:outline-1 has-[input:focus-visible]:outline-offset-3 has-[input:focus-visible]:outline-ring data-[active=true]:border-selected data-[active=true]:bg-selected data-[active=true]:text-selected-foreground'
	});
</script>

<script lang="ts">
	import { cn, type WithElementRef } from '#lib/cn.js';
	import type { HTMLAnchorAttributes, HTMLButtonAttributes } from 'svelte/elements';

	type Props = WithElementRef<HTMLAnchorAttributes> &
		WithElementRef<HTMLButtonAttributes> & {
			active?: boolean;
			/** A count shown after the label. */
			count?: number | string;
		};

	let {
		ref = $bindable(null),
		href,
		active = false,
		count,
		type = 'button',
		class: className,
		children,
		...restProps
	}: Props = $props();
</script>

{#if href}
	<a
		bind:this={ref}
		data-slot="chip"
		data-active={active}
		aria-current={active ? 'page' : undefined}
		{href}
		class={cn(chipVariants(), className)}
		{...restProps}
	>
		{@render children?.()}
		{#if count !== undefined}<span class="tabular-nums opacity-70">{count}</span>{/if}
	</a>
{:else}
	<button
		bind:this={ref}
		data-slot="chip"
		data-active={active}
		aria-pressed={active}
		{type}
		class={cn(chipVariants(), className)}
		{...restProps}
	>
		{@render children?.()}
		{#if count !== undefined}<span class="tabular-nums opacity-70">{count}</span>{/if}
	</button>
{/if}
