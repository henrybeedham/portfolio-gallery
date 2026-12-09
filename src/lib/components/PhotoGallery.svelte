<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import Play from '@lucide/svelte/icons/play';
	import Img from './Img.svelte';
	import Masonry from './Masonry.svelte';
	import type { Layout, PhotoItem } from '#lib/types.js';
	import { blurredPlaceholder, formatDuration, mediaUrl, thumbSrcset } from '#lib/utils.js';

	interface Props {
		photos: PhotoItem[];
		layout: Layout;
		href: (photo: PhotoItem) => string;
		onopen?: (index: number, event: MouseEvent) => void;
		selecting?: boolean;
		selected?: Set<number>;
		ontoggle?: (photo: PhotoItem, index: number, event: MouseEvent) => void;
		eagerCount?: number;
	}

	let {
		photos,
		layout,
		href,
		onopen,
		selecting = false,
		selected,
		ontoggle,
		eagerCount = 4
	}: Props = $props();

	/**
	 * How wide a tile is drawn, for choosing a thumbnail from the srcset: a column of the masonry
	 * (whose count follows the gallery's width, so the breakpoints here are a little wider) or the
	 * grid, inside the page's 1440px maximum. Erring wide only ever picks the larger file.
	 */
	const sizes = $derived(
		layout === 'masonry'
			? '(min-width: 1280px) min(25vw, 340px), (min-width: 780px) 34vw, 50vw'
			: '(min-width: 1100px) min(25vw, 340px), (min-width: 720px) 34vw, 50vw'
	);

	function handleClick(event: MouseEvent, photo: PhotoItem, index: number) {
		// Let the browser handle new-tab / new-window clicks.
		if (event.metaKey || event.ctrlKey || event.button !== 0) return;
		if (selecting) {
			event.preventDefault();
			ontoggle?.(photo, index, event);
			return;
		}
		if (onopen) {
			event.preventDefault();
			onopen(index, event);
		}
	}
</script>

{#snippet tile(photo: PhotoItem, index: number)}
	{@const isSelected = selected?.has(photo.id) ?? false}
	<a
		class="tile"
		class:selecting
		class:selected={isSelected}
		id="photo-{photo.id}"
		href={href(photo)}
		onclick={(event) => handleClick(event, photo, index)}
		aria-label={selecting
			? `${photo.name}${isSelected ? ' (selected)' : ''} — click to ${isSelected ? 'deselect' : 'select'}`
			: `${photo.alt || photo.name}${photo.kind === 'video' ? ' (video)' : ''}`}
		data-sveltekit-noscroll
		data-sveltekit-preload-data="off"
		style:aspect-ratio={layout === 'masonry' ? `${photo.w || 3} / ${photo.h || 2}` : undefined}
		style:background-image={photo.placeholder
			? blurredPlaceholder(photo.placeholder, photo.w, photo.h)
			: undefined}
	>
		<Img
			src={mediaUrl(photo, 'thumb')}
			srcset={thumbSrcset(photo, { crop: layout !== 'masonry' })}
			{sizes}
			alt={photo.alt}
			width={photo.w || undefined}
			height={photo.h || undefined}
			eager={index < eagerCount}
			fetchpriority={index < eagerCount ? 'high' : undefined}
		/>
		{#if photo.kind === 'video'}
			<span class="video" aria-hidden="true">
				<Play size={11} strokeWidth={2} />
				{formatDuration(photo.duration)}
			</span>
		{/if}
		{#if selecting}
			<span class="check" aria-hidden="true">
				{#if isSelected}<Check size={14} strokeWidth={2.5} />{/if}
			</span>
		{/if}
	</a>
{/snippet}

{#if layout === 'masonry'}
	<Masonry items={photos} ratio={(p) => (p.h && p.w ? p.h / p.w : 2 / 3)} key={(p) => p.id}>
		{#snippet children(photo, index)}
			{@render tile(photo, index)}
		{/snippet}
	</Masonry>
{:else}
	<div class="grid">
		{#each photos as photo, index (photo.id)}
			{@render tile(photo, index)}
		{/each}
	</div>
{/if}

<style>
	.grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--photo-gap);
	}

	@media (min-width: 720px) {
		.grid {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}

	@media (min-width: 1100px) {
		.grid {
			grid-template-columns: repeat(4, minmax(0, 1fr));
		}
	}

	.tile {
		position: relative;
		display: block;
		overflow: hidden;
		border-radius: var(--photo-radius);
		background: var(--placeholder);
		/* The blurred placeholder, if there is one, fills the tile until the thumbnail fades in. */
		background-size: cover;
		background-position: center;
		cursor: zoom-in;
		outline-offset: 2px;
	}

	.grid .tile {
		aspect-ratio: 1;
	}

	.tile :global(img) {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.tile:hover :global(img.loaded) {
		transform: scale(1.035);
		filter: brightness(1.04);
	}

	.tile.selecting {
		cursor: pointer;
	}

	.tile::after {
		content: '';
		position: absolute;
		inset: 0;
		border-radius: inherit;
		box-shadow: inset 0 0 0 1px var(--photo-edge);
		transition: box-shadow 0.2s var(--ease);
		pointer-events: none;
	}

	.tile.selected::after {
		box-shadow: inset 0 0 0 3px var(--accent);
	}

	/* The shrunken photo and the checkbox keep corners concentric with the tile's: its radius less
	   the gap (toolbars.md › Best practices). */
	.tile.selected :global(img) {
		transform: scale(0.97);
		border-radius: max(0px, var(--photo-radius) - 3px);
	}

	.video {
		position: absolute;
		left: 10px;
		bottom: 10px;
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0.2rem 0.45rem;
		background: rgba(0, 0, 0, 0.5);
		color: #fff;
		font-size: 0.7rem;
		font-variant-numeric: tabular-nums;
		letter-spacing: 0.04em;
		pointer-events: none;
	}

	.check {
		position: absolute;
		top: 10px;
		right: 10px;
		display: grid;
		place-items: center;
		width: 24px;
		height: 24px;
		border: 1.5px solid #fff;
		border-radius: max(var(--photo-radius) - 10px, var(--radius-sm) / 2);
		background: rgba(0, 0, 0, 0.18);
		color: var(--accent-text);
		box-shadow: 0 1px 6px rgba(0, 0, 0, 0.2);
		transition: background-color 0.2s var(--ease);
	}

	.selected .check {
		background: var(--accent);
		border-color: var(--accent);
	}
</style>
