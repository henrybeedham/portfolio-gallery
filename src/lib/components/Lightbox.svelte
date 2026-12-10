<script lang="ts">
	import { fade, fly } from 'svelte/transition';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import X from '@lucide/svelte/icons/x';
	import Download from '@lucide/svelte/icons/download';
	import Check from '@lucide/svelte/icons/check';
	import type { PhotoItem } from '#lib/types.js';
	import { nativeDownload } from '#lib/download.js';
	import { downloadUrl, mediaUrl, thumbSrcset } from '#lib/utils.js';
	import { Button } from '#lib/components/ui/button/index.js';

	interface Props {
		photos: PhotoItem[];
		index: number;
		total: number;
		/** Where `photos[0]` sits in the album, when only part of it is loaded. */
		offset?: number;
		onclose: () => void;
		onnavigate: (index: number) => void;
		/** Called once a photo has been on screen for a moment (for the favourite photos count). */
		onseen?: (photo: PhotoItem) => void;
	}

	let { photos, index, total, offset = 0, onclose, onnavigate, onseen }: Props = $props();

	const photo = $derived(photos[index]);

	// Flicking past a photo doesn't count as looking at it.
	$effect(() => {
		const shown = photo;
		if (!shown || !onseen) return;
		const timer = setTimeout(() => onseen(shown), 1500);
		return () => clearTimeout(timer);
	});
	let direction = $state(1);
	let touchStart: { x: number; y: number } | null = null;

	const hasPrev = $derived(index > 0);
	const hasNext = $derived(offset + index < total - 1);

	let started = $state(false);

	function download() {
		if (started) return;
		nativeDownload(downloadUrl(photo));
		started = true;
		setTimeout(() => (started = false), 3000);
	}

	function go(delta: number) {
		const target = index + delta;
		if (target < 0 || target >= photos.length) return; // the next page may still be loading
		direction = delta;
		onnavigate(target);
	}

	function onkeydown(event: KeyboardEvent) {
		// Arrow keys seek within a focused video.
		if (event.key !== 'Escape' && (event.target as Element | null)?.closest?.('video')) return;
		if (event.key === 'ArrowLeft') go(-1);
		else if (event.key === 'ArrowRight') go(1);
		else if (event.key === 'Escape') onclose();
		else return;
		event.preventDefault();
	}

	function ontouchstart(event: TouchEvent) {
		touchStart = null;
		if (event.touches.length !== 1) return;
		const touch = event.touches[0];
		// Swipes over a video's controls along the bottom scrub the video instead.
		const video = (event.target as Element).closest?.('video');
		if (video) {
			const rect = video.getBoundingClientRect();
			if (touch.clientY > rect.bottom - Math.max(64, rect.height * 0.25)) return;
		}
		touchStart = { x: touch.clientX, y: touch.clientY };
	}

	function ontouchend(event: TouchEvent) {
		if (!touchStart) return;
		const dx = event.changedTouches[0].clientX - touchStart.x;
		const dy = event.changedTouches[0].clientY - touchStart.y;
		touchStart = null;
		if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.2) go(dx < 0 ? 1 : -1);
		else if (dy > 120 && Math.abs(dy) > Math.abs(dx) * 1.5) onclose();
	}

	function onbackdrop(event: MouseEvent) {
		if (event.target === event.currentTarget) onclose();
	}

	// Lock page scroll while open.
	$effect(() => {
		const previous = document.body.style.overflow;
		document.body.style.overflow = 'hidden';
		return () => {
			document.body.style.overflow = previous;
		};
	});

	/**
	 * How wide a photo is drawn: the screen's width or its height less the bar (whichever binds),
	 * and never wider than the medium size, as before. The srcset then lets a phone take a
	 * thumbnail where the medium size would be several times more than its screen can show.
	 */
	function sizes(photo: PhotoItem) {
		if (!photo.w || !photo.h) return undefined;
		const medium = Math.round(photo.w * Math.min(1, 2048 / Math.max(photo.w, photo.h)));
		return `min(100vw, calc((100vh - 76px) * ${(photo.w / photo.h).toFixed(4)}), ${medium}px)`;
	}

	// Warm the cache for neighbouring photos, choosing the same size the viewer will.
	$effect(() => {
		for (const neighbour of [photos[index + 1], photos[index - 1]]) {
			if (!neighbour) continue;
			const img = new Image();
			// A video's poster is the medium size.
			if (neighbour.kind !== 'video') {
				img.sizes = sizes(neighbour) ?? '100vw';
				img.srcset = thumbSrcset(neighbour, { medium: true }) ?? '';
			}
			img.src = mediaUrl(neighbour, 'medium');
		}
	});
</script>

<svelte:window {onkeydown} />

