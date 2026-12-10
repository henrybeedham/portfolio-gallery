<script lang="ts">
	import { listUrl } from '#lib/components/admin/list-memory.js';
	import { goto, invalidate } from '$app/navigation';
	import BackLink from '#lib/components/admin/BackLink.svelte';
	import Copy from '@lucide/svelte/icons/copy';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import Eye from '@lucide/svelte/icons/eye';
	import Download from '@lucide/svelte/icons/download';
	import Lock from '@lucide/svelte/icons/lock';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Briefcase from '@lucide/svelte/icons/briefcase';
	import ImageIcon from '@lucide/svelte/icons/image';
	import Info from '@lucide/svelte/icons/info';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import LineChart from '#lib/components/charts/LineChart.svelte';
	import BarList from '#lib/components/charts/BarList.svelte';
	import AlbumForm from '#lib/components/admin/AlbumForm.svelte';
	import PhotoManager from '#lib/components/admin/PhotoManager.svelte';
	import Maintenance from '#lib/components/admin/Maintenance.svelte';
	import { api, feedback } from '#lib/components/admin/feedback.svelte.js';
	import {
		expiryLabel,
		formatBytes,
		formatDateTime,
		formatDay,
		formatShortDay,
		mediaUrl,
		plural
	} from '#lib/utils.js';
	import type { PageProps } from './$types';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Tabs from '#lib/components/ui/tabs/index.js';

	let { data, form }: PageProps = $props();

	type Tab = 'photos' | 'details' | 'sharing' | 'maintenance';
	let tab = $state<Tab>('photos');

	const album = $derived(data.album);
	const publicUrl = $derived(`${data.origin}/${album.slug}`);

	/** Charts, sources and favourites, unless Analytics is off (Settings → Features). */
	const analytics = $derived(data.settings.features.analytics);
	const tabs: { id: Tab; label: string }[] = $derived([
		{ id: 'photos', label: 'Photos' },
		{ id: 'details', label: 'Details' },
		{ id: 'sharing', label: analytics ? 'Sharing & analytics' : 'Sharing' },
		{ id: 'maintenance', label: 'Maintenance' }
	]);

	const cover = $derived(data.photos.find((photo) => photo.id === album.effectiveCoverId));
	const chosenCover = $derived(
		album.coverPhotoId !== null && album.coverPhotoId === album.effectiveCoverId
	);
	const downloads = $derived(album.photoDownloads + album.albumDownloads);

	interface Note {
		tone: 'warn' | 'info';
		text: string;
		action?: { label: string; run: () => void };
	}

	const notes = $derived.by(() => {
		const list: Note[] = [];
		const toDetails = { label: 'Change Expiry', run: () => (tab = 'details') };
		if (album.expired) {
			list.push({
				tone: 'warn',
				text: `Expired on ${formatDateTime(album.expiresAt)}. Visitors can no longer open it.`,
				action: toDetails
			});
		} else if (album.expiresAt && expiryLabel(album.expiresAt)) {
			list.push({
				tone: 'info',
				text: `${expiryLabel(album.expiresAt)}, on ${formatDateTime(album.expiresAt)}.`,
				action: toDetails
			});
		}
		if (!album.isPublic) {
			list.push({
				tone: 'warn',
				text: 'Private. Only you can open it until it’s made public.',
				action: { label: 'Make Public', run: () => setPublic(true) }
			});
		}
		if (!data.stats.count) {
			list.push({
				tone: 'info',
				text: 'No photos yet. Drop some on the Photos tab, or import them from the server folder under Maintenance.'
			});
		} else if (!chosenCover) {
			list.push({
				tone: 'info',
				text: 'No cover chosen, so the first photo stands in. Use the star on any photo to pick one.',
				action: { label: 'Choose Cover', run: () => (tab = 'photos') }
			});
		}
		return list;
	});

	const activity = $derived(data.activity);
	const audience = $derived(data.audience);

	/** “within the hour”, “5 hours later”, “3 days later”. */
	function later(hours: number | null) {
		if (hours === null) return null;
		if (hours < 1) return 'within the hour';
		if (hours < 48) return `${plural(Math.round(hours), 'hour')} later`;
		return `${plural(Math.round(hours / 24), 'day')} later`;
	}

	const engagement = $derived.by(() => {
		if (!audience.publishedAt) return 'Not published yet: it needs to be public and have photos.';
		const parts = [`Published ${formatDateTime(audience.publishedAt)}`];
		const view = later(audience.hoursToView);
		const download = later(audience.hoursToDownload);
		parts.push(view ? `first opened ${view}` : 'not opened yet');
		if (download) parts.push(`first downloaded from ${download}`);
		return parts.join(', ') + '.';
	});
	const viewPoints = $derived(
		activity.map((d) => ({ key: d.day, label: formatShortDay(d.day), value: d.views }))
	);
	const downloadPoints = $derived(
		activity.map((d) => ({ key: d.day, label: formatShortDay(d.day), value: d.downloads }))
	);
	const periodViews = $derived(activity.reduce((sum, d) => sum + d.views, 0));
	const periodDownloads = $derived(activity.reduce((sum, d) => sum + d.downloads, 0));
	const periodLabel = $derived(
		activity.length >= 90
			? 'Last 90 days'
			: `Since ${formatShortDay(activity[0]?.day ?? album.createdAt)}`
	);

	let publishing = $state(false);
	async function setPublic(isPublic: boolean) {
		publishing = true;
		try {
			await api(`/admin/api/albums/${album.id}`, { action: 'set-public', isPublic });
			await invalidate('admin:album');
			feedback.toast(isPublic ? 'Album is now public' : 'Album is now private');
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		} finally {
			publishing = false;
		}
	}

	async function copyLink() {
		try {
			await navigator.clipboard.writeText(publicUrl);
			feedback.toast('Link copied to clipboard');
		} catch {
			feedback.toast('Could not access the clipboard', 'error');
		}
	}

	async function clearAnalytics() {
		const ok = await feedback.confirm({
			title: 'Clear analytics?',
			message:
				'Page views and download counts for this album and its photos will be reset to zero.',
			confirmLabel: 'Clear analytics',
			danger: true
		});
		if (!ok) return;
		try {
			await api(`/admin/api/albums/${album.id}`, { action: 'clear-analytics' });
			await invalidate('admin:album');
			feedback.toast('Analytics cleared');
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		}
	}

	async function deleteAlbum() {
		const ok = await feedback.confirm({
			title: `Delete “${album.title}”?`,
			message: `This permanently deletes the album and all ${data.stats.count} photos, including the original files.`,
			confirmLabel: 'Delete album',
			danger: true
		});
		if (!ok) return;
		try {
			await api(`/admin/api/albums/${album.id}`, undefined, 'DELETE');
			feedback.toast(`Deleted “${album.title}”`);
			await goto(listUrl('galleries'));
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		}
	}

	const card = 'mb-5 grid gap-4 rounded-md border bg-card p-6 [&_h3]:text-[1.35rem]';
	// The figures under the title: four across, two when the title column is narrow.
	const statCell =
		'grid gap-[0.35rem] px-4 py-[0.9rem] not-first:border-l first:pl-0 @max-[640px]:nth-3:border-l-0 @max-[640px]:nth-3:pl-0 @max-[640px]:nth-[n+3]:border-t';
	const chartTitle =
		'mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 font-sans text-[0.7rem] font-medium tracking-[0.16em] uppercase [&>span]:tracking-[0.06em] [&>span]:text-subtle [&>span]:normal-case';
