<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { fly } from 'svelte/transition';
	import { SvelteSet } from 'svelte/reactivity';
	import { afterNavigate, goto } from '$app/navigation';
	import { sendBeacon, visitDetails } from '#lib/beacon.js';
	import { page } from '$app/state';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import Download from '@lucide/svelte/icons/download';
	import SquareCheck from '@lucide/svelte/icons/square-check';
	import Check from '@lucide/svelte/icons/check';
	import Clock from '@lucide/svelte/icons/clock';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Eye from '@lucide/svelte/icons/eye';
	import ImageIcon from '@lucide/svelte/icons/image';
	import X from '@lucide/svelte/icons/x';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Play from '@lucide/svelte/icons/play';
	import ArrowDownUp from '@lucide/svelte/icons/arrow-down-up';
	import Img from './Img.svelte';
	import PhotoGallery from './PhotoGallery.svelte';
	import SiteFooter from './SiteFooter.svelte';
	import { nativeDownload } from '#lib/download.js';
	import { expiryNotice, formatDay, mediaUrl, plural, thumbSrcset, viewQuery } from '#lib/utils.js';
	import type { AlbumViewData, PhotoItem, SortOrder, ViewQuery, ViewSection } from '#lib/types.js';
	import { adminHint } from '#lib/admin-hint.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';

	let { data }: { data: AlbumViewData } = $props();

	/**
	 * Fades the chip row's edges only on the side where chips are scrolled out of sight, so a row
	 * that fits is never dimmed.
	 */
	function edgeFade(node: HTMLElement) {
		const update = () => {
			const hidden = node.scrollWidth - node.clientWidth - node.scrollLeft;
			node.toggleAttribute('data-fade-start', node.scrollLeft > 1);
			node.toggleAttribute('data-fade-end', hidden > 1);
		};
		update();
		const observer = new ResizeObserver(update);
		observer.observe(node);
		for (const child of node.children) observer.observe(child);
		node.addEventListener('scroll', update, { passive: true });
		return () => {
			observer.disconnect();
			node.removeEventListener('scroll', update);
		};
	}

	const album = $derived(data.album);
	const settings = $derived(data.settings);
	// From the server, or the sign-in hint when the page came from a CDN (admin-hint.svelte.ts).
	const isAdmin = $derived(data.isAdmin || adminHint.value);
	const adminView = $derived(isAdmin && !data.preview);

	// Writable derived values: reset whenever the server data changes (new filter/sort), and
	// extended locally by "Load More".
	let photos = $derived(data.photos);
	let total = $derived(data.total);
	let loadingMore = $state(false);
	let loadError = $state<string | null>(null);
	const hasMore = $derived(photos.length < total);
	/** Matches the server's page size. */
	const PAGE_SIZE = 48;

	// Infinite scroll: load the next page when a sentinel below the grid nears the viewport.
	// The observer is recreated after each load so a still-visible sentinel triggers again.
	let sentinel = $state<HTMLElement>();
	$effect(() => {
		if (!sentinel || !hasMore || loadingMore || loadError) return;
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) loadMore(loadLimit);
			},
			{ rootMargin: '0px 0px 1200px 0px' }
		);
		observer.observe(sentinel);
		return () => observer.disconnect();
	});

	let selecting = $state(false);
	const selected = new SvelteSet<number>();
	let selectingAll = $state(false);

	/** Which download button was just used: a section's id for a section's. */
	let started = $state<'all' | 'selection' | number | null>(null);

	/* --------------------------------------------------------------- sections */

	// Only shown once the view really is split: everything in one section looks like no sections.
	const sectioned = $derived(
		data.sections.length > 1 || (data.sections.length === 1 && data.sections[0].count < data.total)
	);
	const sectionById = $derived(new Map(data.sections.map((section) => [section.id, section])));

	interface Group {
		section: ViewSection | null;
		/** Photos in the group in this view, loaded or not. */
		count: number;
		/** Where the group starts in the view. */
		start: number;
		/** The ones loaded so far. */
		photos: PhotoItem[];
	}

	/** Photos without a section first, with no heading, then every section, loaded or not. */
	const groups = $derived.by((): Group[] => {
		const loose = photos.filter((photo) => !photo.section || !sectionById.has(photo.section));
		const inSections = data.sections.reduce((sum, section) => sum + section.count, 0);
		const result: Group[] = [];
		if (total > inSections) {
			result.push({ section: null, count: total - inSections, start: 0, photos: loose });
		}
		for (const section of data.sections) {
			result.push({
				section,
				count: section.count,
				start: section.start,
				photos: photos.filter((photo) => photo.section === section.id)
			});
		}
		return result;
	});

	/**
	 * Sections the visitor has opened or closed, away from how they start: open, or collapsed to a
	 * few small previews when the album says so.
	 */
	const toggled = new SvelteSet<number>();
	const isOpen = (id: number) => album.sectionsCollapsed === toggled.has(id);

	function toggleSection(id: number) {
		if (toggled.has(id)) toggled.delete(id);
		else toggled.add(id);
	}

	function openSection(id: number) {
		if (!isOpen(id)) toggleSection(id);
	}

	/**
	 * The first open group that still has photos to load. The loader sits at its end, so photos in
	 * collapsed sections are only fetched once they're opened.
	 */
	const loadTarget = $derived(
		sectioned
			? groups.find(
					(group) =>
						(!group.section || isOpen(group.section.id)) && group.photos.length < group.count
				)
			: undefined
	);

	/** Enough to fill the target with a page of photos, skipping past collapsed sections before it. */
	const loadLimit = $derived(
		loadTarget
			? Math.min(
					200,
					Math.max(
						PAGE_SIZE,
						loadTarget.start + loadTarget.photos.length + PAGE_SIZE - photos.length
					)
				)
			: undefined
	);

	function openGroupPhoto(group: Group, index: number) {
		const id = group.photos[index]?.id;
		const at = photos.findIndex((photo) => photo.id === id);
		if (at >= 0) openLightbox(at);
	}

	let jumping = 0;

	/**
	 * Opens the section and scrolls to its heading. Photos load in view order, so everything before
	 * the section (and its first page) is loaded first; otherwise the heading would sit just below
	 * the photos loaded so far and be pushed down as the loader above it filled in.
	 */
	async function jumpTo(section: ViewSection) {
		const jump = ++jumping;
		openSection(section.id);
		const target = section.start + Math.min(section.count, PAGE_SIZE);
		while (photos.length < target && hasMore) {
			const before = photos.length;
			await loadMore(Math.min(200, target - photos.length));
			if (loadError || jump !== jumping || photos.length === before) break;
		}
		if (jump !== jumping) return;
		await tick();
		const heading = document.getElementById(`section-${section.id}`);
		if (!heading) return;
		// Just below the sticky bars, wherever they've wrapped to (the toolbar is taller on a phone
		// with tags); the CSS scroll margin is only a fallback.
		const bars = toolbar ? 64 + toolbar.offsetHeight : 140;
		window.scrollTo({
			top: heading.getBoundingClientRect().top + window.scrollY - bars - 8,
			behavior: 'smooth'
		});
	}

	/* ------------------------------------------------------ section picker */

	let toolbar = $state<HTMLElement>();
	/** The section whose heading has scrolled up under the toolbar, shown in the picker. */
	let currentSection = $state<number | null>(null);

	$effect(() => {
		if (!sectioned) return;
		const ids = data.sections.map((section) => section.id);
		let frame = 0;
		const update = () => {
			frame = 0;
			const line = (toolbar?.getBoundingClientRect().bottom ?? 140) + 12;
			let current: number | null = null;
			for (const id of ids) {
				const heading = document.getElementById(`section-${id}`);
				if (!heading) continue;
				if (heading.getBoundingClientRect().top > line) break;
				current = id;
			}
			currentSection = current;
		};
		const schedule = () => {
			frame ||= requestAnimationFrame(update);
		};
		update();
		addEventListener('scroll', schedule, { passive: true });
		addEventListener('resize', schedule);
		return () => {
			cancelAnimationFrame(frame);
			removeEventListener('scroll', schedule);
			removeEventListener('resize', schedule);
		};
	});

	/** Before any heading is reached, the first section if the photos start with one. */
	const pickerValue = $derived(
		(currentSection !== null ? sectionById.get(currentSection)?.title : null) ??
			groups[0]?.section?.title ??
			'Jump to…'
	);

	let now = $state(Date.now());
	onMount(() => {
		const timer = setInterval(() => (now = Date.now()), 60_000);
		return () => clearInterval(timer);
	});
	const expiry = $derived(expiryNotice(album.expiresAt, now));

	// Counted once the page is actually shown, so hovering a link that preloads it doesn't count.
	// After a navigation within the site, the referrer is the page before (document.referrer
	// still names whatever brought the visitor to the site in the first place).
	afterNavigate(({ from, to }) => {
		if (isAdmin || from?.url.pathname === to?.url.pathname) return;
		sendBeacon(`/${album.slug}/view`, visitDetails(from?.url));
	});

	const SORT_LABELS: Record<SortOrder, string> = {
		oldest: 'Oldest first',
		newest: 'Newest first',
		random: 'Random'
	};

	function extraParams(extra: Record<string, string> = {}) {
		return data.preview ? { preview: '1', ...extra } : extra;
	}

	function query(view: ViewQuery, extra: Record<string, string> = {}) {
		return viewQuery(view, { sort: album.sortOrder }, extraParams(extra));
	}

	function photoHref(photo: PhotoItem) {
		return `/${album.slug}/photo/${photo.id}${query(data.view)}`;
	}

	function setView(change: Partial<ViewQuery>) {
		const next: ViewQuery = { ...data.view, ...change };
		if (change.sort) {
			next.seed = change.sort === 'random' ? Math.floor(Math.random() * 2e9) + 1 : null;
		}
		goto(`/${album.slug}${query(next)}`, { replace: true, reset: false });
	}

	let pending: Promise<void> | null = null;

	/** Loads the next page, or `limit` photos; a load already under way is shared. */
	function loadMore(limit?: number): Promise<void> {
		if (!hasMore) return Promise.resolve();
		pending ??= fetchMore(limit).finally(() => (pending = null));
		return pending;
	}

	async function fetchMore(limit?: number) {
		loadingMore = true;
		loadError = null;
		try {
			const extra: Record<string, string> = { offset: String(photos.length) };
			if (limit) extra.limit = String(limit);
			const response = await fetch(`/${album.slug}/photos${query(data.view, extra)}`);
			if (!response.ok) throw new Error();
			const result: { photos: PhotoItem[]; total: number } = await response.json();
			const known = new Set(photos.map((p) => p.id));
			photos = [...photos, ...result.photos.filter((p) => !known.has(p.id))];
			total = result.total;
		} catch {
			loadError = 'Could not load more photos. Please try again.';
		} finally {
			loadingMore = false;
		}
	}

	/* --------------------------------------------------------------- lightbox */

	/**
	 * The viewer is only loaded once the page has settled (or when it's first opened), so its code
	 * and styles don't hold up the gallery's first paint.
	 */
	let lightboxModule: Promise<typeof import('./Lightbox.svelte')> | undefined;
	const loadLightbox = () =>
		(lightboxModule ??= import('./Lightbox.svelte').catch((error) => {
			lightboxModule = undefined; // Try again next time.
			throw error;
		}));
	/** Its code may have gone since a deploy: the address is the photo's by now, so load that page. */
	const openedLightbox = () =>
		loadLightbox().catch(() => {
			location.reload();
			return new Promise<never>(() => {});
		});
	onMount(() => {
		const warm = () => void loadLightbox().catch(() => {});
		if ('requestIdleCallback' in window) {
			const id = requestIdleCallback(warm, { timeout: 4000 });
			return () => cancelIdleCallback(id);
		}
		const timer = setTimeout(warm, 2000);
		return () => clearTimeout(timer);
	});

	const lightboxIndex = $derived(
		page.state.lightbox != null ? photos.findIndex((p) => p.id === page.state.lightbox) : -1
	);

	function openLightbox(index: number) {
		const photo = photos[index];
		goto(photoHref(photo), { shallow: true, state: { lightbox: photo.id } });
	}

	function navigateLightbox(index: number) {
		const photo = photos[index];
		if (!photo) return;
		goto(photoHref(photo), { shallow: true, replace: true, state: { lightbox: photo.id } });
		if (index >= photos.length - 4 && hasMore) loadMore();
	}

	function closeLightbox() {
		history.back();
	}

	/* -------------------------------------------------------------- selection */

	function toggle(photo: PhotoItem) {
		if (selected.has(photo.id)) selected.delete(photo.id);
		else selected.add(photo.id);
	}

	async function selectAll() {
		selectingAll = true;
		try {
			const response = await fetch(`/${album.slug}/photos${query(data.view, { ids: '1' })}`);
			if (!response.ok) throw new Error();
			const result: { ids: number[] } = await response.json();
			for (const id of result.ids) selected.add(id);
		} catch {
			for (const photo of photos) selected.add(photo.id);
		} finally {
			selectingAll = false;
		}
	}

	function exitSelection() {
		selecting = false;
		selected.clear();
	}

	/* -------------------------------------------------------------- downloads */

	/** The browser's download manager takes over, so the button only needs to acknowledge the click. */
	function startDownload(
		target: 'all' | 'selection' | number,
		query = '',
		body?: Record<string, string>
	) {
		if (started) return;
		nativeDownload(`/${album.slug}/download${query}`, body);
		started = target;
		setTimeout(() => (started = null), 3000);
	}

	function downloadSelected() {
		if (!selected.size) return;
		const ids = [...selected].join(',');
		// A selection that fits in a link can be resumed by the browser if the connection drops.
		if (ids.length <= 4000) startDownload('selection', `?ids=${ids}`);
		else startDownload('selection', '', { ids });
	}

	/*
	 * Floating Liquid Glass capsules (toolbars.md): each group is only as wide as its contents, and
	 * the photos show between and beneath them. Inside a capsule, controls are borderless, with one
	 * filled primary action (buttons.md › Style). On a phone the capsules merge into one glass panel
	 * (the toolbar row below), so they drop their own glass.
	 */
	const flag =
		'rounded-sm border border-warning px-2 py-[0.2rem] text-[0.6875rem] tracking-[0.15em] text-warning uppercase not-italic';
	const glassPanel =
		'border border-(--glass-edge) bg-(--glass-fill) [box-shadow:var(--glass-shine),0_6px_24px_rgba(0,0,0,0.08)] backdrop-filter-(--glass-blur)';
	const capsule = `flex min-h-12 items-center rounded-[calc(var(--radius)+4px)] p-1 ${glassPanel} max-[640px]:min-h-0 max-[640px]:rounded-none max-[640px]:border-0 max-[640px]:bg-transparent max-[640px]:p-0 max-[640px]:[box-shadow:none] max-[640px]:backdrop-filter-none`;
	// Inside the tools capsule: borderless, 40px tall (plain 44px icons on a phone).
	const toolButton =
		'min-h-10 px-4 coarse:min-h-10 max-[640px]:min-h-11 max-[640px]:min-w-11 max-[640px]:px-0';
	const quietButton = `${toolButton} border-transparent bg-transparent enabled-hover:bg-foreground/8 enabled-hover:text-foreground data-open:bg-foreground/8 data-open:text-foreground aria-pressed:border-transparent aria-pressed:bg-foreground/12`;
	// Icons only on a phone, so the picker and actions share one row; each keeps its spoken label.
	const toolLabel = 'max-[640px]:hidden';
	const previewSize =
		'relative aspect-square w-[clamp(58px,9vw,104px)] flex-none overflow-hidden rounded-(--photo-radius)';
	const loadMoreClass =
		'grid justify-items-center gap-[0.85rem] pt-[clamp(2.5rem,6vw,4rem)] text-[0.85rem] text-muted-foreground';
