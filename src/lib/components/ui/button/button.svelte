<script lang="ts" module>
	import { type VariantProps, tv } from 'tailwind-variants';
	import { cn, type WithElementRef } from '#lib/cn.js';
	import type { HTMLAnchorAttributes, HTMLButtonAttributes } from 'svelte/elements';

	export const buttonVariants = tv({
		// Editorial buttons (DESIGN.md › Buttons): a 1px ink outline, small uppercase tracked labels,
		// filled with the highlight on hover. Labels are Title Case in the source; CSS uppercases them.
		base: 'group/button inline-flex shrink-0 cursor-pointer items-center justify-center gap-2.5 rounded-md border font-sans text-[0.72rem] font-medium tracking-[0.18em] whitespace-nowrap uppercase no-underline transition-[background-color,color,border-color,opacity] duration-250 ease-editorial outline-none select-none disabled:cursor-not-allowed disabled:opacity-45 aria-disabled:cursor-not-allowed aria-disabled:opacity-45 [&_svg]:pointer-events-none [&_svg]:shrink-0',
		variants: {
			variant: {
				// Outlined in ink; the plain .btn.
				outline:
					'border-foreground bg-transparent text-foreground enabled-hover:border-highlight enabled-hover:bg-highlight enabled-hover:text-background',
				// Filled with the highlight (or ink); the primary action.
				default:
					'border-highlight bg-highlight text-background enabled-hover:bg-transparent enabled-hover:text-foreground',
				// The theme's selected fill.
				accent:
					'border-selected bg-selected text-selected-foreground enabled-hover:bg-transparent enabled-hover:text-foreground',
				// A softer outline for secondary actions.
				secondary:
					'border-border-strong bg-transparent text-foreground enabled-hover:border-foreground enabled-hover:bg-surface',
				destructive:
					'border-destructive bg-transparent text-destructive enabled-hover:bg-destructive enabled-hover:text-white',
				// Icon and toolbar buttons: no outline until hovered.
				ghost:
					'border-transparent bg-transparent tracking-normal text-muted-foreground normal-case aria-expanded:border-border-strong aria-expanded:text-foreground enabled-hover:border-border-strong enabled-hover:bg-foreground/6 enabled-hover:text-foreground',
				ghostDestructive:
					'border-transparent bg-transparent tracking-normal text-muted-foreground normal-case enabled-hover:border-destructive enabled-hover:text-destructive',
				// A quiet text link with the button's caps (the old .link).
				link: 'h-auto! min-h-0! justify-start gap-2 rounded-none border-0 p-0! text-muted-foreground transition-colors duration-200 hover:text-foreground'
			},
			size: {
				default: 'min-h-[46px] px-[1.6rem] py-3',
				sm: 'min-h-9 px-4 py-2 text-[0.6875rem] tracking-[0.15em] coarse:min-h-11',
				lg: 'min-h-[52px] px-8 py-3.5',
				icon: "size-[34px] rounded-sm p-0 coarse:size-11 [&_svg:not([class*='size-'])]:size-[17px]",
				'icon-sm': "size-7 rounded-sm p-0 coarse:size-11 [&_svg:not([class*='size-'])]:size-[15px]",
				'icon-lg': "size-11 rounded-sm p-0 [&_svg:not([class*='size-'])]:size-5"
			}
		},
		defaultVariants: {
			variant: 'outline',
			size: 'default'
		}
	});

	export type ButtonVariant = VariantProps<typeof buttonVariants>['variant'];
	export type ButtonSize = VariantProps<typeof buttonVariants>['size'];

	export type ButtonProps = WithElementRef<HTMLButtonAttributes> &
		WithElementRef<HTMLAnchorAttributes> & {
			variant?: ButtonVariant;
			size?: ButtonSize;
		};
</script>

<script lang="ts">
	let {
		class: className,
		variant = 'outline',
		size = 'default',
		ref = $bindable(null),
		href = undefined,
		type = 'button',
		disabled,
		children,
		...restProps
	}: ButtonProps = $props();
</script>

{#if href}
	<a
		bind:this={ref}
		data-slot="button"
		data-variant={variant}
		data-size={size}
		class={cn(buttonVariants({ variant, size }), className)}
		href={disabled ? undefined : href}
		aria-disabled={disabled}
		role={disabled ? 'link' : undefined}
		tabindex={disabled ? -1 : undefined}
		{...restProps}
	>
		{@render children?.()}
	</a>
{:else}
	<button
		bind:this={ref}
		data-slot="button"
		data-variant={variant}
		data-size={size}
		class={cn(buttonVariants({ variant, size }), className)}
		{type}
		{disabled}
		{...restProps}
	>
		{@render children?.()}
	</button>
{/if}
