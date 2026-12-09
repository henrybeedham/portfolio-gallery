<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { fly } from 'svelte/transition';
	import { SvelteSet } from 'svelte/reactivity';
	import { goto } from '$app/navigation';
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
	import Img from './Img.svelte';
	import PhotoGallery from './PhotoGallery.svelte';
	import SiteFooter from './SiteFooter.svelte';
	import { nativeDownload } from '#lib/download.js';
	import { expiryNotice, formatDay, mediaUrl, plural, thumbSrcset, viewQuery } from '#lib/utils.js';
	import type { AlbumViewData, PhotoItem, SortOrder, ViewQuery, ViewSection } from '#lib/types.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { NativeSelect } from '#lib/components/ui/native-select/index.js';

	let { data }: { data: AlbumViewData } = $props();

	/**
	 * Fades the chip row's edges only on the side where chips are scrolled out of sight, so a row
	 * that fits is never dimmed.
	 */
	function edgeFade(node: HTMLElement) {
		const update = () => {
			const hidden = node.scrollWidth - node.clientWidth - node.scrollLeft;
			node.classList.toggle('fade-start', node.scrollLeft > 1);
			node.classList.toggle('fade-end', hidden > 1);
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
	const adminView = $derived(data.isAdmin && !data.preview);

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
		document
			.getElementById(`section-${section.id}`)
			?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}

	let now = $state(Date.now());
	onMount(() => {
		const timer = setInterval(() => (now = Date.now()), 60_000);
		return () => clearInterval(timer);
	});
	const expiry = $derived(expiryNotice(album.expiresAt, now));

	// Counted once the page is actually shown, so hovering a link that preloads it doesn't count.
	const slug = $derived(album.slug);
	$effect(() => {
		if (!data.isAdmin) fetch(`/${slug}/view`, { method: 'POST', keepalive: true }).catch(() => {});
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
	const loadLightbox = () => (lightboxModule ??= import('./Lightbox.svelte'));
	onMount(() => {
		const warm = () => void loadLightbox();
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
</script>

<header class="topbar">
	<div class="inner container">
		<Button href="/" aria-label="Back to {settings.siteTitle}" variant="link">
			<ArrowLeft size={14} /> <span class="home-label">{settings.siteTitle}</span>
		</Button>
		<span class="top-title">{album.title}</span>
		<span class="top-count eyebrow">{plural(data.albumCount, 'photo')}</span>
	</div>
</header>

{#if data.isAdmin}
	<div class="admin-bar container">
		{#if data.preview}
			<span><Eye size={14} /> Previewing as a visitor</span>
			<Button href="/{album.slug}" variant="link">Exit preview</Button>
		{:else}
			<span>
				You're viewing as the administrator
				{#if data.expired}<em class="flag">Expired</em>{/if}
				{#if !album.isPublic}<em class="flag">Private</em>{/if}
			</span>
			<span class="admin-links">
				<Button href="/{album.slug}?preview=1" variant="link"><Eye size={14} /> Preview</Button>
				<Button href="/admin/albums/{album.id}" variant="link">
					<Pencil size={14} /> Edit album
				</Button>
			</span>
		{/if}
	</div>
{/if}

<main>
	<section class="intro container">
		<div class="meta eyebrow">
			{#if album.albumDate}<span>{formatDay(album.albumDate)}</span>{/if}
			<span>{plural(data.albumCount, 'photo')}</span>
			{#if expiry && !(adminView && data.expired)}
				<span class="expiry" class:soon={expiry.soon}>
					<Clock size={13} />
					<span class="expiry-text">
						<span class="expiry-parts">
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
		<h1 class="fade-up">{album.title}</h1>
		{#if data.descriptionHtml}
			<div class="prose fade-up" style:animation-delay="0.1s">{@html data.descriptionHtml}</div>
		{/if}
		{#if sectioned && data.tags.length}
			<nav class="fade-up section-contents" style:animation-delay="0.3s" aria-label="Sections">
				<span class="eyebrow">In this gallery</span>
				<ul>
					{#each data.sections as section (section.id)}
						<li>
							<Button onclick={() => jumpTo(section)} variant="link">
								{section.title}
							</Button>
						</li>
					{/each}
				</ul>
			</nav>
		{/if}
	</section>

	{#if data.albumCount}
		<!-- The functional layer: filters, downloads and sort stay with you as the photos scroll. -->
		<div class="toolbar container">
			<div class="toolbar-bar">
				{#if data.tags.length}
					<div class="filters capsule">
						<div class="tags" role="group" aria-label="Filter by tag" {@attach edgeFade}>
							{#each data.tags as tag (tag.id)}
								{@const active = data.view.tag === tag.id}
								<button
									class="chip"
									class:active
									aria-pressed={active}
									onclick={() => setView({ tag: active ? null : tag.id })}
								>
									{tag.name}
								</button>
							{/each}
						</div>
						{#if data.view.tag}
							<Button onclick={() => setView({ tag: null })} variant="link" class="clear">
								Clear <X size={13} strokeWidth={1.5} />
							</Button>
						{/if}
					</div>
				{:else if sectioned}
					<!-- With no tags to filter by, the section links take their place in the sticky bar. -->
					<nav class="tags jump capsule" aria-label="Sections" {@attach edgeFade}>
						{#each data.sections as section (section.id)}
							<button class="chip" onclick={() => jumpTo(section)}>{section.title}</button>
						{/each}
					</nav>
				{/if}
				<div class="tools capsule">
					<Button
						onclick={() => startDownload('all')}
						disabled={!!started}
						aria-label={started === 'all' ? 'Download started' : 'Download all photos'}
						variant="accent"
						size="sm"
					>
						{#if started === 'all'}<Check size={14} />{:else}<Download size={14} />{/if}
						<span class="tool-label">
							{started === 'all' ? 'Download Started' : 'Download All'}
						</span>
					</Button>
					<Button
						aria-pressed={selecting}
						aria-label={selecting ? 'Cancel selection' : 'Select photos to download'}
						onclick={() => (selecting ? exitSelection() : (selecting = true))}
						variant="secondary"
						size="sm"
					>
						<SquareCheck size={14} />
						<span class="tool-label">{selecting ? 'Cancel Selection' : 'Select Photos'}</span>
					</Button>
					<label class="sort">
						<span class="visually-hidden">Sort</span>
						<NativeSelect
							value={data.view.sort}
							onchange={(event) => setView({ sort: event.currentTarget.value as SortOrder })}
						>
							{#each Object.entries(SORT_LABELS) as [value, label] (value)}
								<option {value}>{label}</option>
							{/each}
						</NativeSelect>
					</label>
				</div>
			</div>
		</div>
	{/if}

	<section class="photos container" aria-live="polite">
		{#if sectioned}
			{#each groups as group (group.section?.id ?? 'none')}
				{@const section = group.section}
				{@const open = !section || isOpen(section.id)}
				{#if section}
					<header class="section-head" id="section-{section.id}">
						<button
							class="section-toggle"
							aria-expanded={open}
							aria-controls="section-photos-{section.id}"
							onclick={() => toggleSection(section.id)}
						>
							<span class="eyebrow">{plural(section.count, 'photo')}</span>
							<span class="section-title">
								<h2>{section.title}</h2>
								<span class="chevron" class:closed={!open}><ChevronDown size={18} /></span>
							</span>
						</button>
						<Button
							onclick={() => startDownload(section.id, `?section=${section.id}`)}
							disabled={!!started}
							variant="secondary"
							size="sm"
							class="section-download"
							aria-label={started === section.id
								? 'Download started'
								: `Download ${plural(section.count, 'photo')} in ${section.title}`}
						>
							{#if started === section.id}<Check size={13} />{:else}<Download size={13} />{/if}
							<span class="tool-label">
								{started === section.id ? 'Download Started' : 'Download Section'}
							</span>
						</Button>
						{#if section.description}
							<p class="section-description">{section.description}</p>
						{/if}
					</header>
				{/if}
				<div class="section-photos" id={section ? `section-photos-${section.id}` : undefined}>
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
							<div class="load-more" bind:this={sentinel}>
								{@render loader(false, group.photos.length, group.count)}
							</div>
						{/if}
					{:else if section}
						<button
							class="preview"
							onclick={() => openSection(section.id)}
							aria-label="Show all {plural(section.count, 'photo')} in {section.title}"
						>
							{#each section.preview as photo (photo.id)}
								<span class="preview-tile photo-edge">
									<Img
										src={mediaUrl(photo, 'thumb')}
										srcset={thumbSrcset(photo, { crop: true })}
										sizes="clamp(58px, 9vw, 104px)"
										alt=""
										width={photo.w || undefined}
										height={photo.h || undefined}
									/>
									{#if photo.kind === 'video'}
										<span class="preview-play"><Play size={12} strokeWidth={2} /></span>
									{/if}
								</span>
							{/each}
							<span class="preview-more eyebrow">View all</span>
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
			<div class="empty">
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
			<div class="load-more" bind:this={sentinel}>{@render loader(true)}</div>
		{/if}
	</section>
</main>

{#snippet loader(showDone: boolean, shown = photos.length, of = total)}
	{#if hasMore}
		{#if loadError}
			<p class="error-text">{loadError}</p>
			<Button onclick={() => loadMore(loadLimit)} disabled={loadingMore}>Try again</Button>
		{:else}
			<p class="loading" aria-live="polite">
				<span class="spinner"></span> Loading more photos…
			</p>
		{/if}
		<p>Showing {shown.toLocaleString()} of {of.toLocaleString()}</p>
	{:else if showDone}
		<p class="done eyebrow">
			{total === 1 ? 'That’s the only photo' : `You’ve seen all ${total.toLocaleString()} photos`}
		</p>
	{/if}
{/snippet}

<SiteFooter copyright={settings.copyright} title={settings.siteTitle} isAdmin={data.isAdmin} />

{#if selecting}
	<div class="selection-bar" transition:fly={{ y: 80, duration: 300 }}>
		<div class="selection-inner">
			<span class="selection-count">
				<strong>{selected.size.toLocaleString()}</strong> selected
			</span>
			<div class="selection-actions">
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
				<button class="close" onclick={exitSelection} aria-label="Exit selection mode">
					<X size={18} strokeWidth={1.5} />
				</button>
			</div>
		</div>
	</div>
{/if}

{#if lightboxIndex >= 0}
	{#await loadLightbox() then { default: Lightbox }}
		<Lightbox
			{photos}
			index={lightboxIndex}
			{total}
			onclose={closeLightbox}
			onnavigate={navigateLightbox}
		/>
	{/await}
{/if}

<style>
	.topbar {
		position: sticky;
		top: 0;
		z-index: 40;
		background: var(--glass-fill);
		-webkit-backdrop-filter: var(--glass-blur);
		backdrop-filter: var(--glass-blur);
		border-bottom: 1px solid var(--glass-edge);
		box-shadow: var(--glass-shine);
	}

	.topbar .inner {
		display: grid;
		grid-template-columns: 1fr auto 1fr;
		align-items: center;
		gap: 1rem;
		height: 64px;
	}

	.top-title {
		font-family: var(--font-serif);
		font-size: 1.05rem;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		max-width: 40vw;
	}

	.top-count {
		justify-self: end;
		font-size: 0.6875rem;
	}

	.home-label {
		max-width: 22vw;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	@media (max-width: 640px) {
		.home-label,
		.top-count {
			display: none;
		}

		.topbar .inner {
			grid-template-columns: auto 1fr;
		}

		.top-title {
			max-width: none;
			justify-self: center;
			margin-right: 1.5rem;
		}
	}

	.admin-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem 1.5rem;
		padding-block: 0.75rem;
		font-size: 0.8rem;
		color: var(--text-muted);
		border-bottom: 1px dashed var(--border-strong);
	}

	.admin-bar span {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
	}

	.admin-links {
		gap: 1.5rem !important;
	}

	.flag {
		font-style: normal;
		font-size: 0.6875rem;
		letter-spacing: 0.15em;
		text-transform: uppercase;
		padding: 0.2rem 0.5rem;
		border: 1px solid var(--warning);
		border-radius: var(--radius-sm);
		color: var(--warning);
	}

	.intro {
		display: grid;
		gap: clamp(1rem, 2.5vw, 1.5rem);
		justify-items: start;
		padding-block: clamp(1.75rem, 8vw, 6rem) clamp(1.25rem, 5vw, 3.5rem);
	}

	.meta {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem 1.5rem;
	}

	.expiry {
		--expiry-color: var(--text-muted);
		--expiry-border: var(--border-strong);
		display: inline-flex;
		align-items: center;
		gap: 0.6rem;
		padding: 0.4rem 0.75rem;
		border: 1px solid var(--expiry-border);
		border-radius: var(--radius-sm);
		color: var(--expiry-color);
		transition:
			color 0.6s ease,
			border-color 0.6s ease,
			background-color 0.6s ease;
	}

	.expiry.soon {
		--expiry-color: var(--warning);
		--expiry-border: color-mix(in srgb, var(--warning) 50%, transparent);
		background: var(--warning-soft);
	}

	.expiry :global(svg) {
		flex: none;
	}

	@media (max-width: 640px) {
		.expiry {
			letter-spacing: 0.12em;
		}
	}

	/* A hairline between the date and the time left, clipped away when the time left wraps
	   onto its own line. */
	.expiry-text {
		overflow: hidden;
	}

	.expiry-parts {
		display: flex;
		flex-wrap: wrap;
		row-gap: 0.3rem;
		margin-left: calc(-1.2rem - 1px);
	}

	.expiry-parts > span {
		margin-left: 0.6rem;
		padding-left: 0.6rem;
		border-left: 1px solid var(--expiry-border);
	}

	h1 {
		font-size: clamp(2.2rem, 7vw, 5.5rem);
		letter-spacing: -0.02em;
		max-width: 18ch;
	}

	.toolbar {
		position: sticky;
		top: 64px;
		z-index: 30;
		/* Whole pixels, so the chips' edges land on pixel rows and repaint cleanly. */
		padding-block: 10px;
		margin-bottom: clamp(0.25rem, 2vw, 1rem);
	}

	/*
	 * Floating Liquid Glass capsules (toolbars.md): each group is only as wide as its contents, and
	 * the photos show between and beneath them. Inside a capsule, controls are borderless, with one
	 * filled primary action (buttons.md › Style).
	 */
	.toolbar-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
	}

	.capsule {
		display: flex;
		align-items: center;
		min-height: 48px;
		padding: 4px;
		border: 1px solid var(--glass-edge);
		border-radius: calc(var(--radius) + 4px);
		background: var(--glass-fill);
		-webkit-backdrop-filter: var(--glass-blur);
		backdrop-filter: var(--glass-blur);
		box-shadow:
			var(--glass-shine),
			0 6px 24px rgba(0, 0, 0, 0.08);
	}

	.filters.capsule,
	.jump.capsule {
		flex: 0 1 auto;
		min-width: 0;
	}

	.tools {
		gap: 2px;
		margin-left: auto;
	}

	.tools :global([data-slot='button']) {
		min-height: 40px;
		padding-inline: 1rem;
	}

	.tools :global([data-slot='button'][data-variant='secondary']),
	.tools .sort :global(select) {
		border-color: transparent;
		background-color: transparent;
	}

	.tools :global([data-slot='button'][data-variant='secondary']:hover:not(:disabled)),
	.tools .sort :global(select:hover) {
		color: var(--text);
		background-color: color-mix(in srgb, var(--text) 8%, transparent);
	}

	.tools :global([data-slot='button'][aria-pressed='true']) {
		background-color: color-mix(in srgb, var(--text) 12%, transparent);
		border-color: transparent;
	}

	/*
	 * Inside glass, chips are plain text like the buttons beside them, with no fill of their own:
	 * the glass is the container (materials.md). Hover gets the same soft fill as the tools, and the
	 * chosen tag takes the accent. Corners are concentric with the capsule's (its radius less the 4px
	 * padding), and they're as tall as the tools, so the capsules line up.
	 */
	.capsule .chip {
		height: 40px;
		padding: 0 1rem;
		border: 0;
		border-radius: var(--radius);
		background: transparent;
		color: var(--text);
		font-size: 0.82rem;
		font-weight: 400;
		letter-spacing: 0;
		text-transform: none;
	}

	.capsule .chip:hover {
		background: color-mix(in srgb, var(--text) 8%, transparent);
	}

	.capsule .chip.active {
		background: var(--accent);
		color: var(--accent-text);
	}

	.capsule .tags {
		gap: 2px;
		padding-right: 0;
	}

	@media (max-width: 640px) {
		/* Icons only, so the actions and sort fit on one row; each keeps its spoken label. */
		.tool-label {
			display: none;
		}

		.tools :global([data-slot='button']) {
			min-width: 44px;
			min-height: 44px;
			padding-inline: 0.75rem;
		}

		/* On a phone the groups share one glass panel: actions on top, then the chips. */
		.toolbar-bar {
			flex-direction: column;
			align-items: stretch;
			gap: 0;
			padding: 4px;
			border: 1px solid var(--glass-edge);
			border-radius: calc(var(--radius) + 4px);
			background: var(--glass-fill);
			-webkit-backdrop-filter: var(--glass-blur);
			backdrop-filter: var(--glass-blur);
			box-shadow:
				var(--glass-shine),
				0 6px 24px rgba(0, 0, 0, 0.08);
		}

		.toolbar-bar > .capsule {
			min-height: 0;
			padding: 0;
			border: 0;
			border-radius: 0;
			background: none;
			-webkit-backdrop-filter: none;
			backdrop-filter: none;
			box-shadow: none;
		}

		.tools {
			order: -1;
			margin-left: 0;
		}

		.tools .sort {
			margin-left: auto;
		}

		.toolbar-bar > .filters,
		.toolbar-bar > .jump {
			margin-top: 4px;
			padding: 6px 0 2px 2px;
			border-top: 1px solid var(--glass-edge);
		}
	}

	.filters {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-width: 0;
	}

	.tags {
		--fade-start: 0px;
		--fade-end: 0px;
		display: flex;
		gap: 0.4rem;
		overflow-x: auto;
		scrollbar-width: none;
		min-width: 0;
	}

	/* Set by edgeFade only while chips are hidden past that edge. */
	.tags:global(.fade-start) {
		--fade-start: 32px;
	}

	.tags:global(.fade-end) {
		--fade-end: 32px;
	}

	.tags:global(.fade-start),
	.tags:global(.fade-end) {
		mask-image: linear-gradient(
			to right,
			transparent,
			#000 var(--fade-start),
			#000 calc(100% - var(--fade-end)),
			transparent
		);
	}

	.filters :global(.clear) {
		flex: none;
		gap: 0.35rem;
		font-size: 0.6875rem;
		letter-spacing: 0.14em;
	}

	.capsule :global(.clear) {
		padding-right: 0.75rem;
	}

	.chip {
		flex: none;
		display: inline-flex;
		align-items: center;
		/* A whole-pixel height (centred in the 36px row) keeps the edges on pixel rows: with
		   fractional ones the browser could leave a stale line behind when a chip is deselected. */
		height: 32px;
		padding: 0 0.95rem;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		background: transparent;
		font-size: 0.6875rem;
		font-weight: 500;
		letter-spacing: 0.14em;
		text-transform: uppercase;
		cursor: pointer;
		transition:
			background-color 0.2s var(--ease),
			color 0.2s var(--ease),
			border-color 0.2s var(--ease);
	}

	.chip:hover {
		border-color: var(--text);
	}

	.chip.active {
		background: var(--accent);
		border-color: var(--accent);
		color: var(--accent-text);
	}

	.sort {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		flex: none;
	}

	.sort :global([data-slot='native-select-wrapper']) {
		width: auto;
	}

	.sort :global(select) {
		min-height: 40px;
		width: auto;
		padding-block: 0.35rem;
		font-size: 0.82rem;
		background-color: transparent;
	}

	.section-contents {
		display: grid;
		gap: 0.6rem;
		margin-top: 0.75rem;
	}

	.section-contents ul {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 1.5rem;
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.jump {
		align-items: center;
	}

	.section-head {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: end;
		gap: 0.75rem 1.5rem;
		padding-top: clamp(1.25rem, 2.5vw, 1.75rem);
		margin-bottom: 1.25rem;
		border-top: 1px solid var(--border);
		/* Clears the sticky top bar and toolbar when jumped to. */
		scroll-margin-top: 140px;
	}

	.section-photos + .section-head {
		margin-top: clamp(1.75rem, 4vw, 2.5rem);
	}

	.section-toggle {
		display: grid;
		gap: 0.75rem;
		justify-items: start;
		min-width: 0;
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		text-align: left;
		cursor: pointer;
	}

	.section-title {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		min-width: 0;
	}

	.section-title h2 {
		font-size: clamp(1.7rem, 3.6vw, 2.6rem);
		letter-spacing: -0.01em;
		overflow-wrap: anywhere;
	}

	.chevron {
		display: grid;
		flex: none;
		color: var(--text-muted);
		transition: transform 0.5s var(--ease);
	}

	.chevron.closed {
		transform: rotate(-90deg);
	}

	.section-toggle:hover .chevron {
		color: var(--text);
	}

	.preview {
		display: flex;
		gap: clamp(0.25rem, 0.5vw, 0.4rem);
		width: 100%;
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		cursor: pointer;
	}

	.preview-tile,
	.preview-more {
		position: relative;
		flex: none;
		width: clamp(58px, 9vw, 104px);
		aspect-ratio: 1;
		overflow: hidden;
		border-radius: var(--photo-radius);
		background: var(--placeholder);
	}

	.preview-tile :global(img) {
		width: 100%;
		height: 100%;
		object-fit: cover;
		transition: transform 0.8s var(--ease);
	}

	.preview:hover .preview-tile :global(img.loaded) {
		transform: scale(1.04);
	}

	.preview-play {
		position: absolute;
		left: 6px;
		bottom: 6px;
		display: grid;
		place-items: center;
		width: 20px;
		height: 20px;
		background: rgba(0, 0, 0, 0.5);
		color: #fff;
	}

	.preview-more {
		display: grid;
		place-items: center;
		background: none;
		border: 1px solid var(--border-strong);
		font-size: 0.6875rem;
		transition: border-color 0.3s var(--ease);
	}

	.preview:hover .preview-more {
		border-color: var(--text);
	}

	/* Four previews and “View all” fit across a 360px screen. */
	@media (max-width: 560px) {
		.preview-tile:nth-child(n + 5) {
			display: none;
		}
	}

	.section-description {
		grid-column: 1 / -1;
		max-width: 62ch;
		margin: 0;
		color: var(--text-muted);
	}

	/* On a phone the section's download is an icon beside its title, so the photos start sooner. */
	@media (max-width: 640px) {
		.section-head {
			gap: 0.5rem 1rem;
			margin-bottom: 1rem;
		}

		.section-toggle {
			gap: 0.4rem;
		}

		.section-head :global(.section-download) {
			min-width: 44px;
			min-height: 44px;
			padding-inline: 0.75rem;
		}
	}

	.empty {
		display: grid;
		justify-items: center;
		gap: 1rem;
		padding: 5rem 1rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		color: var(--text-muted);
		text-align: center;
	}

	.load-more {
		display: grid;
		justify-items: center;
		gap: 0.85rem;
		padding-top: clamp(2.5rem, 6vw, 4rem);
		font-size: 0.85rem;
		/* Muted rather than subtle: the subtle colour is too faint for text this small to read. */
		color: var(--text-muted);
	}

	.loading {
		display: flex;
		align-items: center;
		gap: 0.6rem;
	}

	.done {
		display: flex;
		align-items: center;
		gap: 1rem;
	}

	.done::before,
	.done::after {
		content: '';
		width: 40px;
		height: 1px;
		background: var(--border-strong);
	}

	.selection-bar {
		position: fixed;
		left: 50%;
		bottom: max(1rem, env(safe-area-inset-bottom));
		z-index: 60;
		translate: -50% 0;
		width: min(calc(100% - 2rem), 720px);
		border: 1px solid var(--glass-edge);
		border-radius: calc(var(--radius) * 1.5);
		background: var(--glass-fill);
		-webkit-backdrop-filter: var(--glass-blur);
		backdrop-filter: var(--glass-blur);
		box-shadow:
			var(--glass-shine),
			0 18px 50px rgba(0, 0, 0, 0.14);
	}

	.selection-inner {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		padding: 0.7rem 0.7rem 0.7rem 1.25rem;
	}

	.selection-count {
		font-size: 0.85rem;
		color: var(--text-muted);
		white-space: nowrap;
	}

	.selection-count strong {
		color: var(--text);
		font-weight: 600;
	}

	.selection-actions {
		display: flex;
		align-items: center;
		gap: 1.1rem;
	}

	.selection-actions :global([data-variant='link']:disabled) {
		opacity: 0.4;
		cursor: default;
	}

	.close {
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		border: 0;
		border-radius: var(--radius);
		background: none;
		cursor: pointer;
		color: var(--text-muted);
	}

	@media (max-width: 560px) {
		.selection-inner {
			flex-wrap: wrap;
			padding: 0.75rem 1rem;
		}

		.selection-actions {
			width: 100%;
			justify-content: space-between;
			gap: 0.75rem;
		}
	}
</style>
