<script lang="ts">
	import { cn } from '#lib/cn.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import type { ComponentProps } from 'svelte';

	/** An Input with a £ before the amount. `class` goes on the wrapper, for its size and placement. */
	let { value = $bindable(), class: className, ...rest }: ComponentProps<typeof Input> = $props();
</script>

<div
	class={cn(
		"relative before:pointer-events-none before:absolute before:top-1/2 before:left-[0.85rem] before:z-1 before:-translate-y-1/2 before:text-[0.95rem] before:text-subtle before:content-['£']",
		className
	)}
>
	<Input bind:value class="pl-[1.7rem]" {...rest} />
</div>
