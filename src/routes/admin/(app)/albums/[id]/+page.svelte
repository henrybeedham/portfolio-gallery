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

	const tabs: { id: Tab; label: string }[] = [
		{ id: 'photos', label: 'Photos' },
		{ id: 'details', label: 'Details' },
		{ id: 'sharing', label: 'Sharing & analytics' },
		{ id: 'maintenance', label: 'Maintenance' }
	];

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
</script>

<svelte:head>
	<title>{album.title} — Admin</title>
</svelte:head>

{#key album.id}
	<BackLink list="galleries" label="Galleries" />

	<header class="hero">
		<button
			class="cover"
			class:empty={!cover}
			onclick={() => (tab = 'photos')}
			aria-label={cover ? 'Cover photo; go to photos' : 'No photos yet; go to photos'}
		>
			{#if cover}
				<img src={mediaUrl(cover, 'medium')} alt="" decoding="async" />
				{#if !chosenCover}<span class="cover-note">First photo</span>{/if}
			{:else}
				<ImageIcon size={28} strokeWidth={1} />
			{/if}
		</button>

		<div class="hero-text">
			<p class="eyebrow">
				{album.albumDate
					? formatDay(album.albumDate)
					: `Created ${formatShortDay(album.createdAt)}`}
			</p>
			<h1>{album.title}</h1>
			<div class="badges">
				<Badge variant={album.isPublic ? 'success' : 'outline'}>
					{album.isPublic ? 'Public' : 'Private'}
				</Badge>
				{#if album.isPublic && !album.listed}<Badge>Unlisted</Badge>{/if}
				{#if album.hasPassword}<Badge><Lock /> Password</Badge>{/if}
				{#if album.expired}<Badge variant="warning">Expired</Badge>{/if}
				{#each data.bookings as booking (booking.id)}
					<Badge href="/admin/jobs/{booking.id}" title="Linked job">
						<Briefcase />
						{booking.title}
					</Badge>
				{/each}
			</div>

			<dl class="stats">
				<div>
					<dt>Photos</dt>
					<dd>{data.stats.count.toLocaleString('en-GB')}</dd>
				</div>
				<div>
					<dt>Size</dt>
					<dd>{formatBytes(data.stats.bytes)}</dd>
				</div>
				<div>
					<dt>Views</dt>
					<dd>{album.views.toLocaleString('en-GB')}</dd>
				</div>
				<div>
					<dt>Downloads</dt>
					<dd>{downloads.toLocaleString('en-GB')}</dd>
				</div>
			</dl>

			<div class="head-actions">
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
		<ul class="notes">
			{#each notes as note (note.text)}
				<li class={note.tone}>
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
			<section class="card">
				<h3>Share</h3>
				<div class="share-row">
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
				<div class="share-links">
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

			<section class="card">
				<div class="card-head">
					<h3>Analytics</h3>
					<Button onclick={clearAnalytics} variant="link">Clear Analytics</Button>
				</div>
				<div class="metrics">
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
				<div class="charts">
					<div>
						<h4 class="chart-title">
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
						<h4 class="chart-title">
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
				<p class="engagement">{engagement}</p>
				<div class="charts">
					<div>
						<h4 class="chart-title">Where visits come from <span>All time</span></h4>
						<BarList
							label="Visits by source"
							items={audience.sources}
							format={(n) => plural(n, 'visit')}
							empty="No visits recorded yet."
						/>
					</div>
					<div>
						<h4 class="chart-title">Devices <span>All time</span></h4>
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
						<h4 class="chart-title">Favourite photos <span>Opened most, then downloaded</span></h4>
						<ol class="favourites">
							{#each audience.favourites as photo (photo.id)}
								<li title={photo.name}>
									<img
										src={mediaUrl({ ...photo, w: 0, h: 0 }, 'thumb')}
										alt=""
										loading="lazy"
										decoding="async"
									/>
									<span class="subtle fav-counts">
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
		</Tabs.Content>

		<Tabs.Content value="maintenance" class="max-w-[820px]">
			<Maintenance albumId={album.id} photoCount={data.stats.count} initialJob={data.job} />

			<section class="card danger-zone">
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

<style>
	.hero {
		display: grid;
		grid-template-columns: minmax(180px, 300px) minmax(0, 1fr);
		gap: 2rem;
		align-items: stretch;
		margin: 1.25rem 0 1.5rem;
	}

	.cover {
		position: relative;
		display: grid;
		place-items: center;
		aspect-ratio: 4 / 5;
		max-height: 340px;
		width: 100%;
		padding: 0;
		border: 1px solid var(--border);
		border-radius: var(--photo-radius);
		background: var(--placeholder);
		color: var(--text-subtle);
		overflow: hidden;
		cursor: pointer;
	}

	.cover img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		transition: transform 1.2s var(--ease);
	}

	.cover:hover img {
		transform: scale(1.03);
	}

	.cover-note {
		position: absolute;
		left: 8px;
		bottom: 8px;
		padding: 0.15rem 0.45rem;
		border-radius: var(--radius-sm);
		background: var(--overlay);
		color: var(--text-muted);
		font-size: 0.6875rem;
		letter-spacing: 0.12em;
		text-transform: uppercase;
	}

	.hero-text {
		container-type: inline-size;
		display: flex;
		flex-direction: column;
		justify-content: flex-end;
		min-width: 0;
	}

	h1 {
		margin-top: 0.6rem;
		font-size: clamp(2.2rem, 4vw, 3rem);
		word-break: break-word;
	}

	@media (max-width: 720px) {
		.hero {
			grid-template-columns: minmax(0, 1fr);
			gap: 1.25rem;
		}

		.cover {
			aspect-ratio: 3 / 2;
			max-height: 260px;
		}
	}

	.badges {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
		margin-top: 0.9rem;
	}

	.stats {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		margin: 1.5rem 0;
		border-block: 1px solid var(--border);
	}

	.stats div {
		display: grid;
		gap: 0.35rem;
		padding: 0.9rem 1rem;
	}

	.stats div:first-child {
		padding-left: 0;
	}

	.stats div + div {
		border-left: 1px solid var(--border);
	}

	.stats dt {
		font-size: 0.6875rem;
		font-weight: 500;
		letter-spacing: 0.16em;
		text-transform: uppercase;
		color: var(--text-subtle);
	}

	.stats dd {
		margin: 0;
		font-family: var(--font-serif);
		font-size: 1.6rem;
		line-height: 1;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}

	@container (max-width: 640px) {
		.stats {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}

		.stats div:nth-child(3) {
			padding-left: 0;
			border-left: 0;
		}

		.stats div:nth-child(n + 3) {
			border-top: 1px solid var(--border);
		}
	}

	.head-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	/* One panel of notes, like an Alert: hairlines between them, warnings tinted. */
	.notes {
		display: grid;
		list-style: none;
		margin: 0 0 1.5rem;
		padding: 0;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--bg-elevated);
		overflow: hidden;
	}

	.notes li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem 0.75rem;
		padding: 0.7rem 1rem;
		font-size: 0.88rem;
		color: var(--text-muted);
	}

	.notes li + li {
		border-top: 1px solid var(--border);
	}

	.notes li > span {
		flex: 1 1 16rem;
	}

	.notes li :global(svg) {
		flex: none;
		color: var(--text-subtle);
	}

	.notes li.warn {
		background: var(--warning-soft);
		color: var(--warning);
	}

	.notes li.warn :global(svg) {
		color: var(--warning);
	}

	.notes :global([data-variant='link']) {
		margin-left: auto;
		font-size: 0.6875rem;
	}

	.card {
		display: grid;
		gap: 1rem;
		padding: 1.5rem;
		margin-bottom: 1.25rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--bg-elevated);
	}

	.card h3 {
		font-size: 1.35rem;
	}

	.card-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
	}

	.share-row {
		display: flex;
		gap: 0.5rem;
	}

	.share-links {
		display: flex;
		flex-wrap: wrap;
		gap: 1.5rem;
	}

	.metrics {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 1px;
		background: var(--border);
		border: 1px solid var(--border);
		border-radius: var(--radius);
	}

	.metrics div {
		display: grid;
		gap: 0.4rem;
		padding: 1.1rem;
		background: var(--bg);
	}

	.metrics strong {
		font-family: var(--font-serif);
		font-size: 2rem;
		font-weight: 400;
		line-height: 1;
	}

	@media (max-width: 560px) {
		.metrics {
			grid-template-columns: 1fr;
		}
	}

	.engagement {
		margin: 0;
		font-size: 0.9rem;
	}

	.favourites {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(88px, 1fr));
		gap: 0.75rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.favourites li {
		display: grid;
		gap: 0.3rem;
		font-size: 0.75rem;
	}

	.fav-counts {
		display: flex;
		gap: 0.6rem;
	}

	.fav-counts span {
		display: inline-flex;
		align-items: center;
		gap: 0.2rem;
	}

	.favourites img {
		width: 100%;
		aspect-ratio: 1;
		object-fit: cover;
		border-radius: var(--photo-radius);
		background: var(--placeholder);
	}

	.charts {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr));
		gap: 1.5rem;
	}

	.chart-title {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.25rem 0.75rem;
		margin-bottom: 0.5rem;
		font-family: var(--font-sans);
		font-size: 0.7rem;
		font-weight: 500;
		letter-spacing: 0.16em;
		text-transform: uppercase;
	}

	.chart-title span {
		color: var(--text-subtle);
		letter-spacing: 0.06em;
		text-transform: none;
	}

	.danger-zone {
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		margin-top: 1.25rem;
		border-color: color-mix(in srgb, var(--danger) 45%, transparent);
	}

	.danger-zone h3 {
		color: var(--danger);
	}
</style>
