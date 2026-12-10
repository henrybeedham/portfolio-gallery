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
	<!-- The blurred placeholder, if there is one, fills the tile until the thumbnail fades in. -->
	<a
		class={[
			"group relative block overflow-hidden rounded-(--photo-radius) bg-placeholder bg-cover bg-center outline-offset-2 after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:transition-shadow after:duration-200 after:ease-editorial after:content-['']",
			layout !== 'masonry' && 'aspect-square',
			selecting ? 'cursor-pointer' : 'cursor-zoom-in',
			isSelected
				? 'after:shadow-[inset_0_0_0_3px_var(--accent)]'
				: 'after:shadow-[inset_0_0_0_1px_var(--photo-edge)]'
		]}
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
			class={[
				'size-full object-cover',
				// The shrunken photo and the checkbox keep corners concentric with the tile's: its
				// radius less the gap (toolbars.md › Best practices).
				isSelected
					? 'scale-[0.97] rounded-[max(0px,var(--photo-radius)_-_3px)]'
					: 'group-hover:data-loaded:scale-[1.035] group-hover:data-loaded:brightness-[1.04]'
			]}
		/>
		{#if photo.kind === 'video'}
			<span
				class="pointer-events-none absolute bottom-2.5 left-2.5 inline-flex items-center gap-[0.3rem] bg-black/50 px-[0.45rem] py-[0.2rem] text-[0.7rem] tracking-[0.04em] text-white tabular-nums"
				aria-hidden="true"
			>
				<Play size={11} strokeWidth={2} />
				{formatDuration(photo.duration)}
			</span>
		{/if}
		{#if selecting}
			<span
				class={[
					'absolute top-2.5 right-2.5 grid size-6 place-items-center rounded-[max(var(--photo-radius)_-_10px,var(--radius-sm)_/_2)] border-[1.5px] text-selected-foreground shadow-[0_1px_6px_rgba(0,0,0,0.2)] transition-colors duration-200 ease-editorial',
					isSelected ? 'border-selected bg-selected' : 'border-white bg-black/18'
				]}
				aria-hidden="true"
			>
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
	<div class="grid grid-cols-2 gap-(--photo-gap) min-[720px]:grid-cols-3 min-[1100px]:grid-cols-4">
		{#each photos as photo, index (photo.id)}
			{@render tile(photo, index)}
		{/each}
	</div>
{/if}
