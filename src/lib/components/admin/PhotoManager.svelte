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
</script>

{#snippet tile(photo: AdminPhoto, index: number)}
	{@const isSelected = selected.has(photo.id)}
	<li class="tile" class:selected={isSelected}>
		<button
			class="pick"
			onclick={(event) => onpick(photo, index, event)}
			aria-pressed={isSelected}
			aria-label="Select {photo.name}"
		>
			<img src={mediaUrl(photo, 'thumb')} alt="" loading="lazy" decoding="async" />
			<span class="check">
				{#if isSelected}<Check size={13} strokeWidth={2.5} />{/if}
			</span>
			<span class="flags">
				{#if photo.id === coverPhotoId}<span class="flag">
						<Star size={10} /> Cover
					</span>{/if}
				{#if photo.id === backgroundPhotoId}<span class="flag">Background</span>{/if}
				{#if photo.kind === 'video'}<span class="flag">
						Video {formatDuration(photo.duration)}
					</span>{/if}
			</span>
		</button>
		<div class="hover-actions">
			<button
				title="Set as cover"
				aria-label="Set {photo.name} as cover"
				onclick={() => action('Cover', { action: 'set-cover', photoId: photo.id }, 'Cover updated')}
				disabled={busy || photo.id === coverPhotoId}
			>
				<Star size={14} strokeWidth={1.5} />
			</button>
			<button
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
				class="danger"
				title="Delete photo"
				aria-label="Delete {photo.name}"
				onclick={() => deleteOne(photo)}
				disabled={busy}
			>
				<Trash2 size={14} strokeWidth={1.5} />
			</button>
		</div>
		<div class="meta">
			<span class="name" title={photo.name}>{photo.name}</span>
			<span class="details">
				{formatBytes(photo.size)}
				<span class="counts">
					{#if photo.opens}
						<span class="downloads" title="Opened in the viewer">
							<Eye size={11} />
							{photo.opens}
						</span>
					{/if}
					<span class="downloads" title="Downloads">
						<Download size={11} />
						{photo.downloads}
					</span>
				</span>
			</span>
			{#if photo.tags.length}
				<span class="tile-tags">
					{#each photo.tags as tagId (tagId)}
						{#if tagNames.get(tagId)}<span>{tagNames.get(tagId)}</span>{/if}
					{/each}
				</span>
			{/if}
		</div>
	</li>
{/snippet}

{#snippet tagsBody()}
	<div class="organise-head">
		<form class="new-tag" onsubmit={createTag}>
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
		<ul class="tag-list">
			{#each tags as tag (tag.id)}
				<li>
					<span>{tag.name}</span>
					<span class="subtle">{tagCounts.get(tag.id) ?? 0}</span>
					<button onclick={() => deleteTag(tag)} aria-label="Delete tag {tag.name}" disabled={busy}>
						<X size={12} />
					</button>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="subtle small">
			Tags let visitors filter the gallery (for example “Ceremony”, “Portraits”). Create one, select
			photos, then apply it.
		</p>
	{/if}
{/snippet}

{#snippet sectionsBody()}
	<div class="organise-head">
		<form class="new-tag" onsubmit={createSection}>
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
		<ol class="section-list">
			{#each sections as section, index (section.id)}
				<li>
					{#if editing?.id === section.id}
						<form class="section-edit" onsubmit={saveSection}>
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
							<div class="section-edit-actions">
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
						<div class="section-text">
							<span class="section-title">{section.title}</span>
							{#if section.description}<span class="subtle">{section.description}</span>{/if}
						</div>
						<span class="subtle count">{sectionCounts.get(section.id) ?? 0}</span>
						<div class="section-actions">
							<button
								onclick={() => moveSection(index, -1)}
								disabled={busy || index === 0}
								aria-label="Move {section.title} up"
								title="Move up"
							>
								<ArrowUp size={13} strokeWidth={1.5} />
							</button>
							<button
								onclick={() => moveSection(index, 1)}
								disabled={busy || index === sections.length - 1}
								aria-label="Move {section.title} down"
								title="Move down"
							>
								<ArrowDown size={13} strokeWidth={1.5} />
							</button>
							<button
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
								class="danger"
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
			<p class="subtle small">
				{unsectioned} photo{unsectioned === 1 ? ' isn’t' : 's aren’t'} in a section yet. Visitors see
				{unsectioned === 1 ? 'it' : 'them'} first, above the sections.
			</p>
		{/if}
	{:else}
		<p class="subtle small">
			Sections split one gallery into parts, such as the days of a shoot. Visitors see each under
			its own heading and can download it on its own. Create one, select photos, then move them in.
		</p>
	{/if}
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class="manager"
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
		<div class="drop-overlay" aria-hidden="true" transition:fade={{ duration: 200 }}>
			<div>
				<Upload size={26} strokeWidth={1.25} />
				<p>Drop to Upload</p>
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

	<div class="toolbar">
		<div class="upload-group">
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

		<div class="selection">
			{#if selected.size}
				<strong>{selected.size}</strong> selected
				<Button onclick={clearSelection} variant="link">Deselect</Button>
			{:else}
				<span class="subtle">{shown.length} photo{shown.length === 1 ? '' : 's'}</span>
			{/if}
			<Button onclick={selectAll} disabled={!shown.length} variant="link">Select All</Button>
		</div>

		<div class="filters">
			{#if sections.length}
				<label class="sort">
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

			<label class="sort">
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
			<div class="bulk" transition:slide={{ duration: 250 }}>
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

	<div class="layout" class:wide={wide.current}>
		<div class="main">
			{#if !wide.current}
				<div class="organise">
					<details>
						<summary>
							<Tag size={14} strokeWidth={1.5} /> Tags
							<span class="count">{tags.length}</span>
							<ChevronDown class="chevron" size={14} strokeWidth={1.5} />
						</summary>
						<div class="organise-body">{@render tagsBody()}</div>
					</details>
					<details>
						<summary>
							<Layers size={14} strokeWidth={1.5} /> Sections
							<span class="count">{sections.length}</span>
							<ChevronDown class="chevron" size={14} strokeWidth={1.5} />
						</summary>
						<div class="organise-body">{@render sectionsBody()}</div>
					</details>
				</div>
			{/if}

			{#if sorted.length}
				{#each groups as group, groupIndex (group.key)}
					{@const section = group.section}
					{@const closed = collapsed.has(group.key)}
					{@const remaining = Math.max(0, visible - group.start)}
					{#if grouped}
						<header class="group-head" class:closed class:first={groupIndex === 0}>
							<button
								class="group-toggle"
								onclick={() => toggleGroup(group.key)}
								aria-expanded={!closed}
							>
								<ChevronDown class="chevron" size={16} strokeWidth={1.5} />
								<span class="group-title">{section ? section.title : 'Not in a section'}</span>
								<span class="subtle group-count">{plural(group.photos.length, 'photo')}</span>
							</button>
							<div class="group-actions">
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
								<p class="subtle small group-note">Visitors see these first, above the sections.</p>
							{:else if section.description && !closed}
								<p class="subtle small group-note">{section.description}</p>
							{/if}
						</header>
					{/if}
					{#if !closed}
						{#if group.photos.length}
							<ul class="grid" class:large={size === 'large'}>
								{#each group.photos.slice(0, remaining) as photo, i (photo.id)}
									{@render tile(photo, group.start + i)}
								{/each}
							</ul>
						{:else if section}
							<p class="subtle small group-empty">
								No photos in this section yet. Select photos and move them here, or upload straight
								into it.
							</p>
						{/if}
					{/if}
				{/each}
				{#if ordered.length > visible}
					<div class="more" bind:this={sentinel}>
						<Button onclick={() => (visible += PAGE)} size="sm">
							Show more ({ordered.length - visible} remaining)
						</Button>
					</div>
				{/if}
			{:else if all.length}
				<div class="empty">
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
			<aside class="aside">
				<section class="aside-card">
					<h3><Tag size={14} strokeWidth={1.5} /> Tags</h3>
					{@render tagsBody()}
				</section>
				<section class="aside-card">
					<h3><Layers size={14} strokeWidth={1.5} /> Sections</h3>
					{@render sectionsBody()}
				</section>
				<p class="subtle small">Click a photo to select it. Shift-click to select a range.</p>
			</aside>
		{/if}
	</div>
</div>

<style>
	.small {
		font-size: 0.82rem;
	}

	.new-tag {
		display: flex;
		gap: 0.5rem;
	}

	.new-tag :global(input) {
		flex: 1;
		min-width: 0;
		min-height: 36px;
		padding-block: 0.4rem;
		font-size: 0.86rem;
	}

	.tag-list {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.tag-list li {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.3rem 0.35rem 0.3rem 0.7rem;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		font-size: 0.82rem;
	}

	.tag-list button {
		display: grid;
		place-items: center;
		width: 20px;
		height: 20px;
		border: 0;
		background: none;
		color: var(--text-subtle);
		cursor: pointer;
	}

	.tag-list button:hover {
		color: var(--danger);
	}

	.section-list {
		display: grid;
		list-style: none;
		margin: 0 0 0.6rem;
		padding: 0;
		border-top: 1px solid var(--border);
	}

	.section-list li {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto auto;
		align-items: center;
		gap: 0.75rem;
		padding: 0.55rem 0;
		border-bottom: 1px solid var(--border);
		font-size: 0.86rem;
	}

	.section-text {
		display: grid;
		min-width: 0;
	}

	.section-text .subtle {
		font-size: 0.78rem;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.section-list .count {
		font-variant-numeric: tabular-nums;
	}

	.section-actions {
		display: flex;
		gap: 2px;
	}

	.section-actions button {
		display: grid;
		place-items: center;
		width: 28px;
		height: 28px;
		border: 0;
		background: none;
		color: var(--text-subtle);
		cursor: pointer;
	}

	.section-actions button:hover:not(:disabled) {
		color: var(--text);
		background: var(--surface);
	}

	.section-actions button.danger:hover:not(:disabled) {
		color: var(--danger);
	}

	.section-actions button:disabled {
		opacity: 0.35;
		cursor: default;
	}

	.section-edit {
		grid-column: 1 / -1;
		display: grid;
		gap: 0.5rem;
	}

	.section-edit :global(input),
	.section-edit :global(textarea) {
		font-size: 0.86rem;
	}

	.section-edit-actions {
		display: flex;
		gap: 0.5rem;
	}

	.manager {
		position: relative;
	}

	/* Each section of the grid under its own heading, as visitors see the gallery. */
	.group-head {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		gap: 0.25rem 1rem;
		margin-top: 1.75rem;
		padding-top: 0.9rem;
		padding-bottom: 0.75rem;
		border-top: 1px solid var(--border);
	}

	.group-head.first {
		margin-top: 0;
	}

	.group-toggle {
		display: flex;
		align-items: baseline;
		gap: 0.6rem;
		min-width: 0;
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		text-align: left;
		cursor: pointer;
	}

	.group-toggle :global(.chevron) {
		flex: none;
		align-self: center;
		color: var(--text-muted);
		transition: transform 0.4s var(--ease);
	}

	.group-head.closed .group-toggle :global(.chevron) {
		transform: rotate(-90deg);
	}

	.group-title {
		overflow: hidden;
		font-family: var(--font-serif);
		font-size: 1.35rem;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	.group-count {
		flex: none;
		font-size: 0.8rem;
	}

	.group-actions {
		display: flex;
		align-items: center;
		gap: 1.25rem;
	}

	.group-note {
		grid-column: 1 / -1;
		margin: 0;
		padding-left: calc(16px + 0.6rem);
	}

	.group-empty {
		margin: 0;
		padding: 1.25rem;
		border: 1px dashed var(--border-strong);
		border-radius: var(--radius);
		text-align: center;
	}

	@media (max-width: 560px) {
		.group-head {
			grid-template-columns: 1fr;
		}

		.group-actions {
			padding-left: calc(16px + 0.6rem);
		}
	}

	.drop-overlay {
		position: absolute;
		inset: 0;
		z-index: 30;
		display: grid;
		place-items: start center;
		padding-top: min(30vh, 14rem);
		border: 1px dashed var(--text);
		background: var(--overlay);
		backdrop-filter: blur(4px);
		-webkit-backdrop-filter: blur(4px);
		pointer-events: none;
	}

	.drop-overlay div {
		position: sticky;
		top: 40vh;
		display: grid;
		justify-items: center;
		gap: 0.4rem;
		text-align: center;
	}

	.drop-overlay p {
		font-family: var(--font-serif);
		font-size: 1.6rem;
	}

	.toolbar {
		position: sticky;
		top: 0;
		z-index: 20;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem 1.25rem;
		padding: 0.75rem 0;
		margin-bottom: 1.25rem;
		background: var(--glass-fill);
		-webkit-backdrop-filter: var(--glass-blur);
		backdrop-filter: var(--glass-blur);
		border-bottom: 1px solid var(--glass-edge);
		font-size: 0.86rem;
	}

	@media (max-width: 959px) {
		.toolbar {
			top: 60px;
		}
	}

	/* On a phone the wrapped toolbar is too tall to keep on screen. */
	@media (max-width: 719px) {
		.toolbar {
			position: static;
		}
	}

	.upload-group {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.selection {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		font-variant-numeric: tabular-nums;
	}

	.selection :global([data-variant='link']) {
		font-size: 0.6875rem;
	}

	.filters {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1rem;
		margin-left: auto;
	}

	.bulk {
		flex-basis: 100%;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem;
		padding-top: 0.75rem;
		border-top: 1px solid var(--border);
	}

	.sort {
		display: flex;
		align-items: center;
		gap: 0.6rem;
	}

	.layout.wide {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 300px;
		gap: 2rem;
		align-items: start;
	}

	.aside {
		position: sticky;
		top: 5.5rem;
		display: grid;
		gap: 1rem;
		max-height: calc(100svh - 7rem);
		overflow-y: auto;
		scrollbar-width: thin;
	}

	.aside-card {
		padding: 1rem 1.1rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--bg-elevated);
	}

	.aside-card h3,
	.organise summary {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		font-family: var(--font-sans);
		font-size: 0.72rem;
		font-weight: 500;
		letter-spacing: 0.16em;
		text-transform: uppercase;
	}

	.aside-card h3 {
		margin-bottom: 0.85rem;
	}

	.organise {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
		gap: 0.75rem;
		align-items: start;
		margin-bottom: 1.25rem;
	}

	.organise details {
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--bg-elevated);
	}

	.organise summary {
		padding: 0.85rem 1rem;
		cursor: pointer;
		list-style: none;
	}

	.organise summary::-webkit-details-marker {
		display: none;
	}

	.organise summary :global(.chevron) {
		margin-left: auto;
		transition: transform 0.3s var(--ease);
	}

	.organise details[open] summary :global(.chevron) {
		transform: rotate(180deg);
	}

	.organise .count {
		padding: 0.05rem 0.4rem;
		background: var(--surface);
		font-size: 0.6875rem;
		letter-spacing: 0;
	}

	.organise-body {
		padding: 0 1rem 1rem;
	}

	.organise-head {
		margin-bottom: 0.85rem;
	}

	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
		gap: 0.85rem;
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.grid.large {
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr));
		gap: 1.25rem;
	}

	@media (max-width: 560px) {
		.grid {
			grid-template-columns: repeat(auto-fill, minmax(110px, 1fr));
			gap: 0.6rem;
		}
	}

	.tile {
		position: relative;
		min-width: 0;
	}

	.pick {
		position: relative;
		display: block;
		width: 100%;
		aspect-ratio: 1;
		padding: 0;
		border: 0;
		background: var(--placeholder);
		overflow: hidden;
		border-radius: var(--photo-radius);
		cursor: pointer;
		user-select: none;
	}

	.pick img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		transition: transform 0.3s var(--ease);
	}

	.pick::after {
		content: '';
		position: absolute;
		inset: 0;
		border-radius: inherit;
		box-shadow: inset 0 0 0 1px var(--photo-edge);
		pointer-events: none;
		transition: box-shadow 0.15s;
	}

	.selected .pick::after {
		box-shadow: inset 0 0 0 3px var(--text);
	}

	/* Corners concentric with the tile's, as in PhotoGallery. */
	.selected .pick img {
		transform: scale(0.94);
		border-radius: max(0px, var(--photo-radius) - 3px);
	}

	.check {
		position: absolute;
		top: 8px;
		left: 8px;
		display: grid;
		place-items: center;
		width: 22px;
		height: 22px;
		border: 1.5px solid #fff;
		border-radius: max(var(--photo-radius) - 8px, var(--radius-sm) / 2);
		background: rgba(0, 0, 0, 0.2);
		color: var(--bg);
		opacity: 0;
		transition: opacity 0.15s;
	}

	.pick:hover .check,
	.selected .check {
		opacity: 1;
	}

	.selected .check {
		background: var(--text);
		border-color: var(--text);
	}

	.flags {
		position: absolute;
		left: 8px;
		bottom: 8px;
		display: flex;
		gap: 0.3rem;
	}

	.flag {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		padding: 0.15rem 0.45rem;
		background: rgba(20, 18, 15, 0.72);
		color: #fff;
		font-size: 0.6875rem;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.hover-actions {
		position: absolute;
		top: 8px;
		right: 8px;
		display: flex;
		gap: 2px;
		opacity: 0;
		transition: opacity 0.15s;
	}

	.tile:hover .hover-actions,
	.tile:focus-within .hover-actions {
		opacity: 1;
	}

	@media (hover: none) {
		.hover-actions {
			opacity: 1;
		}
	}

	.hover-actions button {
		display: grid;
		place-items: center;
		width: 28px;
		height: 28px;
		border: 0;
		background: rgba(251, 248, 242, 0.92);
		color: #26231f;
		cursor: pointer;
	}

	.hover-actions button:hover:not(:disabled) {
		background: #fff;
	}

	.hover-actions button.danger:hover:not(:disabled) {
		background: var(--danger);
		color: #fff;
	}

	.hover-actions button:disabled {
		opacity: 0.45;
		cursor: default;
	}

	.meta {
		display: grid;
		gap: 0.15rem;
		padding-top: 0.45rem;
		font-size: 0.76rem;
	}

	.name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.details {
		display: flex;
		justify-content: space-between;
		color: var(--text-subtle);
	}

	.counts {
		display: inline-flex;
		gap: 0.6rem;
	}

	.downloads {
		display: inline-flex;
		align-items: center;
		gap: 0.2rem;
	}

	.tile-tags {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem;
		margin-top: 0.15rem;
	}

	.tile-tags span {
		padding: 0.05rem 0.4rem;
		background: var(--surface);
		font-size: 0.6875rem;
		color: var(--text-muted);
	}

	.more {
		display: flex;
		justify-content: center;
		margin-top: 2rem;
	}

	.empty {
		display: grid;
		justify-items: center;
		gap: 0.75rem;
		padding: 3.5rem 1rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		color: var(--text-muted);
		text-align: center;
		margin-top: 1rem;
	}
</style>
