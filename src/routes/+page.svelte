<script lang="ts">
	import { adminHint } from '#lib/admin-hint.svelte.js';
	import { onMount } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { sendBeacon, visitDetails } from '#lib/beacon.js';
	import { page } from '$app/state';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Lock from '@lucide/svelte/icons/lock';
	import Mail from '@lucide/svelte/icons/mail';
	import Phone from '@lucide/svelte/icons/phone';
	import SiteHeader from '#lib/components/SiteHeader.svelte';
	import SiteFooter from '#lib/components/SiteFooter.svelte';
	import PhotoGallery from '#lib/components/PhotoGallery.svelte';
	import AlbumCard from '#lib/components/AlbumCard.svelte';
	import Img from '#lib/components/Img.svelte';
	import EnquiryForm from '#lib/components/EnquiryForm.svelte';
	import Lightbox from '#lib/components/Lightbox.svelte';
	import { mediaUrl, paragraphs, viewQuery } from '#lib/utils.js';
	import type { PhotoItem } from '#lib/types.js';
	import type { PageProps } from './$types';
	import { Button } from '#lib/components/ui/button/index.js';

	let { data, form }: PageProps = $props();
	// From the server, or the sign-in hint when the page came from a CDN (admin-hint.svelte.ts).
	const isAdmin = $derived(data.isAdmin || adminHint.value);

	const settings = $derived(data.settings);
	const heroLines = $derived(settings.heroTitle.split('\n').filter((line) => line.trim()));
	const featured = $derived(data.featured);
	const featuredPhotos = $derived(featured?.photos ?? []);
	const hasContact = $derived(
		settings.showContactOnHome && !!(settings.contactEmail || settings.contactPhone)
	);

	const SCROLL_KEY = 'gallery:home-scroll';

	function photoHref(photo: PhotoItem) {
		if (!featured) return '#';
		return `/${featured.slug}/photo/${photo.id}${viewQuery(featured.view, { sort: featured.sortOrder }, { from: 'home' })}`;
	}

	function rememberScroll() {
		try {
			sessionStorage.setItem(SCROLL_KEY, String(window.scrollY));
		} catch {
			// storage unavailable
		}
	}

	const lightboxIndex = $derived(
		page.state.lightbox != null
			? featuredPhotos.findIndex((photo) => photo.id === page.state.lightbox)
			: -1
	);

	function openLightbox(index: number) {
		rememberScroll();
		const photo = featuredPhotos[index];
		goto(photoHref(photo), { shallow: true, state: { lightbox: photo.id } });
	}

	function navigateLightbox(index: number) {
		const photo = featuredPhotos[index];
		goto(photoHref(photo), { shallow: true, replace: true, state: { lightbox: photo.id } });
	}

	// Portfolio traffic: counted once the homepage is shown, with where the visit came from.
	afterNavigate(({ from, to }) => {
		if (isAdmin || from?.url.pathname === to?.url.pathname) return;
		sendBeacon('/site/view', visitDetails(from?.url));
	});

	onMount(() => {
		// Returning from a featured photo without browser history (e.g. a reload): restore the position.
		if (location.hash !== '#work') return;
		try {
			const y = Number(sessionStorage.getItem(SCROLL_KEY));
			sessionStorage.removeItem(SCROLL_KEY);
			if (y) requestAnimationFrame(() => window.scrollTo({ top: y, behavior: 'instant' }));
		} catch {
			// storage unavailable
		}
	});
</script>

