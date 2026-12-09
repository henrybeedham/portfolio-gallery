<script lang="ts" module>
	import { type VariantProps, tv } from "tailwind-variants";

	export const toggleVariants = tv({
		base: "group/toggle relative inline-flex min-h-8 items-center justify-center gap-[0.4rem] rounded-sm border-0 bg-transparent px-[0.85rem] py-[0.3rem] text-[0.8rem] whitespace-nowrap text-muted-foreground transition-[background-color,color,box-shadow] duration-250 ease-editorial outline-none hover:text-foreground focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 data-[state=on]:bg-elevated data-[state=on]:text-foreground data-[state=on]:shadow-[0_0_0_0.5px_color-mix(in_srgb,var(--text)_14%,transparent),0_1px_3px_color-mix(in_srgb,#000_14%,transparent)] [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
		variants: {
			variant: {
				default: "bg-transparent",
				outline: "border border-border-strong",
			},
			size: {
				default: "",
				sm: "min-h-7 px-2.5 text-xs",
				lg: "min-h-9",
			},
		},
		defaultVariants: {
			variant: "default",
			size: "default",
		},
	});

	export type ToggleVariant = VariantProps<typeof toggleVariants>["variant"];
	export type ToggleSize = VariantProps<typeof toggleVariants>["size"];
	export type ToggleVariants = VariantProps<typeof toggleVariants>;
</script>

<script lang="ts">
	import { Toggle as TogglePrimitive } from "bits-ui";
	import { cn } from "#lib/cn.js";

	let {
		ref = $bindable(null),
		pressed = $bindable(false),
		class: className,
		size = "default",
		variant = "default",
		...restProps
	}: TogglePrimitive.RootProps & {
		variant?: ToggleVariant;
		size?: ToggleSize;
	} = $props();
</script>

<TogglePrimitive.Root
	bind:ref
	bind:pressed
	data-slot="toggle"
	class={cn(toggleVariants({ variant, size }), className)}
	{...restProps}
/>
