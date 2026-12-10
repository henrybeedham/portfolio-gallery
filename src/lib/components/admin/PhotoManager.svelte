<script lang="ts">
	import { MediaQuery, SvelteSet } from 'svelte/reactivity';
	import { fade, slide } from 'svelte/transition';
	import { invalidate } from '$app/navigation';
	import Check from '@lucide/svelte/icons/check';
	import Star from '@lucide/svelte/icons/star';
	import ImageIcon from '@lucide/svelte/icons/image';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Download from '@lucide/svelte/icons/download';
	import Eye from '@lucide/svelte/icons/eye';
	import X from '@lucide/svelte/icons/x';
	import Plus from '@lucide/svelte/icons/plus';
	import Tag from '@lucide/svelte/icons/tag';
	import Upload from '@lucide/svelte/icons/upload';
	import Grid2x2 from '@lucide/svelte/icons/grid-2x2';
	import Grid3x3 from '@lucide/svelte/icons/grid-3x3';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Layers from '@lucide/svelte/icons/layers';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Uploader from './Uploader.svelte';
	import { api, feedback } from './feedback.svelte.js';
	import { sortAdminPhotos } from '#lib/sort.js';
	import { formatBytes, formatDuration, mediaUrl, plural } from '#lib/utils.js';
	import type { AdminPhoto, AdminSection, AdminSort, Tag as TagType } from '#lib/types.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { NativeSelect } from '#lib/components/ui/native-select/index.js';
	import { Segmented } from '#lib/components/ui/segmented/index.js';

	interface Props {
		albumId: number;
		photos: AdminPhoto[];
		tags: TagType[];
		sections: AdminSection[];
		coverPhotoId: number | null;
		backgroundPhotoId: number | null;
	}

	let { albumId, photos, tags, sections, coverPhotoId, backgroundPhotoId }: Props = $props();

	// Photos uploaded in this session appear immediately, before the page data refreshes.
	let uploaded = $state<AdminPhoto[]>([]);
	const all = $derived.by(() => {
		const known = new Set(photos.map((p) => p.id));
		return [...photos, ...uploaded.filter((p) => !known.has(p.id))];
	});

	let uploader = $state<Uploader>();

	/** Files dragged over any part of the manager; counted so child elements don't flicker it. */
	let dragDepth = $state(0);
	const hasFiles = (event: DragEvent) => !!event.dataTransfer?.types.includes('Files');

	/** Tags and sections sit in a side column on wide screens, and fold away above the grid otherwise. */
	const wide = new MediaQuery('min-width: 1200px', true);

	type TileSize = 'small' | 'large';
	const SIZE_KEY = 'admin:photo-size';
	let size = $state<TileSize>('small');
	$effect(() => {
		try {
			if (localStorage.getItem(SIZE_KEY) === 'large') size = 'large';
		} catch {
			// storage unavailable
		}
	});
	function setSize(next: TileSize) {
		size = next;
		try {
			localStorage.setItem(SIZE_KEY, next);
		} catch {
			// storage unavailable
		}
	}

	let sort = $state<AdminSort>('oldest');
	let seed = $state(1);
	/** 'all', 'none' (photos without a section) or a section id. */
	let show = $state<'all' | 'none' | number>('all');
	const shown = $derived(
		show === 'all'
			? all
			: all.filter((photo) => (show === 'none' ? !photo.section : photo.section === show))
	);
	const sorted = $derived(sortAdminPhotos(shown, sort, seed));

	/* ----------------------------------------------------------------- groups */

	interface PhotoGroup {
		key: string;
		/** null for photos without a section (or for the whole list when it isn't grouped). */
		section: AdminSection | null;
		/** Every photo in the group, sorted. */
		photos: AdminPhoto[];
		/** Where the group's tiles start among the visible tiles, for range selection and paging. */
		start: number;
	}

	/** Showing every section groups the grid as visitors see it: unsectioned photos, then each section. */
	const grouped = $derived(sections.length > 0 && show === 'all');
	const collapsed = new SvelteSet<string>();

	const groups = $derived.by((): PhotoGroup[] => {
		if (!grouped) return [{ key: 'all', section: null, photos: sorted, start: 0 }];
		const buckets = new Map<number | null, AdminPhoto[]>(sections.map((s) => [s.id, []]));
		buckets.set(null, []);
		for (const photo of sorted) {
			(buckets.get(photo.section ?? null) ?? buckets.get(null)!).push(photo);
		}
		const list: PhotoGroup[] = [];
		let start = 0;
		const push = (key: string, section: AdminSection | null, photos: AdminPhoto[]) => {
			list.push({ key, section, photos, start });
			if (!collapsed.has(key)) start += photos.length;
		};
		if (buckets.get(null)!.length) push('none', null, buckets.get(null)!);
		for (const section of sections) push(`s${section.id}`, section, buckets.get(section.id)!);
		return list;
	});

	/** The tiles in the order they're shown, skipping collapsed groups: what shift-click ranges over. */
	const ordered = $derived(
		groups.flatMap((group) => (collapsed.has(group.key) ? [] : group.photos))
	);

	function toggleGroup(key: string) {
		if (collapsed.has(key)) collapsed.delete(key);
		else collapsed.add(key);
		anchor = null;
	}

	function selectGroup(group: PhotoGroup) {
		const every = group.photos.every((photo) => selected.has(photo.id));
		for (const photo of group.photos) {
			if (every) selected.delete(photo.id);
			else selected.add(photo.id);
		}
	}

	function uploadInto(section: AdminSection) {
		uploadSection = section.id;
		uploader?.browse();
	}

	const PAGE = 120;
	let visible = $state(PAGE);

	// Infinite scroll, as on the public galleries: show the next batch when a sentinel below the
	// grid nears the viewport. The observer is recreated after each batch (it reads `visible`), so
	// a sentinel that's still in view triggers again. The button stays as a fallback.
	let sentinel = $state<HTMLElement>();
	$effect(() => {
		if (!sentinel || visible >= ordered.length) return;
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) visible += PAGE;
			},
			{ rootMargin: '0px 0px 1200px 0px' }
		);
		observer.observe(sentinel);
		return () => observer.disconnect();
	});

	const selected = new SvelteSet<number>();
	let anchor = $state<number | null>(null);
	let busy = $state(false);

	let tagChoice = $state<number | ''>('');
	let newTag = $state('');
	const tagNames = $derived(new Map(tags.map((t) => [t.id, t.name])));

	/* --------------------------------------------------------------- sections */

	const sectionNames = $derived(new Map(sections.map((s) => [s.id, s.title])));
	const sectionCounts = $derived.by(() => {
		const counts = new Map<number, number>();
		for (const photo of all) {
			if (photo.section) counts.set(photo.section, (counts.get(photo.section) ?? 0) + 1);
		}
		return counts;
	});
	const unsectioned = $derived(all.filter((photo) => !photo.section).length);
	/** Where new uploads go. */
	let uploadSection = $state<number | ''>('');
	/** Where “Move” sends the selection: a section id, 'none' or nothing chosen yet. */
	let moveChoice = $state<number | 'none' | ''>('');
	let newSection = $state('');
	let editing = $state<{ id: number; title: string; description: string } | null>(null);

	// Forget choices for sections that have been deleted.
	$effect(() => {
		const ids = new Set(sections.map((s) => s.id));
		if (typeof uploadSection === 'number' && !ids.has(uploadSection)) uploadSection = '';
		if (typeof moveChoice === 'number' && !ids.has(moveChoice)) moveChoice = '';
		if (typeof show === 'number' && !ids.has(show)) show = 'all';
	});

	async function createSection(event: SubmitEvent) {
		event.preventDefault();
		const title = newSection.trim();
		if (!title) return;
		busy = true;
		try {
			const result = await api<{ section: AdminSection }>(`/admin/api/albums/${albumId}`, {
				action: 'create-section',
				title
			});
			newSection = '';
			moveChoice = result.section.id;
			await refresh();
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		} finally {
			busy = false;
		}
	}

	async function saveSection(event: SubmitEvent) {
		event.preventDefault();
		if (!editing || !editing.title.trim()) return;
		const { id, title, description } = editing;
		await action('Section', { action: 'update-section', sectionId: id, title, description });
		editing = null;
	}

	async function moveSection(index: number, by: -1 | 1) {
		const ids = sections.map((s) => s.id);
		const target = index + by;
		if (target < 0 || target >= ids.length) return;
		[ids[index], ids[target]] = [ids[target], ids[index]];
		await action('Reorder', { action: 'reorder-sections', ids });
	}

	async function deleteSection(section: AdminSection) {
		const ok = await feedback.confirm({
			title: `Delete the section “${section.title}”?`,
			message:
				'Its photos stay in the album without a section, so they move to the top of the gallery.',
			confirmLabel: 'Delete section',
			danger: true
		});
		if (!ok) return;
		if (editing?.id === section.id) editing = null;
		await action(
			'Delete section',
			{ action: 'delete-section', sectionId: section.id },
			'Section deleted'
		);
	}

	async function moveSelected() {
		if (moveChoice === '' || !selected.size) return;
		const count = selected.size;
		const photosLabel = `${count} photo${count === 1 ? '' : 's'}`;
		await action(
			'Move',
			{
				action: 'assign-section',
				sectionId: moveChoice === 'none' ? null : moveChoice,
				ids: [...selected]
			},
			moveChoice === 'none'
				? `Took ${photosLabel} out of their section`
				: `Moved ${photosLabel} to “${sectionNames.get(moveChoice)}”`
		);
		// When filtering by section, the moved photos leave the view, so drop them from the selection.
		if (show !== 'all') clearSelection();
	}
	const tagCounts = $derived.by(() => {
		const counts = new Map<number, number>();
		for (const photo of all) for (const id of photo.tags) counts.set(id, (counts.get(id) ?? 0) + 1);
		return counts;
	});

	// Forget selected photos that no longer exist.
	$effect(() => {
		const ids = new Set(all.map((p) => p.id));
		for (const id of selected) if (!ids.has(id)) selected.delete(id);
	});

	async function refresh() {
		await invalidate('admin:album');
		uploaded = [];
	}

	function onpick(photo: AdminPhoto, index: number, event: MouseEvent) {
		if (event.shiftKey && anchor !== null) {
			const [from, to] = anchor < index ? [anchor, index] : [index, anchor];
			for (let i = from; i <= to; i++) selected.add(ordered[i].id);
			// Avoid the browser selecting text on shift-click.
			window.getSelection()?.removeAllRanges();
		} else if (selected.has(photo.id)) {
			selected.delete(photo.id);
		} else {
			selected.add(photo.id);
		}
		anchor = index;
	}

	function selectAll() {
		for (const photo of shown) selected.add(photo.id);
	}

	function clearSelection() {
		selected.clear();
		anchor = null;
	}

	async function action(label: string, body: Record<string, unknown>, success?: string) {
		busy = true;
		try {
			await api(`/admin/api/albums/${albumId}`, body);
			await refresh();
			if (success) feedback.toast(success);
		} catch (error) {
			feedback.toast(`${label}: ${(error as Error).message}`, 'error');
		} finally {
			busy = false;
		}
	}

	async function deleteSelected() {
		const ids = [...selected];
		const ok = await feedback.confirm({
			title: `Delete ${ids.length} photo${ids.length === 1 ? '' : 's'}?`,
			message: 'The original files and generated thumbnails will be permanently removed.',
			confirmLabel: 'Delete',
			danger: true
		});
		if (!ok) return;
		await action(
			'Delete',
			{ action: 'delete-photos', ids },
			`Deleted ${ids.length} photo${ids.length === 1 ? '' : 's'}`
		);
		clearSelection();
	}

	async function deleteOne(photo: AdminPhoto) {
		const ok = await feedback.confirm({
			title: 'Delete this photo?',
			message: `“${photo.name}” will be permanently removed.`,
			confirmLabel: 'Delete',
			danger: true
		});
		if (!ok) return;
		await action('Delete', { action: 'delete-photos', ids: [photo.id] }, 'Photo deleted');
	}

	async function applyTag(applied: boolean) {
		if (!tagChoice || !selected.size) return;
		const name = tagNames.get(tagChoice);
		await action(
			'Tagging',
			{ action: 'tag-photos', tagId: tagChoice, ids: [...selected], applied },
			applied
				? `Tagged ${selected.size} photo(s) “${name}”`
				: `Removed “${name}” from ${selected.size} photo(s)`
		);
	}

	async function createTag(event: SubmitEvent) {
		event.preventDefault();
		const name = newTag.trim();
		if (!name) return;
		busy = true;
		try {
			const result = await api<{ tag: TagType }>(`/admin/api/albums/${albumId}`, {
				action: 'create-tag',
				name
			});
			newTag = '';
			tagChoice = result.tag.id;
			await refresh();
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		} finally {
			busy = false;
		}
	}

	async function deleteTag(tag: TagType) {
		const ok = await feedback.confirm({
			title: `Delete the tag “${tag.name}”?`,
			message: 'It will be removed from every photo. The photos themselves are not affected.',
			confirmLabel: 'Delete tag',
			danger: true
		});
		if (!ok) return;
		if (tagChoice === tag.id) tagChoice = '';
		await action('Delete tag', { action: 'delete-tag', tagId: tag.id }, 'Tag deleted');
	}

	const flag =
		'inline-flex items-center gap-1 bg-[rgba(20,18,15,0.72)] px-[0.45rem] py-[0.15rem] text-[0.6875rem] tracking-[0.08em] text-white uppercase';
	// The light square buttons over a tile, shown on hover (always on touch screens).
	const tileButton =
		'grid size-7 cursor-pointer place-items-center border-0 bg-[rgba(251,248,242,0.92)] text-[#26231f] enabled:hover:bg-white disabled:cursor-default disabled:opacity-45';
	const tileButtonDanger =
		'grid size-7 cursor-pointer place-items-center border-0 bg-[rgba(251,248,242,0.92)] text-[#26231f] enabled:hover:bg-destructive enabled:hover:text-white disabled:cursor-default disabled:opacity-45';
	const sectionButton =
		'grid size-7 cursor-pointer place-items-center border-0 bg-transparent text-subtle enabled:hover:bg-surface enabled:hover:text-foreground disabled:cursor-default disabled:opacity-35';
	const sectionButtonDanger =
		'grid size-7 cursor-pointer place-items-center border-0 bg-transparent text-subtle enabled:hover:bg-surface enabled:hover:text-destructive disabled:cursor-default disabled:opacity-35';
	const newItemForm =
		'flex gap-2 [&_input]:min-h-9 [&_input]:min-w-0 [&_input]:flex-1 [&_input]:py-[0.4rem] [&_input]:text-[0.86rem]';
	const summary =
		'flex cursor-pointer list-none items-center gap-2 px-4 py-[0.85rem] font-sans text-[0.72rem] font-medium tracking-[0.16em] uppercase [&::-webkit-details-marker]:hidden';
	const panelHeading =
		'flex items-center gap-2 font-sans text-[0.72rem] font-medium tracking-[0.16em] uppercase';