<svelte:head>
	<title>{settings.siteTitle}</title>
	<meta name="description" content={settings.heroDescription} />
	<meta property="og:title" content={settings.siteTitle} />
	<meta property="og:description" content={settings.heroDescription} />
	<meta property="og:type" content="website" />
	<meta property="og:url" content="{page.url.origin}/" />
	<link rel="canonical" href="{page.url.origin}/" />
	{#if settings.heroImage}
		<meta property="og:image" content="{page.url.origin}/site/hero/large?v={settings.heroImage}" />
		<meta name="twitter:card" content="summary_large_image" />
	{/if}
</svelte:head>

<SiteHeader title={settings.siteTitle} mode="overlay" {isAdmin} />

<main>
	<section
		class={[
			'relative flex items-end overflow-hidden pt-[calc(var(--header-height)+3rem)] pb-[clamp(3.5rem,9vw,7.5rem)]',
			settings.heroImage ? 'min-h-[min(92svh,980px)]' : 'min-h-[min(78svh,820px)] border-b'
		]}
	>
		{#if settings.heroImage}
			<div
				class="absolute inset-0 after:absolute after:inset-0 after:bg-[linear-gradient(100deg,color-mix(in_srgb,var(--bg)_92%,transparent)_0%,color-mix(in_srgb,var(--bg)_72%,transparent)_38%,color-mix(in_srgb,var(--bg)_10%,transparent)_75%,transparent_100%),linear-gradient(to_top,var(--bg)_0%,color-mix(in_srgb,var(--bg)_70%,transparent)_14%,transparent_45%)] after:content-['']"
				aria-hidden="true"
			>
				<img
					class="size-full animate-hero-in object-cover"
					src="/site/hero/large?v={settings.heroImage}"
					srcset="/site/hero/small?v={settings.heroImage} 1200w, /site/hero/large?v={settings.heroImage} 2400w"
					sizes="100vw"
					alt=""
					fetchpriority="high"
				/>
			</div>
		{/if}
		<div class="relative container grid justify-items-start gap-7">
			<h1
				class="fade-up max-w-[14ch] text-[clamp(2.75rem,7.4vw,6.4rem)] leading-[1.02] tracking-[-0.02em]"
			>
				{#each heroLines as line, i (i)}
					<span
						class="block animate-[fade-up_0.9s_var(--ease)_both] even:italic"
						style:animation-delay="{0.1 + i * 0.12}s"
					>
						{line}
					</span>
				{/each}
			</h1>
			{#if settings.heroDescription}
				<p
					class="fade-up max-w-[44ch] text-[clamp(1rem,1.4vw,1.15rem)] text-muted-foreground"
					style:animation-delay="0.45s"
				>
					{settings.heroDescription}
				</p>
			{/if}
			<Button
				style="animation-delay: 0.6s"
				href={featured || data.albums.length ? '#work' : '#about'}
				variant="default"
				class="fade-up"
			>
				View Work <ArrowRight size={14} />
			</Button>
		</div>
	</section>

	{#if featured}
		<section
			id="work"
			class="container scroll-mt-[calc(var(--header-height)-1rem)] pt-[clamp(4.5rem,10vw,8.5rem)]"
		>
			<div
				class="mb-[clamp(2rem,4vw,3.5rem)] grid gap-6 min-[900px]:grid-cols-2 min-[900px]:items-end min-[900px]:gap-16"
			>
				<div>
					<p class="eyebrow">Featured collection</p>
					<h2 class="mt-3 text-[clamp(2.1rem,4.6vw,3.6rem)]">{featured.title}</h2>
				</div>
				{#if featured.descriptionHtml}
					<div class="prose">{@html featured.descriptionHtml}</div>
				{/if}
			</div>

			{#if featured.locked}
				<a
					class="relative block aspect-[16/7] overflow-hidden bg-placeholder no-underline"
					href="/{featured.slug}"
				>
					{#if featured.cover}
						<Img
							src={mediaUrl(featured.cover, 'medium')}
							alt=""
							class="size-full scale-105 object-cover blur-[6px] brightness-90"
						/>
					{/if}
					<span
						class="absolute inset-0 flex items-center justify-center gap-[0.6rem] bg-background/35 text-[0.72rem] tracking-[0.18em] uppercase"
					>
						<Lock size={16} /> Password protected — enter to view
					</span>
				</a>
			{:else if featured.photos.length}
				<PhotoGallery
					photos={featured.photos}
					layout={featured.layout}
					href={photoHref}
					onopen={openLightbox}
				/>
			{:else}
				<p class="rounded-md border px-4 py-16 text-center text-subtle">
					Photos from this collection will appear here soon.
				</p>
			{/if}

			<div class="mt-[clamp(2.5rem,5vw,4rem)] flex justify-center">
				<Button href="/{featured.slug}">
					View Full Collection
					{#if featured.total}<span class="opacity-60">({featured.total})</span>{/if}
				</Button>
			</div>
		</section>
	{/if}

	{#if data.albums.length}
		<section
			class="container scroll-mt-[calc(var(--header-height)-1rem)] pt-[clamp(4.5rem,10vw,8.5rem)]"
			id={featured ? undefined : 'work'}
		>
			<div
				class={[
					'mb-[clamp(2rem,4vw,3.5rem)] grid gap-6',
					settings.galleriesIntro &&
						'min-[900px]:grid-cols-2 min-[900px]:items-end min-[900px]:gap-16'
				]}
			>
				<div>
					<p class="eyebrow">{featured ? 'Explore more' : 'Portfolio'}</p>
					<h2 class="mt-3 text-[clamp(2.1rem,4.6vw,3.6rem)]">Galleries</h2>
				</div>
				{#if settings.galleriesIntro}
					<p class="max-w-[48ch] leading-[1.7] text-muted-foreground">{settings.galleriesIntro}</p>
				{/if}
			</div>
			<div
				class="grid grid-cols-[repeat(auto-fill,minmax(min(100%,280px),1fr))] gap-x-[clamp(1rem,2.5vw,2rem)] gap-y-[clamp(1.5rem,3vw,2.5rem)]"
			>
				{#each data.albums as album, i (album.id)}
					<AlbumCard {album} eager={!featured && i < 3} />
				{/each}
			</div>
		</section>
	{/if}

	<section
		id="about"
		class="container grid scroll-mt-(--header-height) grid-cols-1 gap-8 pt-[clamp(5rem,12vw,10rem)] min-[900px]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] min-[900px]:gap-16"
	>
		<div>
			<p class="eyebrow">{settings.siteTitle}</p>
			<h2 class="mt-3 text-[clamp(2.4rem,5vw,4rem)]">{settings.aboutTitle}</h2>
		</div>
		<div
			class="grid max-w-[62ch] min-w-0 grid-cols-1 content-start gap-5 text-[clamp(1.02rem,1.4vw,1.18rem)] leading-[1.8] text-muted-foreground"
		>
			{#each paragraphs(settings.aboutText) as paragraph, i (i)}
				<p
					class="first:font-serif first:text-[clamp(1.3rem,2.2vw,1.7rem)] first:leading-[1.45] first:text-foreground"
				>
					{paragraph}
				</p>
			{/each}
			{#if hasContact}
				<ul
					class="m-0 mt-4 grid list-none gap-3 border-t p-0 pt-6 text-[0.95rem] [&_a]:border-b [&_a]:border-border-strong [&_a]:text-foreground [&_a]:no-underline [&_a]:hover:border-foreground [&>li]:flex [&>li]:items-center [&>li]:gap-3"
				>
					{#if settings.contactEmail}
						<li>
							<Mail size={15} strokeWidth={1.5} />
							<a href="mailto:{settings.contactEmail}">{settings.contactEmail}</a>
						</li>
					{/if}
					{#if settings.contactPhone}
						<li>
							<Phone size={15} strokeWidth={1.5} />
							<a href="tel:{settings.contactPhone.replace(/[^\d+]/g, '')}">
								{settings.contactPhone}
							</a>
						</li>
					{/if}
				</ul>
			{/if}
			{#if settings.features.enquiries}
				<EnquiryForm result={form?.enquiry} />
			{/if}
		</div>
	</section>
</main>

<SiteFooter copyright={settings.copyright} title={settings.siteTitle} {isAdmin} />

{#if lightboxIndex >= 0}
	<Lightbox
		photos={featuredPhotos}
		index={lightboxIndex}
		total={featuredPhotos.length}
		onclose={() => history.back()}
		onnavigate={navigateLightbox}
	/>
{/if}
