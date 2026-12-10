<script lang="ts">
	import { onMount } from 'svelte';
	import { invalidate } from '$app/navigation';
	import { page } from '$app/state';
	import Plus from '@lucide/svelte/icons/plus';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Eye from '@lucide/svelte/icons/eye';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Lock from '@lucide/svelte/icons/lock';
	import Star from '@lucide/svelte/icons/star';
	import ImageIcon from '@lucide/svelte/icons/image';
	import Images from '@lucide/svelte/icons/images';
	import LayoutGrid from '@lucide/svelte/icons/layout-grid';
	import Rows3 from '@lucide/svelte/icons/rows-3';
	import SearchBox from '#lib/components/admin/SearchBox.svelte';
	import { api, feedback } from '#lib/components/admin/feedback.svelte.js';
	import { chipHref, rememberList } from '#lib/components/admin/list-memory.js';
	import { formatDateTime, matchesSearch, mediaUrl, plural } from '#lib/utils.js';
	import type { PageProps } from './$types';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Chip } from '#lib/components/ui/chip/index.js';
	import { Segmented } from '#lib/components/ui/segmented/index.js';

	type Album = PageProps['data']['albums'][number];

	let { data }: PageProps = $props();
	let deleting = $state<number | null>(null);
	let query = $state(page.url.searchParams.get('q') ?? '');

	// So “← Galleries” on an album's page returns to this filter and search.
	$effect(() => rememberList('galleries', page.url.search));

	// Table or grid, remembered in this browser.
	const VIEW_KEY = 'admin-galleries-view';
	let view = $state<'table' | 'grid'>('table');
	onMount(() => {
		try {
			if (localStorage.getItem(VIEW_KEY) === 'grid') view = 'grid';
		} catch {
			// storage unavailable: stay on the table
		}
	});
	function setView(next: 'table' | 'grid') {
		view = next;
		try {
			localStorage.setItem(VIEW_KEY, next);
		} catch {
			// not remembered, which is fine
		}
	}

	type Filter = 'all' | 'public' | 'private' | 'password' | 'expired';
	const filters: { id: Filter; label: string; test: (a: Album) => boolean }[] = [
		{ id: 'all', label: 'All', test: () => true },
		{ id: 'public', label: 'Public', test: (a) => a.isPublic },
		{ id: 'private', label: 'Private', test: (a) => !a.isPublic },
		{ id: 'password', label: 'Password', test: (a) => a.locked },
		{ id: 'expired', label: 'Expired', test: (a) => a.expired }
	];
	const filter = $derived(
		filters.find((f) => f.id === page.url.searchParams.get('show')) ?? filters[0]
	);

	const matching = $derived(data.albums.filter((a) => matchesSearch(query, a.title, a.slug)));
	const shown = $derived(matching.filter(filter.test));
	const elsewhere = $derived(query.trim() ? matching.length - shown.length : 0);

	function placement(album: Album) {
		return [album.isFeatured && 'Featured', album.showOnHome && 'Homepage'].filter(
			Boolean
		) as string[];
	}

	async function remove(album: Album) {
		const confirmed = await feedback.confirm({
			title: `Delete “${album.title}”?`,
			message: `This permanently deletes the album and all ${plural(album.count, 'photo')}, including the original files. This cannot be undone.`,
			confirmLabel: 'Delete album',
			danger: true
		});
		if (!confirmed) return;
		deleting = album.id;
		try {
			await api(`/admin/api/albums/${album.id}`, undefined, 'DELETE');
			await invalidate('admin:albums');
			feedback.toast(`Deleted “${album.title}”`);
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		} finally {
			deleting = null;
		}
	}
</script>

<svelte:head>
	<title>Galleries — {data.settings.siteTitle}</title>
</svelte:head>

<header class="mb-9 flex flex-wrap items-end justify-between gap-4">
	<div>
		<p class="eyebrow">Albums</p>
		<h1 class="mt-2 text-page-title">Galleries</h1>
	</div>
	<div class="flex flex-wrap gap-2">
		<Button href="/admin/albums/new" variant="default"><Plus size={14} /> New Album</Button>
	</div>
