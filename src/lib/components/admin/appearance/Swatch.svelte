<script lang="ts">
	import type { ThemeSwatch } from '#lib/types.js';

	interface Props {
		/** One variant, or two for a scheme that follows the device (light left, dark right). */
		swatch: ThemeSwatch;
		dark?: ThemeSwatch;
		/** A smaller drawing, for theme cards. */
		small?: boolean;
	}

	let { swatch, dark, small = false }: Props = $props();
</script>

{#snippet page(s: ThemeSwatch)}
	<span
		class={[
			'absolute inset-0 grid bg-(--w-bg)',
			small
				? 'grid-rows-[auto_1fr] gap-[9%] px-[12%] py-[11%]'
				: 'grid-rows-[auto_auto_1fr_auto] gap-[7%] px-[10%] py-[9%]'
		]}
		style:--w-bg={s.bg}
		style:--w-surface={s.surface}
		style:--w-text={s.text}
		style:--w-muted={s.muted}
		style:--w-border={s.border}
		style:--w-accent={s.accent}
	>
		<span class="flex items-center justify-between">
			<span class="h-[0.55em] w-[46%] bg-(--w-text)"></span>
			<span class="size-[0.55em] rounded-full bg-(--w-accent)"></span>
		</span>
		{#if !small}<span class="h-[0.3em] w-[70%] bg-(--w-muted) opacity-70"></span>{/if}
		<span
			class="grid grid-cols-[repeat(3,1fr)] gap-[6%] [&>span]:border [&>span]:border-(--w-border) [&>span]:bg-(--w-surface)"
		>
			<span></span><span></span><span></span>
		</span>
		{#if !small}
			<span
				class="flex items-center justify-between border border-(--w-border) bg-(--w-surface) px-[5%] py-[4%]"
			>
				<span class="h-[0.3em] w-[45%] bg-(--w-muted) opacity-70"></span>
				<span class="h-[0.55em] w-[22%] bg-(--w-accent)"></span>
			</span>
		{/if}
	</span>
{/snippet}

<span
	class={[
		'relative block aspect-[16/10] overflow-hidden rounded-sm border',
		small ? 'text-[8px]' : 'text-[12px]'
	]}
	aria-hidden="true"
>
	{@render page(swatch)}
	{#if dark}
		<span class="absolute inset-0 [clip-path:inset(0_0_0_50%)]">{@render page(dark)}</span>
	{/if}
</span>
