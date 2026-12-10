<script lang="ts">
	import Lock from '@lucide/svelte/icons/lock';
	import ImageIcon from '@lucide/svelte/icons/image';
	import Img from './Img.svelte';
	import type { AlbumCardData } from '#lib/types.js';
	import { mediaUrl, plural, thumbSrcset } from '#lib/utils.js';

	interface Props {
		album: AlbumCardData;
		/** `natural` keeps the cover's aspect ratio (masonry), otherwise covers are cropped to 4:5. */
		shape?: 'natural' | 'portrait';
		eager?: boolean;
	}

	let { album, shape = 'portrait', eager = false }: Props = $props();

	/**
	 * A card's width in the homepage's grid (one column, then two, three and four), a quarter more
	 * for portrait crops, whose height is what a landscape cover has to fill.
	 */
	const SIZES =
		'(min-width: 1250px) min(32vw, 420px), (min-width: 950px) 42vw, (min-width: 650px) 63vw, 125vw';

	const ratio = $derived(
		shape === 'natural' && album.cover?.w && album.cover?.h
			? `${album.cover.w} / ${album.cover.h}`
			: '4 / 5'
	);
</script>

<a class="group block no-underline" href="/{album.slug}">
	<div
		class="photo-edge relative overflow-hidden rounded-(--photo-radius) bg-placeholder"
		style:aspect-ratio={ratio}
	>
		{#if album.cover}
			<Img
				src={mediaUrl(album.cover, 'medium')}
				srcset={thumbSrcset(album.cover, { medium: true, crop: shape !== 'natural' })}
				sizes={SIZES}
				alt=""
				width={album.cover.w || undefined}
				height={album.cover.h || undefined}
				{eager}
				class="size-full object-cover group-hover:data-loaded:scale-[1.04] group-hover:data-loaded:brightness-105"
			/>
		{:else}
			<div
				class="absolute inset-0 grid place-items-center bg-placeholder bg-[linear-gradient(135deg,transparent_49.5%,var(--border)_49.5%,var(--border)_50.5%,transparent_50.5%)] text-subtle"
				aria-hidden="true"
			>
				<ImageIcon size={28} strokeWidth={1} />
			</div>
		{/if}
		{#if album.locked}
			<!-- Clear glass over the photo, with its dimming layer. -->
			<span
				class="absolute top-3 right-3 grid size-[30px] place-items-center rounded-full bg-(--glass-clear) text-white backdrop-filter-(--glass-blur)"
				title="Password protected"
			>
				<Lock size={13} strokeWidth={1.75} />
				<span class="visually-hidden">Password protected</span>
			</span>
		{/if}
	</div>
	<div class="flex items-baseline justify-between gap-4 pt-4">
		<h3
			class="text-[clamp(1.15rem,1.8vw,1.4rem)] transition-opacity duration-200 group-hover:opacity-70"
		>
			{album.title}
		</h3>
		<p class="eyebrow flex-none text-[0.6875rem]">
			{album.count === null ? 'Password protected' : plural(album.count, 'image')}
		</p>
	</div>
</a>