{#if photo}
	<div
		class="fixed inset-0 z-100 grid touch-pan-y touch-pinch-zoom grid-rows-[auto_1fr] overscroll-contain bg-(--lightbox-bg) text-[#f3eee6] backdrop-blur-[12px] outline-none"
		role="dialog"
		aria-modal="true"
		aria-label={photo.kind === 'video' ? 'Video viewer' : 'Photo viewer'}
		tabindex="-1"
		transition:fade={{ duration: 250 }}
		{ontouchstart}
		{ontouchend}
	>
		<header class="flex items-center justify-between gap-4 px-[clamp(1rem,3vw,2rem)] py-[0.9rem]">
			<div class="flex min-w-0 items-baseline gap-4 text-[0.78rem] tracking-[0.08em]">
				<span class="flex-none tracking-[0.18em] tabular-nums">{offset + index + 1} / {total}</span>
				<span class="truncate text-[rgba(243,238,230,0.6)] max-[640px]:hidden">{photo.name}</span>
			</div>
			<div class="flex flex-none items-center gap-2">
				<!-- Light on the dark viewer, whatever the theme. -->
				<Button
					onclick={download}
					disabled={started}
					aria-live="polite"
					size="sm"
					class="border-[rgba(243,238,230,0.45)] text-[#f3eee6] max-[640px]:px-3 enabled-hover:border-[#f3eee6] enabled-hover:bg-[#f3eee6] enabled-hover:text-[#151412] max-[640px]:[&>span:last-child]:hidden"
				>
					{#if started}<Check size={14} />{:else}<Download size={14} />{/if}
					<span>
						{started
							? 'Download Started'
							: photo.kind === 'video'
								? 'Download Video'
								: 'Download Photo'}
					</span>
				</Button>
				<!-- Controls over the photo are clear Liquid Glass with a dimming layer (materials.md). -->
				<button
					class="grid size-11 cursor-pointer place-items-center rounded-full border border-white/18 bg-(--glass-clear) text-inherit opacity-90 shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] backdrop-filter-(--glass-blur) transition-[opacity,background-color] duration-200 hover:bg-black/50 hover:opacity-100"
					onclick={onclose}
					aria-label="Close viewer"
				>
					<X size={22} strokeWidth={1.5} />
				</button>
			</div>
		</header>

		<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
		<div
			class="relative grid min-h-0 cursor-zoom-out grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] place-items-center px-[clamp(0.5rem,6vw,5.5rem)] pb-[clamp(1rem,3vw,2.5rem)]"
			onclick={onbackdrop}
		>
			{#key photo.id}
				{#if photo.kind === 'video'}
					<!-- svelte-ignore a11y_media_has_caption -->
					<video
						class="col-start-1 row-start-1 h-auto max-h-[calc(100svh-76px-clamp(1rem,3vw,2.5rem))] w-auto max-w-full cursor-default object-contain shadow-[0_20px_60px_rgba(0,0,0,0.35)]"
						src={mediaUrl(photo, photo.preview ? 'preview' : 'original')}
						poster={mediaUrl(photo, 'medium')}
						aria-label={photo.name}
						controls
						playsinline
						preload="metadata"
						width={photo.w || undefined}
						height={photo.h || undefined}
						in:fly={{ x: direction * 36, duration: 380, opacity: 0 }}
						style:aspect-ratio={photo.w && photo.h ? `${photo.w} / ${photo.h}` : undefined}
					></video>
				{:else}
					<img
						class="col-start-1 row-start-1 h-auto max-h-[calc(100svh-76px-clamp(1rem,3vw,2.5rem))] w-auto max-w-full cursor-default object-contain shadow-[0_20px_60px_rgba(0,0,0,0.35)]"
						src={mediaUrl(photo, 'medium')}
						srcset={thumbSrcset(photo, { medium: true })}
						sizes={sizes(photo)}
						alt={photo.alt}
						width={photo.w || undefined}
						height={photo.h || undefined}
						in:fly={{ x: direction * 36, duration: 380, opacity: 0 }}
						style:aspect-ratio={photo.w && photo.h ? `${photo.w} / ${photo.h}` : undefined}
					/>
				{/if}
			{/key}
		</div>

		{#if hasPrev}
			<button
				class="absolute top-1/2 left-[clamp(0rem,1vw,1rem)] grid size-[52px] -translate-y-1/2 cursor-pointer place-items-center rounded-full border border-white/18 bg-(--glass-clear) text-inherit opacity-80 shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] backdrop-filter-(--glass-blur) [transition:opacity_0.2s,translate_0.25s_var(--ease)] hover:-translate-x-[3px] enabled:hover:opacity-100 disabled:cursor-progress disabled:opacity-25 max-[640px]:hidden"
				onclick={() => go(-1)}
				aria-label="Previous photo"
			>
				<ChevronLeft size={30} strokeWidth={1.25} />
			</button>
		{/if}
		{#if hasNext}
			<button
				class="absolute top-1/2 right-[clamp(0rem,1vw,1rem)] grid size-[52px] -translate-y-1/2 cursor-pointer place-items-center rounded-full border border-white/18 bg-(--glass-clear) text-inherit opacity-80 shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] backdrop-filter-(--glass-blur) [transition:opacity_0.2s,translate_0.25s_var(--ease)] enabled:hover:translate-x-[3px] enabled:hover:opacity-100 disabled:cursor-progress disabled:opacity-25 max-[640px]:hidden"
				onclick={() => go(1)}
				aria-label="Next photo"
				disabled={index + 1 >= photos.length}
			>
				<ChevronRight size={30} strokeWidth={1.25} />
			</button>
		{/if}
	</div>
{/if}
