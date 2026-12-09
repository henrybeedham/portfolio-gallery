<script lang="ts" module>
	import { getContext, setContext } from 'svelte';
	import { tv, type VariantProps } from 'tailwind-variants';

	export const tabsListVariants = tv({
		base: 'group/tabs-list text-muted-foreground group-data-vertical/tabs:h-fit group-data-vertical/tabs:flex-col',
		variants: {
			variant: {
				// Segments on a recessed track, like the segmented control.
				default:
					'inline-flex w-fit items-center gap-[2px] rounded-[calc(var(--radius-sm)+2px)] bg-foreground/8 p-[2px]',
				// Editorial tabs: small caps over a hairline, the current one underlined in ink.
				line: 'no-scrollbar flex w-full gap-1 overflow-x-auto border-b'
			}
		},
		defaultVariants: {
			variant: 'default'
		}
	});

	export type TabsListVariant = VariantProps<typeof tabsListVariants>['variant'];

	const KEY = Symbol('tabs-list');

	/** The variant of the list a trigger sits in. */
	export function tabsListVariant(): NonNullable<TabsListVariant> {
		return getContext<() => NonNullable<TabsListVariant>>(KEY)?.() ?? 'default';
	}
</script>

<script lang="ts">
	import { Tabs as TabsPrimitive } from 'bits-ui';
	import { cn } from '#lib/cn.js';

	let {
		ref = $bindable(null),
		variant = 'default',
		class: className,
		...restProps
	}: TabsPrimitive.ListProps & {
		variant?: TabsListVariant;
	} = $props();

	setContext(KEY, () => variant ?? 'default');
</script>

<TabsPrimitive.List
	bind:ref
	data-slot="tabs-list"
	data-variant={variant}
	class={cn(tabsListVariants({ variant }), className)}
	{...restProps}
/>