</script>

<svelte:head>
	<title>{album.title} — Admin</title>
</svelte:head>

{#key album.id}
	<BackLink list="galleries" label="Galleries" />

	<header
		class="mt-5 mb-6 grid grid-cols-[minmax(180px,300px)_minmax(0,1fr)] items-stretch gap-8 max-[720px]:grid-cols-1 max-[720px]:gap-5"
	>
		<button
			class="group relative grid aspect-[4/5] max-h-[340px] w-full cursor-pointer place-items-center overflow-hidden rounded-(--photo-radius) border bg-placeholder p-0 text-subtle max-[720px]:aspect-[3/2] max-[720px]:max-h-[260px]"
			onclick={() => (tab = 'photos')}
			aria-label={cover ? 'Cover photo; go to photos' : 'No photos yet; go to photos'}
		>
			{#if cover}
				<img
					class="size-full object-cover transition-transform duration-1200 ease-editorial group-hover:scale-[1.03]"
					src={mediaUrl(cover, 'medium')}
					alt=""
					decoding="async"
				/>
				{#if !chosenCover}<span
						class="absolute bottom-2 left-2 rounded-sm bg-overlay px-[0.45rem] py-[0.15rem] text-[0.6875rem] tracking-[0.12em] text-muted-foreground uppercase"
					>
						First photo
					</span>{/if}
			{:else}
				<ImageIcon size={28} strokeWidth={1} />
			{/if}
		</button>

		<div class="@container flex min-w-0 flex-col justify-end">
			<p class="eyebrow">
				{album.albumDate
					? formatDay(album.albumDate)
					: `Created ${formatShortDay(album.createdAt)}`}
			</p>
			<h1 class="mt-[0.6rem] text-page-title break-words">{album.title}</h1>
			<div class="mt-[0.9rem] flex flex-wrap items-center gap-2">
				<Badge variant={album.isPublic ? 'success' : 'outline'}>
					{album.isPublic ? 'Public' : 'Private'}
				</Badge>
				{#if album.isPublic && !album.listed}<Badge>Unlisted</Badge>{/if}
				{#if album.hasPassword}<Badge><Lock /> Password</Badge>{/if}
				{#if album.expired}<Badge variant="warning">Expired</Badge>{/if}
				{#each data.settings.features.jobs ? data.bookings : [] as booking (booking.id)}
					<Badge href="/admin/jobs/{booking.id}" title="Linked job">
						<Briefcase />
						{booking.title}
					</Badge>
				{/each}
			</div>

			<dl class="my-6 grid grid-cols-4 border-y @max-[640px]:grid-cols-2">
				<div class={statCell}>
					<dt class="label-caps text-subtle">Photos</dt>
					<dd class="m-0 font-serif text-[1.6rem] leading-none whitespace-nowrap tabular-nums">
						{data.stats.count.toLocaleString('en-GB')}
					</dd>
				</div>
				<div class={statCell}>
					<dt class="label-caps text-subtle">Size</dt>
					<dd class="m-0 font-serif text-[1.6rem] leading-none whitespace-nowrap tabular-nums">
						{formatBytes(data.stats.bytes)}
					</dd>
				</div>
				<div class={statCell}>
					<dt class="label-caps text-subtle">Views</dt>
					<dd class="m-0 font-serif text-[1.6rem] leading-none whitespace-nowrap tabular-nums">
						{album.views.toLocaleString('en-GB')}
					</dd>
				</div>
				<div class={statCell}>
					<dt class="label-caps text-subtle">Downloads</dt>
					<dd class="m-0 font-serif text-[1.6rem] leading-none whitespace-nowrap tabular-nums">
						{downloads.toLocaleString('en-GB')}
					</dd>
				</div>
			</dl>

			<div class="flex flex-wrap gap-2">
				<Button onclick={copyLink} variant="secondary" size="sm">
					<Copy size={13} /> Copy Link
				</Button>
				<Button href="/{album.slug}" target="_blank" rel="noopener" variant="secondary" size="sm">
					<ExternalLink size={13} /> Open
				</Button>
				<Button
					href="/{album.slug}?preview=1"
					target="_blank"
					rel="noopener"
					variant="secondary"
					size="sm"
				>
					<Eye size={13} /> Preview as Visitor
				</Button>
			</div>
		</div>
	</header>

	{#if notes.length}
		<!-- One panel of notes, like an Alert: hairlines between them, warnings tinted. -->
		<ul class="m-0 mb-6 grid list-none overflow-hidden rounded-md border bg-card p-0">
			{#each notes as note (note.text)}
				<li
					class={[
						'flex flex-wrap items-center gap-x-3 gap-y-[0.4rem] px-4 py-[0.7rem] text-[0.88rem] not-first:border-t [&_[data-variant=link]]:ml-auto [&_[data-variant=link]]:text-[0.6875rem] [&_svg]:flex-none [&>span]:flex-[1_1_16rem]',
						note.tone === 'warn'
							? 'bg-warning-soft text-warning [&_svg]:text-warning'
							: 'text-muted-foreground [&_svg]:text-subtle'
					]}
				>
					{#if note.tone === 'warn'}
						<TriangleAlert size={15} strokeWidth={1.5} />
					{:else}
						<Info size={15} strokeWidth={1.5} />
					{/if}
					<span>{note.text}</span>
					{#if note.action}
						<Button onclick={note.action.run} disabled={publishing} variant="link">
							{note.action.label}
						</Button>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}

	<Tabs.Root bind:value={tab}>
		<Tabs.List variant="line" class="mb-7">
			{#each tabs as item (item.id)}
				<Tabs.Trigger value={item.id}>
					{item.label}
					{#if item.id === 'photos'}
						<span
							class="rounded-sm bg-surface px-[0.4rem] py-[0.05rem] text-[0.6875rem] tracking-normal"
						>
							{data.stats.count}
						</span>
					{/if}
				</Tabs.Trigger>
			{/each}
		</Tabs.List>

		<Tabs.Content value="photos">
			<PhotoManager
				albumId={album.id}
				photos={data.photos}
				tags={data.tags}
				sections={data.sections}
				coverPhotoId={album.coverPhotoId}
				backgroundPhotoId={album.backgroundPhotoId}
			/>
		</Tabs.Content>

		<Tabs.Content value="details" class="max-w-[820px]">
			<AlbumForm
				mode="edit"
				action="?/save"
				initial={data.form}
				themes={data.themes}
				siteTheme={data.siteTheme}
				siteScheme={data.siteScheme}
				origin={data.origin}
				hasPassword={album.hasPassword}
				error={form?.error ?? null}
				errorField={form?.field ?? null}
			/>
		</Tabs.Content>

		<Tabs.Content value="sharing" class="max-w-[820px]">
			<section class={card}>
				<h3>Share</h3>
				<div class="flex gap-2">
					<Input
						readonly
						value={publicUrl}
						onfocus={(e) => e.currentTarget.select()}
						class="text-[0.88rem]"
					/>
					<Button onclick={copyLink} variant="default" size="sm">
						<Copy size={13} /> Copy
					</Button>
				</div>
				<div class="flex flex-wrap gap-6">
					<Button href="/{album.slug}" target="_blank" rel="noopener" variant="link">
						<ExternalLink size={13} /> Open in new tab
					</Button>
					<Button href="/{album.slug}?preview=1" target="_blank" rel="noopener" variant="link">
						<Eye size={13} /> Preview as visitors see it
					</Button>
				</div>
				{#if !album.isPublic}
					<p class="hint">
						This album is private — only you can open the link until you make it public.
					</p>
				{:else if album.hasPassword}
					<p class="hint">Visitors will need the album password. Share it alongside the link.</p>
				{/if}
			</section>

			{#if analytics}
				<section class={card}>
					<div class="flex items-baseline justify-between">
						<h3>Analytics</h3>
						<Button onclick={clearAnalytics} variant="link">Clear Analytics</Button>
					</div>
					<div
						class="grid grid-cols-[repeat(3,1fr)] gap-px rounded-md border bg-border max-[560px]:grid-cols-[1fr] [&_strong]:font-serif [&_strong]:text-[2rem] [&_strong]:leading-none [&_strong]:font-normal [&>div]:grid [&>div]:gap-[0.4rem] [&>div]:bg-background [&>div]:p-[1.1rem]"
					>
						<div>
							<strong>{album.views.toLocaleString('en-GB')}</strong><span class="eyebrow">
								Page views
							</span>
						</div>
						<div>
							<strong>{album.photoDownloads.toLocaleString('en-GB')}</strong><span class="eyebrow">
								Photo downloads
							</span>
						</div>
						<div>
							<strong>{album.albumDownloads.toLocaleString('en-GB')}</strong><span class="eyebrow">
								Album downloads
							</span>
						</div>
					</div>
					<div class="grid grid-cols-[repeat(auto-fit,minmax(min(100%,300px),1fr))] gap-6">
						<div>
							<h4 class={chartTitle}>
								Views <span>{periodLabel} · {plural(periodViews, 'view')}</span>
							</h4>
							<LineChart
								label="Views per day, {periodLabel.toLowerCase()}"
								unit="views"
								points={viewPoints}
								height={170}
								empty="A chart appears after the album’s second day."
							/>
						</div>
						<div>
							<h4 class={chartTitle}>
								Downloads <span>{periodLabel} · {plural(periodDownloads, 'download')}</span>
							</h4>
							<LineChart
								label="Downloads per day, {periodLabel.toLowerCase()}"
								unit="downloads"
								points={downloadPoints}
								color="var(--viz-2)"
								height={170}
								empty="A chart appears after the album’s second day."
							/>
						</div>
					</div>
					<p class="m-0 text-[0.9rem]">{engagement}</p>
					<div class="grid grid-cols-[repeat(auto-fit,minmax(min(100%,300px),1fr))] gap-6">
						<div>
							<h4 class={chartTitle}>Where visits come from <span>All time</span></h4>
							<BarList
								label="Visits by source"
								items={audience.sources}
								format={(n) => plural(n, 'visit')}
								empty="No visits recorded yet."
							/>
						</div>
						<div>
							<h4 class={chartTitle}>Devices <span>All time</span></h4>
							<BarList
								label="Visits by device"
								items={audience.devices}
								format={(n) => plural(n, 'visit')}
								color="var(--viz-2)"
								empty="No visits recorded yet."
							/>
						</div>
					</div>
					{#if audience.favourites.length}
						<div>
							<h4 class={chartTitle}>Favourite photos <span>Opened most, then downloaded</span></h4>
							<ol
								class="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-3 p-0"
							>
								{#each audience.favourites as photo (photo.id)}
									<li class="grid gap-[0.3rem] text-[0.75rem]" title={photo.name}>
										<img
											class="aspect-square w-full rounded-(--photo-radius) bg-placeholder object-cover"
											src={mediaUrl({ ...photo, w: 0, h: 0 }, 'thumb')}
											alt=""
											loading="lazy"
											decoding="async"
										/>
										<span
											class="subtle flex gap-[0.6rem] [&>span]:inline-flex [&>span]:items-center [&>span]:gap-[0.2rem]"
										>
											<span title="Opened in the viewer"><Eye size={11} /> {photo.opens}</span>
											<span title="Downloads"><Download size={11} /> {photo.downloads}</span>
										</span>
									</li>
								{/each}
							</ol>
						</div>
					{/if}
					<p class="hint">
						Visits and downloads made while you're signed in aren't counted. Created {formatDateTime(
							album.createdAt
						)}.
					</p>
				</section>
			{/if}
		</Tabs.Content>

		<Tabs.Content value="maintenance" class="max-w-[820px]">
			<Maintenance
				albumId={album.id}
				photoCount={data.stats.count}
				initialJob={data.job}
				canImport={!data.serverless}
			/>

			<section
				class="{card} mt-5 grid-cols-[minmax(0,1fr)_auto] items-center border-destructive/45 [&_h3]:text-destructive"
			>
				<div>
					<h3>Delete album</h3>
					<p class="hint">Permanently removes the album, its photos and all original files.</p>
				</div>
				<Button onclick={deleteAlbum} variant="destructive" size="sm">
					<Trash2 size={13} /> Delete album
				</Button>
			</section>
		</Tabs.Content>
	</Tabs.Root>
{/key}