</header>

{#snippet badges(album: Album)}
	<Badge variant={album.isPublic ? 'success' : 'outline'}>
		{album.isPublic ? 'Public' : 'Private'}
	</Badge>
	{#if album.expired}<Badge variant="warning">Expired</Badge>{/if}
	{#if album.locked}
		<Badge title="Password protected"><Lock size={11} /> Password</Badge>
	{/if}
{/snippet}

{#snippet actions(album: Album)}
	<div class="flex justify-end gap-1">
		<Button
			href="/admin/albums/{album.id}"
			title="Edit"
			aria-label="Edit {album.title}"
			variant="ghost"
			size="icon"
		>
			<Pencil size={15} strokeWidth={1.5} />
		</Button>
		<Button
			href="/{album.slug}"
			target="_blank"
			rel="noopener"
			title="View"
			aria-label="View {album.title}"
			variant="ghost"
			size="icon"
		>
			<Eye size={15} strokeWidth={1.5} />
		</Button>
		<Button
			onclick={() => remove(album)}
			disabled={deleting === album.id}
			title="Delete"
			aria-label="Delete {album.title}"
			variant="ghostDestructive"
			size="icon"
		>
			{#if deleting === album.id}<span class="spinner"></span>{:else}<Trash2
					size={15}
					strokeWidth={1.5}
				/>{/if}
		</Button>
	</div>
{/snippet}

<Card.Root tag="section" variant="panel">
	<Card.Header>
		<SearchBox bind:value={query} label="Search galleries" placeholder="Search title or address" />
		<div class="flex flex-wrap items-center gap-x-4 gap-y-3">
			<nav class="flex flex-wrap gap-[0.4rem]" aria-label="Filter galleries">
				{#each filters as item (item.id)}
					<Chip
						href={chipHref('/admin/albums', item.id === 'all' ? null : item.id, query)}
						data-sveltekit-noscroll
						data-sveltekit-replacestate
						active={filter.id === item.id}
					>
						{item.label}
						<span class="tabular-nums opacity-70">{matching.filter(item.test).length}</span>
					</Chip>
				{/each}
			</nav>
			<Segmented
				label="Layout"
				options={[
					{ value: 'table', label: 'Show as a table', icon: Rows3 },
					{ value: 'grid', label: 'Show as a grid', icon: LayoutGrid }
				]}
				bind:value={() => view, setView}
			/>
		</div>
	</Card.Header>

	{#if shown.length && view === 'grid'}
		<ul
			class="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(min(100%,220px),1fr))] gap-px bg-border p-0"
		>
			{#each shown as album (album.id)}
				<li
					class={[
						'group grid grid-rows-[auto_1fr_auto] bg-card transition-opacity duration-200 ease-editorial',
						deleting === album.id && 'opacity-55'
					]}
				>
					<a
						href="/admin/albums/{album.id}"
						class="photo-edge relative grid aspect-[4/3] place-items-center overflow-hidden rounded-(--photo-radius) bg-placeholder text-subtle"
						tabindex="-1"
						aria-hidden="true"
					>
						{#if album.cover}
							<img
								class="size-full object-cover transition-transform duration-600 ease-editorial group-hover:scale-[1.03]"
								src={mediaUrl(album.cover, 'thumb')}
								alt=""
								loading="lazy"
							/>
						{:else}
							<ImageIcon size={22} strokeWidth={1.25} />
						{/if}
					</a>
					<div class="grid min-w-0 content-start gap-[0.35rem] px-4 pt-[0.9rem] pb-2">
						<a
							class="block font-serif text-[1.08rem] leading-[1.3] no-underline hover:underline hover:underline-offset-3"
							href="/admin/albums/{album.id}"
						>
							{album.title}
						</a>
						<span class="block truncate text-[0.78rem] leading-normal text-subtle">
							/{album.slug} · {plural(album.count, 'photo')}
						</span>
						<div class="mt-[0.3rem] flex flex-wrap gap-[0.35rem]">{@render badges(album)}</div>
					</div>
					<div class="px-[0.6rem] pb-[0.6rem]">{@render actions(album)}</div>
				</li>
			{/each}
		</ul>
	{:else if shown.length}
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head class="w-[72px] pr-0"><span class="visually-hidden">Cover</span></Table.Head>
					<Table.Head>Title</Table.Head>
					<Table.Head class="text-right whitespace-nowrap tabular-nums">Photos</Table.Head>
					<Table.Head>Status</Table.Head>
					<Table.Head>Visibility</Table.Head>
					<Table.Head>Created</Table.Head>
					<Table.Head class="w-px whitespace-nowrap">
						<span class="visually-hidden">Actions</span>
					</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each shown as album (album.id)}
					{@const places = placement(album)}
					<Table.Row class={[deleting === album.id && 'opacity-55']}>
						<Table.Cell class="w-[72px] pr-0">
							<a
								href="/admin/albums/{album.id}"
								class="grid size-14 place-items-center overflow-hidden rounded-sm bg-placeholder text-subtle"
								tabindex="-1"
								aria-hidden="true"
							>
								{#if album.cover}
									<img
										class="size-full object-cover"
										src={mediaUrl(album.cover, 'thumb')}
										alt=""
										loading="lazy"
									/>
								{:else}
									<ImageIcon size={16} strokeWidth={1.25} />
								{/if}
							</a>
						</Table.Cell>
						<Table.Cell>
							<a
								class="block font-serif text-[1.08rem] leading-[1.3] no-underline hover:underline hover:underline-offset-3"
								href="/admin/albums/{album.id}"
							>
								{album.title}
							</a>
							<span class="block text-[0.78rem] leading-normal text-subtle">/{album.slug}</span>
						</Table.Cell>
						<Table.Cell class="text-right whitespace-nowrap tabular-nums">
							{album.count.toLocaleString()}
						</Table.Cell>
						<Table.Cell>
							<div class="flex flex-wrap gap-[0.35rem]">{@render badges(album)}</div>
						</Table.Cell>
						<Table.Cell>
							<div class="flex flex-wrap gap-[0.35rem]">
								{#each places as place (place)}
									<Badge>
										{#if place === 'Featured'}<Star size={11} />{/if}
										{place}
									</Badge>
								{:else}
									<span class="block text-[0.78rem] leading-normal text-subtle">Link only</span>
								{/each}
							</div>
						</Table.Cell>
						<Table.Cell class="text-[0.82rem] whitespace-nowrap text-muted-foreground">
							{formatDateTime(album.createdAt)}
						</Table.Cell>
						<Table.Cell class="w-px whitespace-nowrap">{@render actions(album)}</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	{:else if data.albums.length}
		<div
			class="grid justify-items-center gap-[0.85rem] px-4 py-16 text-center text-muted-foreground [&_[data-slot=button]]:mt-3"
		>
			<h3 class="text-[1.6rem] text-foreground">Nothing here</h3>
			{#if query.trim()}
				<p>No {filter.id === 'all' ? '' : `“${filter.label}” `}galleries match “{query.trim()}”.</p>
			{:else}
				<p>No galleries match “{filter.label}”.</p>
			{/if}
		</div>
	{:else}
		<div
			class="grid justify-items-center gap-[0.85rem] px-4 py-16 text-center text-muted-foreground [&_[data-slot=button]]:mt-3"
		>
			<Images size={28} strokeWidth={1} />
			<h3 class="text-[1.6rem] text-foreground">No albums yet</h3>
			<p>Create your first album to start uploading photos.</p>
			<div class="flex flex-wrap items-center gap-2">
				<Button href="/admin/albums/new" variant="default"><Plus size={14} /> New Album</Button>
			</div>
		</div>
	{/if}
	{#if elsewhere > 0}
		<p
			class="m-0 border-t px-6 py-[0.85rem] text-[0.85rem] text-muted-foreground [&_a]:text-foreground [&_a]:underline-offset-3"
		>
			{plural(elsewhere, 'more match', 'more matches')} in other filters.
			<a href={chipHref('/admin/albums', null, query)} data-sveltekit-noscroll>
				Search all galleries
			</a>
		</p>
	{/if}
</Card.Root>