</script>

<header class="sticky top-0 z-40 border-b border-(--glass-edge) glass-surface">
	<div
		class="container grid h-16 grid-cols-[1fr_auto_1fr] items-center gap-4 max-[640px]:grid-cols-[auto_1fr]"
	>
		<Button href="/" aria-label="Back to {settings.siteTitle}" variant="link">
			<ArrowLeft size={14} />
			<span class="max-w-[22vw] truncate max-[640px]:hidden">{settings.siteTitle}</span>
		</Button>
		<span
			class="max-w-[40vw] truncate font-serif text-[1.05rem] max-[640px]:mr-6 max-[640px]:max-w-none max-[640px]:justify-self-center"
		>
			{album.title}
		</span>
		<span class="eyebrow justify-self-end text-[0.6875rem] max-[640px]:hidden">
			{plural(data.albumCount, 'photo')}
		</span>
	</div>
</header>

{#if isAdmin}
	<div
		class="container flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-dashed border-border-strong py-3 text-[0.8rem] text-muted-foreground [&>span]:inline-flex [&>span]:items-center [&>span]:gap-2"
	>
		{#if data.preview}
			<span><Eye size={14} /> Previewing as a visitor</span>
			<Button href="/{album.slug}" variant="link">Exit preview</Button>
		{:else}
			<span>
				You're viewing as the administrator
				{#if data.expired}<em class={flag}>Expired</em>{/if}
				{#if !album.isPublic}<em class={flag}>Private</em>{/if}
			</span>
			<span class="gap-6!">
				<Button href="/{album.slug}?preview=1" variant="link"><Eye size={14} /> Preview</Button>
				<Button href="/admin/albums/{album.id}" variant="link">
					<Pencil size={14} /> Edit album
				</Button>
			</span>
		{/if}
	</div>
{/if}

<main>
	<section
		class="container grid justify-items-start gap-[clamp(1rem,2.5vw,1.5rem)] pt-[clamp(1.75rem,8vw,6rem)] pb-[clamp(1.25rem,5vw,3.5rem)]"
	>
		<div class="eyebrow flex flex-wrap items-center gap-x-6 gap-y-3">
			{#if album.albumDate}<span>{formatDay(album.albumDate)}</span>{/if}
			<span>{plural(data.albumCount, 'photo')}</span>
			{#if expiry && !(adminView && data.expired)}
				<span
					class={[
						'inline-flex items-center gap-[0.6rem] rounded-sm border border-(--expiry-border) px-3 py-[0.4rem] text-(--expiry-color) [transition:color_0.6s_ease,border-color_0.6s_ease,background-color_0.6s_ease] max-[640px]:tracking-[0.12em] [&_svg]:flex-none',
						expiry.soon
							? 'bg-warning-soft [--expiry-border:color-mix(in_srgb,var(--warning)_50%,transparent)] [--expiry-color:var(--warning)]'
							: '[--expiry-border:var(--border-strong)] [--expiry-color:var(--text-muted)]'
					]}
				>
					<Clock size={13} />
					<!-- A hairline between the date and the time left, clipped away when the time left wraps onto its own line. -->
					<span class="overflow-hidden">
						<span
							class="ml-[calc(-1.2rem-1px)] flex flex-wrap gap-y-[0.3rem] [&>span]:ml-[0.6rem] [&>span]:border-l [&>span]:border-(--expiry-border) [&>span]:pl-[0.6rem]"
						>
							{#if expiry.expired}
								<span>Expired {expiry.until}</span>
							{:else}
								<span>Available until {expiry.until}</span>
								<span>{expiry.left}</span>
							{/if}
						</span>
					</span>
				</span>
			{/if}
		</div>
		<h1 class="fade-up max-w-[18ch] text-[clamp(2.2rem,7vw,5.5rem)] tracking-[-0.02em]">
			{album.title}
		</h1>
		{#if data.descriptionHtml}
			<div class="prose fade-up" style:animation-delay="0.1s">{@html data.descriptionHtml}</div>
		{/if}
	</section>

	{#if data.albumCount}
		<!--
			The functional layer: sections, filters, downloads and sort stay with you as the photos
			scroll. On a phone it's one glass panel: the section picker and the actions on one row,
			with any tag filters beneath.
		-->
		<!-- Whole pixels of padding, so the chips' edges land on pixel rows and repaint cleanly. -->
		<div
			class="sticky top-16 z-30 container mb-[clamp(0.25rem,2vw,1rem)] py-2.5"
			bind:this={toolbar}
		>
			<div
				class="flex flex-wrap items-center gap-2 max-[640px]:grid max-[640px]:grid-cols-[minmax(0,1fr)_auto] max-[640px]:gap-0 max-[640px]:rounded-[calc(var(--radius)+4px)] max-[640px]:border max-[640px]:border-(--glass-edge) max-[640px]:bg-(--glass-fill) max-[640px]:p-0.5 max-[640px]:[box-shadow:var(--glass-shine),0_6px_24px_rgba(0,0,0,0.08)] max-[640px]:backdrop-filter-(--glass-blur)"
			>
				{#if sectioned}
					{@const checked = currentSection ?? groups[0]?.section?.id ?? null}
					<div class="{capsule} min-w-0 flex-[0_1_auto]">
						<DropdownMenu.Root>
							<DropdownMenu.Trigger>
								{#snippet child({ props })}
									<button
										{...props}
										class="flex h-10 max-w-[22rem] min-w-0 cursor-pointer items-center gap-3 rounded-md border-0 bg-transparent pr-3 pl-4 text-left text-foreground transition-colors duration-200 ease-editorial hover:bg-foreground/8 max-[640px]:h-11 max-[640px]:w-full max-[640px]:max-w-none max-[640px]:pl-3 data-open:bg-foreground/8"
										aria-label="Section: {pickerValue}. Jump to another"
									>
										<!-- A small “Section” label over the one you're in, so it reads as a place in the gallery rather than another filter. -->
										<span class="grid min-w-0 leading-[1.15]">
											<span
												class="text-[0.6875rem] font-medium tracking-[0.14em] text-muted-foreground uppercase"
											>
												Section
											</span>
											<span class="truncate text-[0.88rem]">{pickerValue}</span>
										</span>
										<ChevronDown
											class="flex-none text-muted-foreground"
											size={16}
											strokeWidth={1.5}
										/>
									</button>
								{/snippet}
							</DropdownMenu.Trigger>
							<DropdownMenu.Content align="start" class="w-[min(20rem,calc(100vw-2rem))]">
								<DropdownMenu.Label>{plural(data.sections.length, 'section')}</DropdownMenu.Label>
								{#each data.sections as section (section.id)}
									<DropdownMenu.Item onSelect={() => jumpTo(section)}>
										<span class="grid size-[15px] flex-none place-items-center">
											{#if section.id === checked}<Check strokeWidth={1.5} />{/if}
										</span>
										<span class="min-w-0 flex-1 truncate">{section.title}</span>
										<span class="text-[0.78rem] text-muted-foreground tabular-nums">
											{section.count.toLocaleString('en-GB')}
										</span>
									</DropdownMenu.Item>
								{/each}
							</DropdownMenu.Content>
						</DropdownMenu.Root>
					</div>
				{:else}
					<span
						class="eyebrow hidden max-[640px]:block max-[640px]:self-center max-[640px]:pl-[0.85rem]"
					>
						{plural(data.albumCount, 'photo')}
					</span>
				{/if}
				{#if data.tags.length}
					<div
						class="{capsule} min-w-0 flex-[0_1_auto] gap-2 max-[640px]:col-span-full max-[640px]:mx-0.5 max-[640px]:mt-0.5 max-[640px]:border-t max-[640px]:border-(--glass-edge) max-[640px]:pt-1 max-[640px]:pb-0.5"
					>
						<span
							class="flex-none pl-[0.85rem] text-[0.6875rem] font-medium tracking-[0.14em] text-muted-foreground uppercase"
							aria-hidden="true"
						>
							Filter
						</span>
						<!-- Its edges fade (data-fade-start, data-fade-end) only while chips are hidden past them. -->
						<div
							class="no-scrollbar flex min-w-0 gap-0.5 overflow-x-auto [--fade-end:0px] [--fade-start:0px] data-fade-end:[--fade-end:32px] data-fade-start:[--fade-start:32px] [&:is([data-fade-start],[data-fade-end])]:[mask-image:linear-gradient(to_right,transparent,#000_var(--fade-start),#000_calc(100%_-_var(--fade-end)),transparent)]"
							role="group"
							aria-label="Filter by tag"
							{@attach edgeFade}
						>
							{#each data.tags as tag (tag.id)}
								{@const active = data.view.tag === tag.id}
								<button
									class={[
										'inline-flex h-10 flex-none cursor-pointer items-center rounded-md border-0 px-4 text-[0.82rem] font-normal tracking-normal normal-case transition-colors duration-200 ease-editorial',
										active
											? 'bg-selected text-selected-foreground'
											: 'bg-transparent text-foreground hover:bg-foreground/8'
									]}
									aria-pressed={active}
									onclick={() => setView({ tag: active ? null : tag.id })}
								>
									{tag.name}
								</button>
							{/each}
						</div>
						{#if data.view.tag}
							<Button
								onclick={() => setView({ tag: null })}
								variant="link"
								class="flex-none gap-[0.35rem] text-[0.6875rem] tracking-[0.14em]"
							>
								Clear <X size={13} strokeWidth={1.5} />
							</Button>
						{/if}
					</div>
				{/if}
				<div
					class="{capsule} ml-auto gap-0.5 max-[640px]:col-start-2 max-[640px]:row-start-1 max-[640px]:ml-0"
				>
					<Button
						onclick={() => startDownload('all')}
						disabled={!!started}
						aria-label={started === 'all' ? 'Download started' : 'Download all photos'}
						title="Download all"
						variant="accent"
						size="sm"
						class="{toolButton} max-[640px]:enabled:border-transparent max-[640px]:enabled:bg-transparent max-[640px]:enabled:text-highlight max-[640px]:enabled-hover:bg-foreground/8"
					>
						{#if started === 'all'}<Check size={16} />{:else}<Download size={16} />{/if}
						<span class={toolLabel}>
							{started === 'all' ? 'Download Started' : 'Download All'}
						</span>
					</Button>
					<Button
						aria-pressed={selecting}
						aria-label={selecting ? 'Cancel selection' : 'Select photos to download'}
						title={selecting ? 'Cancel selection' : 'Select photos'}
						onclick={() => (selecting ? exitSelection() : (selecting = true))}
						variant="secondary"
						size="sm"
						class={quietButton}
					>
						<SquareCheck size={16} />
						<span class={toolLabel}>{selecting ? 'Cancel Selection' : 'Select Photos'}</span>
					</Button>
					<DropdownMenu.Root>
						<DropdownMenu.Trigger>
							{#snippet child({ props })}
								<Button
									{...props}
									aria-label="Sort: {SORT_LABELS[data.view.sort]}"
									title="Sort"
									variant="secondary"
									size="sm"
									class={quietButton}
								>
									<ArrowDownUp size={16} />
									<span class={toolLabel}>{SORT_LABELS[data.view.sort]}</span>
								</Button>
							{/snippet}
						</DropdownMenu.Trigger>
						<DropdownMenu.Content align="end">
							<DropdownMenu.Label>Sort</DropdownMenu.Label>
							<DropdownMenu.RadioGroup
								value={data.view.sort}
								onValueChange={(value) => setView({ sort: value as SortOrder })}
							>
								{#each Object.entries(SORT_LABELS) as [value, label] (value)}
									<DropdownMenu.RadioItem {value} closeOnSelect>{label}</DropdownMenu.RadioItem>
								{/each}
							</DropdownMenu.RadioGroup>
						</DropdownMenu.Content>
					</DropdownMenu.Root>
				</div>
			</div>
		</div>
	{/if}

	<section class="container" aria-live="polite">
		{#if sectioned}
			{#each groups as group (group.section?.id ?? 'none')}
				{@const section = group.section}
				{@const open = !section || isOpen(section.id)}
				{#if section}
					<!-- Clears the sticky top bar and toolbar when jumped to. -->
					<header
						class="mb-5 grid scroll-mt-[140px] grid-cols-[minmax(0,1fr)_auto] items-end gap-x-6 gap-y-3 border-t pt-[clamp(1.25rem,2.5vw,1.75rem)] not-first:mt-[clamp(1.75rem,4vw,2.5rem)] max-[640px]:mb-4 max-[640px]:gap-x-4 max-[640px]:gap-y-2"
						id="section-{section.id}"
					>
						<button
							class="group/toggle grid min-w-0 cursor-pointer justify-items-start gap-3 border-0 bg-transparent p-0 text-left text-inherit max-[640px]:gap-[0.4rem]"
							aria-expanded={open}
							aria-controls="section-photos-{section.id}"
							onclick={() => toggleSection(section.id)}
						>
							<span class="eyebrow">{plural(section.count, 'photo')}</span>
							<span class="flex min-w-0 items-center gap-3">
								<h2 class="text-[clamp(1.7rem,3.6vw,2.6rem)] tracking-[-0.01em] wrap-anywhere">
									{section.title}
								</h2>
								<span
									class={[
										'grid flex-none text-muted-foreground transition-transform duration-500 ease-editorial group-hover/toggle:text-foreground',
										!open && '-rotate-90'
									]}
								>
									<ChevronDown size={18} />
								</span>
							</span>
						</button>
						<Button
							onclick={() => startDownload(section.id, `?section=${section.id}`)}
							disabled={!!started}
							variant="secondary"
							size="sm"
							class="max-[640px]:min-h-11 max-[640px]:min-w-11 max-[640px]:px-3"
							aria-label={started === section.id
								? 'Download started'
								: `Download ${plural(section.count, 'photo')} in ${section.title}`}
						>
							{#if started === section.id}<Check size={13} />{:else}<Download size={13} />{/if}
							<span class={toolLabel}>
								{started === section.id ? 'Download Started' : 'Download Section'}
							</span>
						</Button>
						{#if section.description}
							<p class="col-span-full m-0 max-w-[62ch] text-muted-foreground">
								{section.description}
							</p>
						{/if}
					</header>
				{/if}
				<div id={section ? `section-photos-${section.id}` : undefined}>
					{#if open}
						{#if group.photos.length}
							<PhotoGallery
								photos={group.photos}
								layout={album.layout}
								href={photoHref}
								onopen={(index) => openGroupPhoto(group, index)}
								{selecting}
								{selected}
								ontoggle={toggle}
								eagerCount={group.start === 0 ? 4 : 0}
							/>
						{/if}
						{#if loadTarget === group}
							<div class={loadMoreClass} bind:this={sentinel}>
								{@render loader(false, group.photos.length, group.count)}
							</div>
						{/if}
					{:else if section}
						<button
							class="group/preview flex w-full cursor-pointer gap-[clamp(0.25rem,0.5vw,0.4rem)] border-0 bg-transparent p-0 text-inherit"
							onclick={() => openSection(section.id)}
							aria-label="Show all {plural(section.count, 'photo')} in {section.title}"
						>
							{#each section.preview as photo (photo.id)}
								<!-- Four previews and “View all” fit across a 360px screen. -->
								<span class="photo-edge {previewSize} bg-placeholder max-[560px]:nth-[n+5]:hidden">
									<Img
										src={mediaUrl(photo, 'thumb')}
										srcset={thumbSrcset(photo, { crop: true })}
										sizes="clamp(58px, 9vw, 104px)"
										alt=""
										width={photo.w || undefined}
										height={photo.h || undefined}
										class="size-full object-cover group-hover/preview:data-loaded:scale-[1.04]"
									/>
									{#if photo.kind === 'video'}
										<span
											class="absolute bottom-1.5 left-1.5 grid size-5 place-items-center bg-black/50 text-white"
										>
											<Play size={12} strokeWidth={2} />
										</span>
									{/if}
								</span>
							{/each}
							<span
								class="eyebrow {previewSize} grid place-items-center border border-border-strong text-[0.6875rem] transition-[border-color] duration-300 ease-editorial group-hover/preview:border-foreground"
							>
								View all
							</span>
						</button>
					{/if}
				</div>
			{/each}
		{:else if photos.length}
			<PhotoGallery
				{photos}
				layout={album.layout}
				href={photoHref}
				onopen={openLightbox}
				{selecting}
				{selected}
				ontoggle={toggle}
			/>
		{:else}
			<div
				class="grid justify-items-center gap-4 rounded-md border px-4 py-20 text-center text-muted-foreground"
			>
				<ImageIcon size={28} strokeWidth={1} />
				{#if data.view.tag}
					<p>No photos have this tag yet.</p>
					<Button onclick={() => setView({ tag: null })} size="sm">Show all photos</Button>
				{:else}
					<p>There are no photos in this gallery yet.</p>
				{/if}
			</div>
		{/if}

		{#if photos.length && !sectioned}
			<div class={loadMoreClass} bind:this={sentinel}>{@render loader(true)}</div>
		{/if}
	</section>
</main>

{#snippet loader(showDone: boolean, shown = photos.length, of = total)}
	{#if hasMore}
		{#if loadError}
			<p class="error-text">{loadError}</p>
			<Button onclick={() => loadMore(loadLimit)} disabled={loadingMore}>Try again</Button>
		{:else}
			<p class="flex items-center gap-[0.6rem]" aria-live="polite">
				<span class="spinner"></span> Loading more photos…
			</p>
		{/if}
		<p>Showing {shown.toLocaleString()} of {of.toLocaleString()}</p>
	{:else if showDone}
		<p
			class="eyebrow flex items-center gap-4 before:h-px before:w-10 before:bg-border-strong before:content-[''] after:h-px after:w-10 after:bg-border-strong after:content-['']"
		>
			{total === 1 ? 'That’s the only photo' : `You’ve seen all ${total.toLocaleString()} photos`}
		</p>
	{/if}
{/snippet}

<SiteFooter copyright={settings.copyright} title={settings.siteTitle} {isAdmin} />

{#if selecting}
	<div
		class="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 z-60 w-[min(calc(100%-2rem),720px)] -translate-x-1/2 rounded-xl border border-(--glass-edge) bg-(--glass-fill) [box-shadow:var(--glass-shine),0_18px_50px_rgba(0,0,0,0.14)] backdrop-filter-(--glass-blur)"
		transition:fly={{ y: 80, duration: 300 }}
	>
		<div
			class="flex items-center justify-between gap-4 py-[0.7rem] pr-[0.7rem] pl-5 max-[560px]:flex-wrap max-[560px]:px-4 max-[560px]:py-3"
		>
			<span
				class="text-[0.85rem] whitespace-nowrap text-muted-foreground [&_strong]:font-semibold [&_strong]:text-foreground"
			>
				<strong>{selected.size.toLocaleString()}</strong> selected
			</span>
			<div
				class="flex items-center gap-[1.1rem] max-[560px]:w-full max-[560px]:justify-between max-[560px]:gap-3 [&_[data-variant=link]:disabled]:cursor-default [&_[data-variant=link]:disabled]:opacity-40"
			>
				<Button onclick={selectAll} disabled={selectingAll} variant="link">
					{selectingAll ? 'Selecting…' : 'Select all'}
				</Button>
				<Button onclick={() => selected.clear()} disabled={!selected.size} variant="link">
					Clear
				</Button>
				<Button
					onclick={downloadSelected}
					disabled={!selected.size || !!started}
					variant="accent"
					size="sm"
				>
					{#if started === 'selection'}<Check size={13} />{:else}<Download size={13} />{/if}
					{started === 'selection' ? 'Download Started' : 'Download selected'}
				</Button>
				<button
					class="grid size-11 cursor-pointer place-items-center rounded-md border-0 bg-transparent text-muted-foreground"
					onclick={exitSelection}
					aria-label="Exit selection mode"
				>
					<X size={18} strokeWidth={1.5} />
				</button>
			</div>
		</div>
	</div>
{/if}

{#if lightboxIndex >= 0}
	{#await openedLightbox() then { default: Lightbox }}
		<Lightbox
			{photos}
			index={lightboxIndex}
			{total}
			onclose={closeLightbox}
			onnavigate={navigateLightbox}
			onseen={(photo) => {
				if (!isAdmin) sendBeacon(`/${album.slug}/view`, { photo: photo.id });
			}}
		/>
	{/await}
{/if}
