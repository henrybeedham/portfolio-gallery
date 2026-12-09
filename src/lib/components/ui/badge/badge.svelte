<script lang="ts" module>
	import { type VariantProps, tv } from 'tailwind-variants';

	export const badgeVariants = tv({
		// Small hairline tags (DESIGN.md › Tables): status words, counts and labels.
		base: 'group/badge inline-flex w-fit shrink-0 items-center gap-[0.3rem] overflow-hidden rounded-sm border px-2 py-[0.18rem] text-[0.6875rem] leading-normal tracking-[0.04em] whitespace-nowrap no-underline transition-colors [&>svg]:pointer-events-none [&>svg]:size-3!',
		variants: {
			variant: {
				outline:
					'border-border-strong text-muted-foreground [a&]:hover:border-foreground [a&]:hover:text-foreground',
				default: 'border-selected bg-selected text-selected-foreground',
				success: 'border-success/50 text-success',
				warning: 'border-warning/50 text-warning',
				destructive: 'border-destructive/50 text-destructive'
			}
		},
		defaultVariants: {
			variant: 'outline'
		}
	});

	export type BadgeVariant = VariantProps<typeof badgeVariants>['variant'];
</script>

<script lang="ts">
	import { cn, type WithElementRef } from '#lib/cn.js';
	import type { HTMLAnchorAttributes } from 'svelte/elements';

	let {
		ref = $bindable(null),
		href,
		class: className,
		variant = 'outline',
		children,
		...restProps
	}: WithElementRef<HTMLAnchorAttributes> & {
		variant?: BadgeVariant;
	} = $props();
</script>

<svelte:element
	this={href ? 'a' : 'span'}
	bind:this={ref}
	data-slot="badge"
	{href}
	class={cn(badgeVariants({ variant }), className)}
	{...restProps}
>
	{@render children?.()}
</svelte:element>