</script>

{#snippet tile(photo: AdminPhoto, index: number)}
	{@const isSelected = selected.has(photo.id)}
	<li class="group/tile relative min-w-0">
		<button
			class={[
				"group/pick relative block aspect-square w-full cursor-pointer overflow-hidden rounded-(--photo-radius) border-0 bg-placeholder p-0 select-none after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:transition-shadow after:duration-150 after:content-['']",
				isSelected
					? 'after:shadow-[inset_0_0_0_3px_var(--text)]'
					: 'after:shadow-[inset_0_0_0_1px_var(--photo-edge)]'
			]}
			onclick={(event) => onpick(photo, index, event)}
			aria-pressed={isSelected}
			aria-label="Select {photo.name}"
		>
			<!-- Corners concentric with the tile's, as in PhotoGallery. -->
			<img
				class={[
					'size-full object-cover transition-transform duration-300 ease-editorial',
					isSelected && 'scale-[0.94] rounded-[max(0px,var(--photo-radius)_-_3px)]'
				]}
				src={mediaUrl(photo, 'thumb')}
				alt=""
				loading="lazy"
				decoding="async"
			/>
			<span
				class={[
					'absolute top-2 left-2 grid size-[22px] place-items-center rounded-[max(var(--photo-radius)_-_8px,var(--radius-sm)_/_2)] border-[1.5px] text-background transition-opacity duration-150',
					isSelected
						? 'border-foreground bg-foreground'
						: 'border-white bg-black/20 opacity-0 group-hover/pick:opacity-100'
				]}
			>
				{#if isSelected}<Check size={13} strokeWidth={2.5} />{/if}
			</span>
			<span class="absolute bottom-2 left-2 flex gap-[0.3rem]">
				{#if photo.id === coverPhotoId}<span class={flag}>
						<Star size={10} /> Cover
					</span>{/if}
				{#if photo.id === backgroundPhotoId}<span class={flag}>Background</span>{/if}
				{#if photo.kind === 'video'}<span class={flag}>
						Video {formatDuration(photo.duration)}
					</span>{/if}
			</span>
		</button>
		<div
			class="absolute top-2 right-2 flex gap-0.5 opacity-0 transition-opacity duration-150 group-focus-within/tile:opacity-100 group-hover/tile:opacity-100 [@media(hover:none)]:opacity-100"
		>
			<button
				class={tileButton}
				title="Set as cover"
				aria-label="Set {photo.name} as cover"
				onclick={() => action('Cover', { action: 'set-cover', photoId: photo.id }, 'Cover updated')}
				disabled={busy || photo.id === coverPhotoId}
			>
				<Star size={14} strokeWidth={1.5} />
			</button>
			<button
				class={tileButton}
				title={photo.id === backgroundPhotoId ? 'Clear background' : 'Set as background'}
				aria-label="Set {photo.name} as background"
				onclick={() =>
					action(
						'Background',
						{
							action: 'set-background',
							photoId: photo.id === backgroundPhotoId ? null : photo.id
						},
						photo.id === backgroundPhotoId ? 'Background cleared' : 'Background updated'
					)}
				disabled={busy}
			>
				<ImageIcon size={14} strokeWidth={1.5} />
			</button>
			<button
				class={tileButtonDanger}
				title="Delete photo"
				aria-label="Delete {photo.name}"
				onclick={() => deleteOne(photo)}
				disabled={busy}
			>
				<Trash2 size={14} strokeWidth={1.5} />
			</button>
		</div>
		<div class="grid gap-[0.15rem] pt-[0.45rem] text-[0.76rem]">
			<span class="truncate" title={photo.name}>{photo.name}</span>
			<span class="flex justify-between text-subtle">
				{formatBytes(photo.size)}
				<span class="inline-flex gap-[0.6rem]">
					{#if photo.opens}
						<span class="inline-flex items-center gap-[0.2rem]" title="Opened in the viewer">
							<Eye size={11} />
							{photo.opens}
						</span>
					{/if}
					<span class="inline-flex items-center gap-[0.2rem]" title="Downloads">
						<Download size={11} />
						{photo.downloads}
					</span>
				</span>
			</span>
			{#if photo.tags.length}
				<span
					class="mt-[0.15rem] flex flex-wrap gap-1 [&>span]:bg-surface [&>span]:px-[0.4rem] [&>span]:py-[0.05rem] [&>span]:text-[0.6875rem] [&>span]:text-muted-foreground"
				>
					{#each photo.tags as tagId (tagId)}
						{#if tagNames.get(tagId)}<span>{tagNames.get(tagId)}</span>{/if}
					{/each}
				</span>
			{/if}
		</div>
	</li>
{/snippet}

{#snippet tagsBody()}
	<div class="mb-[0.85rem]">
		<form class={newItemForm} onsubmit={createTag}>
			<Input
				placeholder="New tag, e.g. Ceremony"
				bind:value={newTag}
				maxlength={60}
				aria-label="New tag name"
			/>
			<Button type="submit" disabled={!newTag.trim() || busy} variant="secondary" size="sm">
				<Plus size={13} /> Add
			</Button>
		</form>
	</div>
	{#if tags.length}
		<ul class="m-0 flex list-none flex-wrap gap-[0.4rem] p-0">
			{#each tags as tag (tag.id)}
				<li
					class="inline-flex items-center gap-2 rounded-sm border border-border-strong py-[0.3rem] pr-[0.35rem] pl-[0.7rem] text-[0.82rem]"
				>
					<span>{tag.name}</span>
					<span class="subtle">{tagCounts.get(tag.id) ?? 0}</span>
					<button
						class="grid size-5 cursor-pointer place-items-center border-0 bg-transparent text-subtle hover:text-destructive"
						onclick={() => deleteTag(tag)}
						aria-label="Delete tag {tag.name}"
						disabled={busy}
					>
						<X size={12} />
					</button>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="subtle text-[0.82rem]">
			Tags let visitors filter the gallery (for example “Ceremony”, “Portraits”). Create one, select
			photos, then apply it.
		</p>
	{/if}
{/snippet}

{#snippet sectionsBody()}
	<div class="mb-[0.85rem]">
		<form class={newItemForm} onsubmit={createSection}>
			<Input
				placeholder="New section, e.g. Day 1 — Film"
				bind:value={newSection}
				maxlength={80}
				aria-label="New section title"
			/>
			<Button type="submit" disabled={!newSection.trim() || busy} variant="secondary" size="sm">
				<Plus size={13} /> Add
			</Button>
		</form>
	</div>
	{#if sections.length}
		<ol class="m-0 mb-[0.6rem] grid list-none border-t p-0">
			{#each sections as section, index (section.id)}
				<li
					class="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 border-b py-[0.55rem] text-[0.86rem]"
				>
					{#if editing?.id === section.id}
						<form
							class="col-span-full grid gap-2 [&_input]:text-[0.86rem] [&_textarea]:text-[0.86rem]"
							onsubmit={saveSection}
						>
							<Input
								bind:value={editing.title}
								maxlength={80}
								aria-label="Section title"
								required
							/>
							<Textarea
								bind:value={editing.description}
								maxlength={500}
								rows={2}
								placeholder="Optional line shown under the heading"
								aria-label="Section description"
								class="min-h-0"
							/>
							<div class="flex gap-2">
								<Button
									type="submit"
									disabled={!editing.title.trim() || busy}
									variant="default"
									size="sm"
								>
									Save
								</Button>
								<Button
									type="button"
									onclick={() => (editing = null)}
									variant="secondary"
									size="sm"
								>
									Cancel
								</Button>
							</div>
						</form>
					{:else}
						<div class="grid min-w-0">
							<span>{section.title}</span>
							{#if section.description}<span class="subtle truncate text-[0.78rem]">
									{section.description}
								</span>{/if}
						</div>
						<span class="subtle tabular-nums">{sectionCounts.get(section.id) ?? 0}</span>
						<div class="flex gap-0.5">
							<button
								class={sectionButton}
								onclick={() => moveSection(index, -1)}
								disabled={busy || index === 0}
								aria-label="Move {section.title} up"
								title="Move up"
							>
								<ArrowUp size={13} strokeWidth={1.5} />
							</button>
							<button
								class={sectionButton}
								onclick={() => moveSection(index, 1)}
								disabled={busy || index === sections.length - 1}
								aria-label="Move {section.title} down"
								title="Move down"
							>
								<ArrowDown size={13} strokeWidth={1.5} />
							</button>
							<button
								class={sectionButton}
								onclick={() =>
									(editing = {
										id: section.id,
										title: section.title,
										description: section.description
									})}
								disabled={busy}
								aria-label="Edit {section.title}"
								title="Edit"
							>
								<Pencil size={13} strokeWidth={1.5} />
							</button>
							<button
								class={sectionButtonDanger}
								onclick={() => deleteSection(section)}
								disabled={busy}
								aria-label="Delete section {section.title}"
								title="Delete"
							>
								<X size={13} strokeWidth={1.5} />
							</button>
						</div>
					{/if}
				</li>
			{/each}
		</ol>
		{#if unsectioned}
			<p class="subtle text-[0.82rem]">
				{unsectioned} photo{unsectioned === 1 ? ' isn’t' : 's aren’t'} in a section yet. Visitors see
				{unsectioned === 1 ? 'it' : 'them'} first, above the sections.
			</p>
		{/if}
	{:else}
		<p class="subtle text-[0.82rem]">
			Sections split one gallery into parts, such as the days of a shoot. Visitors see each under
			its own heading and can download it on its own. Create one, select photos, then move them in.
		</p>
	{/if}
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class="relative"
	ondragenter={(event) => {
		if (!hasFiles(event)) return;
		event.preventDefault();
		dragDepth++;
	}}
	ondragover={(event) => {
		if (hasFiles(event)) event.preventDefault();
	}}
	ondragleave={(event) => {
		if (hasFiles(event)) dragDepth = Math.max(0, dragDepth - 1);
	}}
	ondrop={(event) => {
		if (!hasFiles(event)) return;
		event.preventDefault();
		dragDepth = 0;
		uploader?.start([...(event.dataTransfer?.files ?? [])]);
	}}
>
	{#if dragDepth > 0}
		<div
			class="pointer-events-none absolute inset-0 z-30 grid items-start justify-items-center border border-dashed border-foreground bg-overlay pt-[min(30vh,14rem)] backdrop-blur-[4px]"
			aria-hidden="true"
			transition:fade={{ duration: 200 }}
		>
			<div class="sticky top-[40vh] grid justify-items-center gap-[0.4rem] text-center">
				<Upload size={26} strokeWidth={1.25} />
				<p class="font-serif text-[1.6rem]">Drop to Upload</p>
				<span class="subtle">
					{uploadSection === ''
						? sections.length
							? 'Into no section'
							: 'Into this album'
						: `Into “${sectionNames.get(uploadSection)}”`}
				</span>
			</div>
		</div>
	{/if}

	<!-- Glass while stuck under the admin bar; on a phone the wrapped toolbar is too tall to keep on screen. -->
	<div
		class="sticky top-0 z-20 mb-5 flex flex-wrap items-center gap-x-5 gap-y-3 border-b border-(--glass-edge) bg-(--glass-fill) py-3 text-[0.86rem] backdrop-filter-(--glass-blur) max-[960px]:top-[60px] max-[720px]:static"
	>
		<div class="flex items-center gap-2">
			<Button onclick={() => uploader?.browse()} variant="default" size="sm">
				<Upload size={13} /> Upload
			</Button>
			{#if sections.length}
				<NativeSelect
					bind:value={uploadSection}
					aria-label="Section new uploads go into"
					title="Section new uploads go into"
					size="sm"
					class="w-auto max-w-[14rem]"
				>
					<option value="">Into no section</option>
					{#each sections as section (section.id)}
						<option value={section.id}>Into {section.title}</option>
					{/each}
				</NativeSelect>
			{/if}
		</div>

		<div class="flex items-center gap-3 tabular-nums [&_[data-variant=link]]:text-[0.6875rem]">
			{#if selected.size}
				<strong>{selected.size}</strong> selected
				<Button onclick={clearSelection} variant="link">Deselect</Button>
			{:else}
				<span class="subtle">{shown.length} photo{shown.length === 1 ? '' : 's'}</span>
			{/if}
			<Button onclick={selectAll} disabled={!shown.length} variant="link">Select All</Button>
		</div>

		<div class="ml-auto flex flex-wrap items-center gap-x-4 gap-y-2">
			{#if sections.length}
				<label class="flex items-center gap-[0.6rem]">
					<span class="label">Show</span>
					<NativeSelect
						bind:value={show}
						onchange={() => {
							anchor = null;
							visible = PAGE;
						}}
						size="sm"
						class="w-auto max-w-[14rem]"
					>
						<option value="all">All sections</option>
						{#each sections as section (section.id)}
							<option value={section.id}>{section.title}</option>
						{/each}
						<option value="none">No section</option>
					</NativeSelect>
				</label>
			{/if}

			<label class="flex items-center gap-[0.6rem]">
				<span class="label">Sort</span>
				<NativeSelect
					bind:value={sort}
					onchange={() => {
						if (sort === 'random') seed = Math.floor(Math.random() * 1e9);
						anchor = null;
					}}
					size="sm"
					class="w-auto max-w-[14rem]"
				>
					<option value="oldest">Oldest</option>
					<option value="newest">Newest</option>
					<option value="downloads">Most downloaded</option>
					<option value="opens">Most opened</option>
					<option value="random">Random</option>
					<option value="name">Filename A–Z</option>
				</NativeSelect>
			</label>
			<Segmented
				label="Thumbnail size"
				options={[
					{ value: 'small', label: 'Small thumbnails', icon: Grid3x3 },
					{ value: 'large', label: 'Large thumbnails', icon: Grid2x2 }
				]}
				bind:value={() => size, setSize}
			/>
		</div>

		{#if selected.size}
			<div
				class="flex basis-full flex-wrap items-center gap-[0.4rem] border-t pt-3"
				transition:slide={{ duration: 250 }}
			>
				{#if sections.length}
					<NativeSelect
						bind:value={moveChoice}
						aria-label="Section to move to"
						size="sm"
						class="w-auto max-w-[14rem]"
					>
						<option value="">Move to section…</option>
						{#each sections as section (section.id)}
							<option value={section.id}>{section.title}</option>
						{/each}
						<option value="none">No section</option>
					</NativeSelect>
					<Button
						disabled={moveChoice === '' || busy}
						onclick={moveSelected}
						variant="secondary"
						size="sm"
					>
						Move
					</Button>
				{/if}
				{#if tags.length}
					<NativeSelect
						bind:value={tagChoice}
						aria-label="Tag to apply"
						size="sm"
						class="w-auto max-w-[14rem]"
					>
						<option value="">Choose tag…</option>
						{#each tags as tag (tag.id)}<option value={tag.id}>{tag.name}</option>{/each}
					</NativeSelect>
					<Button
						disabled={!tagChoice || busy}
						onclick={() => applyTag(true)}
						variant="secondary"
						size="sm"
					>
						Apply
					</Button>
					<Button
						disabled={!tagChoice || busy}
						onclick={() => applyTag(false)}
						variant="secondary"
						size="sm"
					>
						Remove
					</Button>
				{/if}
				<Button onclick={deleteSelected} disabled={busy} variant="destructive" size="sm">
					<Trash2 size={13} /> Delete
				</Button>
			</div>
		{/if}
	</div>

	<Uploader
		bind:this={uploader}
		{albumId}
		dropzone={!all.length}
		sectionId={uploadSection === '' ? null : uploadSection}
		onuploaded={(photo) => (uploaded = [...uploaded, photo])}
		ondone={async ({ ok, failed, skipped }) => {
			await refresh();
			if (ok) feedback.toast(`Uploaded ${plural(ok, 'file')}`);
			if (failed) feedback.toast(`${plural(failed, 'upload')} failed`, 'error');
			if (skipped && ok + failed)
				feedback.toast(`Skipped ${plural(skipped, 'file')} that aren’t photos or videos`);
		}}
	/>

	<div class={[wide.current && 'grid grid-cols-[minmax(0,1fr)_300px] items-start gap-8']}>
		<div>
			{#if !wide.current}
				<div class="mb-5 grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] items-start gap-3">
					<details class="group rounded-md border bg-card">
						<summary class={summary}>
							<Tag size={14} strokeWidth={1.5} /> Tags
							<span class="bg-surface px-[0.4rem] py-[0.05rem] text-[0.6875rem] tracking-normal">
								{tags.length}
							</span>
							<ChevronDown
								class="ml-auto transition-transform duration-300 ease-editorial group-open:rotate-180"
								size={14}
								strokeWidth={1.5}
							/>
						</summary>
						<div class="px-4 pb-4">{@render tagsBody()}</div>
					</details>
					<details class="group rounded-md border bg-card">
						<summary class={summary}>
							<Layers size={14} strokeWidth={1.5} /> Sections
							<span class="bg-surface px-[0.4rem] py-[0.05rem] text-[0.6875rem] tracking-normal">
								{sections.length}
							</span>
							<ChevronDown
								class="ml-auto transition-transform duration-300 ease-editorial group-open:rotate-180"
								size={14}
								strokeWidth={1.5}
							/>
						</summary>
						<div class="px-4 pb-4">{@render sectionsBody()}</div>
					</details>
				</div>
			{/if}

			{#if sorted.length}
				{#each groups as group, groupIndex (group.key)}
					{@const section = group.section}
					{@const closed = collapsed.has(group.key)}
					{@const remaining = Math.max(0, visible - group.start)}
					{#if grouped}
						<!-- Each section of the grid under its own heading, as visitors see the gallery. -->
						<header
							class={[
								'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-t pt-[0.9rem] pb-3 max-[560px]:grid-cols-1',
								groupIndex === 0 ? 'mt-0' : 'mt-7'
							]}
						>
							<button
								class="flex min-w-0 cursor-pointer items-baseline gap-[0.6rem] border-0 bg-transparent p-0 text-left text-inherit"
								onclick={() => toggleGroup(group.key)}
								aria-expanded={!closed}
							>
								<ChevronDown
									class={[
										'flex-none self-center text-muted-foreground transition-transform duration-400 ease-editorial',
										closed && '-rotate-90'
									]}
									size={16}
									strokeWidth={1.5}
								/>
								<span class="truncate font-serif text-[1.35rem]">
									{section ? section.title : 'Not in a section'}
								</span>
								<span class="subtle flex-none text-[0.8rem]">
									{plural(group.photos.length, 'photo')}
								</span>
							</button>
							<div class="flex items-center gap-5 max-[560px]:pl-[calc(16px+0.6rem)]">
								{#if group.photos.length}
									<Button onclick={() => selectGroup(group)} variant="link">
										{group.photos.every((photo) => selected.has(photo.id))
											? 'Deselect'
											: 'Select All'}
									</Button>
								{/if}
								{#if section}
									<Button onclick={() => uploadInto(section)} disabled={busy} variant="link">
										<Upload size={12} /> Upload Here
									</Button>
								{/if}
							</div>
							{#if !section}
								<p class="subtle col-span-full m-0 pl-[calc(16px+0.6rem)] text-[0.82rem]">
									Visitors see these first, above the sections.
								</p>
							{:else if section.description && !closed}
								<p class="subtle col-span-full m-0 pl-[calc(16px+0.6rem)] text-[0.82rem]">
									{section.description}
								</p>
							{/if}
						</header>
					{/if}
					{#if !closed}
						{#if group.photos.length}
							<ul
								class={[
									'm-0 grid list-none p-0',
									size === 'large'
										? 'grid-cols-[repeat(auto-fill,minmax(min(100%,280px),1fr))] gap-5'
										: 'grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-[0.85rem] max-[560px]:grid-cols-[repeat(auto-fill,minmax(110px,1fr))] max-[560px]:gap-[0.6rem]'
								]}
							>
								{#each group.photos.slice(0, remaining) as photo, i (photo.id)}
									{@render tile(photo, group.start + i)}
								{/each}
							</ul>
						{:else if section}
							<p
								class="subtle m-0 rounded-md border border-dashed border-border-strong p-5 text-center text-[0.82rem]"
							>
								No photos in this section yet. Select photos and move them here, or upload straight
								into it.
							</p>
						{/if}
					{/if}
				{/each}
				{#if ordered.length > visible}
					<div class="mt-8 flex justify-center" bind:this={sentinel}>
						<Button onclick={() => (visible += PAGE)} size="sm">
							Show more ({ordered.length - visible} remaining)
						</Button>
					</div>
				{/if}
			{:else if all.length}
				<div
					class="mt-4 grid justify-items-center gap-3 rounded-md border px-4 py-14 text-center text-muted-foreground"
				>
					<Layers size={26} strokeWidth={1} />
					<p>
						{show === 'none'
							? 'Every photo is in a section.'
							: 'No photos in this section yet. Select some under All sections and move them in.'}
					</p>
					<Button onclick={() => (show = 'all')} size="sm">Show All Sections</Button>
				</div>
			{/if}
		</div>

		{#if wide.current}
			<aside
				class="sticky top-22 grid max-h-[calc(100svh-7rem)] [scrollbar-width:thin] gap-4 overflow-y-auto"
			>
				<section class="rounded-md border bg-card px-[1.1rem] py-4">
					<h3 class="{panelHeading} mb-[0.85rem]"><Tag size={14} strokeWidth={1.5} /> Tags</h3>
					{@render tagsBody()}
				</section>
				<section class="rounded-md border bg-card px-[1.1rem] py-4">
					<h3 class="{panelHeading} mb-[0.85rem]">
						<Layers size={14} strokeWidth={1.5} /> Sections
					</h3>
					{@render sectionsBody()}
				</section>
				<p class="subtle text-[0.82rem]">
					Click a photo to select it. Shift-click to select a range.
				</p>
			</aside>
		{/if}
	</div>
</div>
