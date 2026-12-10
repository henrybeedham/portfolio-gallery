<script lang="ts">
	import { TOKEN_KEYS, type Variant } from '#lib/theme-colors.js';
	import type { ImageRef } from '#lib/types.js';
	import { mediaUrl } from '#lib/utils.js';
	import { buttonVariants } from '#lib/components/ui/button/index.js';
	import { cn } from '#lib/cn.js';

	interface Props {
		colors: Record<string, string>;
		variant: Variant;
		/** Recent photos to fill the grid with; plain tiles without. */
		photos: ImageRef[];
		siteTitle: string;
	}

	let { colors, variant, photos, siteTitle }: Props = $props();

	// Every token is set, so nothing leaks in from the admin's own theme (unset ones use fallbacks).
	const style = $derived(
		[...new Set([...TOKEN_KEYS, ...Object.keys(colors)])]
			.map((key) => `--${key}:${colors[key] ?? 'initial'}`)
			.join(';') + `;color-scheme:${variant}`
	);
	const tiles = $derived(Array.from({ length: 6 }, (_, i) => photos[i] ?? null));
</script>

<div
	class="grid gap-5 rounded-sm border bg-background px-[1.2rem] pt-[1.1rem] pb-[1.3rem] text-foreground transition-colors duration-300 ease-editorial"
	{style}
>
	<div class="flex items-center justify-between gap-4 border-b pb-[0.8rem]">
		<span class="font-serif text-[1.05rem]">{siteTitle}</span>
		<span
			class="flex gap-[0.9rem] text-[0.58rem] font-medium tracking-[0.16em] text-muted-foreground uppercase"
		>
			<span>Galleries</span><span>About</span><span>Contact</span>
		</span>
	</div>

	<div class="grid gap-[0.6rem]">
		<p class="eyebrow">Wedding · June</p>
		<p class="font-serif text-[1.75rem] leading-[1.08] tracking-[-0.01em]">
			Light, stillness and <em>the moments in between</em>
		</p>
		<p class="text-[0.86rem] text-muted-foreground">
			A private gallery of 248 photographs, ready to download in full resolution.
		</p>
		<div class="mt-[0.3rem] flex flex-wrap gap-2">
			<span class={cn(buttonVariants({ variant: 'default', size: 'sm' }), 'cursor-default')}>
				View Gallery
			</span>
			<span class={cn(buttonVariants({ size: 'sm' }), 'cursor-default')}>Download All</span>
		</div>
	</div>

	<div class="grid grid-cols-[repeat(3,1fr)] gap-1">
		{#each tiles as tile, i (i)}
			<span class="aspect-square overflow-hidden bg-placeholder">
				{#if tile}<img
						class="size-full object-cover"
						src={mediaUrl(tile, 'thumb')}
						alt=""
						loading="lazy"
					/>{/if}
			</span>
		{/each}
	</div>

	<div class="grid gap-[0.6rem] rounded-md border bg-card p-4">
		<span class="label">Password</span>
		<span
			class="flex min-h-11 w-full items-center rounded-md border bg-elevated px-[0.85rem] text-[0.95rem] text-subtle"
		>
			••••••••
		</span>
		<div class="flex flex-wrap gap-[0.4rem]">
			<span
				class="rounded-sm border border-selected bg-selected px-[0.65rem] py-[0.3rem] text-[0.72rem] text-selected-foreground"
			>
				Ceremony
			</span>
			<span
				class="rounded-sm border border-border-strong px-[0.65rem] py-[0.3rem] text-[0.72rem] text-muted-foreground"
			>
				Portraits
			</span>
			<span
				class="rounded-sm border border-border-strong px-[0.65rem] py-[0.3rem] text-[0.72rem] text-muted-foreground"
			>
				Reception
			</span>
		</div>
		<div class="flex flex-wrap gap-[0.4rem]">
			<span
				class="rounded-sm bg-destructive-soft px-[0.55rem] py-[0.2rem] text-[0.62rem] font-medium tracking-[0.12em] text-destructive uppercase"
			>
				Overdue
			</span>
			<span
				class="rounded-sm bg-warning-soft px-[0.55rem] py-[0.2rem] text-[0.62rem] font-medium tracking-[0.12em] text-warning uppercase"
			>
				Expires soon
			</span>
			<span
				class="rounded-sm bg-success-soft px-[0.55rem] py-[0.2rem] text-[0.62rem] font-medium tracking-[0.12em] text-success uppercase"
			>
				Paid
			</span>
		</div>
		<p class="subtle text-[0.75rem]">Delivered 3 June · 1,204 views</p>
	</div>
</div>
