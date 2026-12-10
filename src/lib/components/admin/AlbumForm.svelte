<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import Grid2x2 from '@lucide/svelte/icons/grid-2x2';
	import LayoutGrid from '@lucide/svelte/icons/layout-grid';
	import ThemePicker from './ThemePicker.svelte';
	import SchemePicker from './appearance/SchemePicker.svelte';
	import Toggle from './Toggle.svelte';
	import * as InputGroup from '#lib/components/ui/input-group/index.js';
	import { Segmented } from '#lib/components/ui/segmented/index.js';
	import { feedback } from './feedback.svelte.js';
	import { slugify } from '#lib/utils.js';
	import type { AlbumFormInitial, Layout, Scheme, SortOrder, ThemeSummary } from '#lib/types.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';

	interface Props {
		mode: 'create' | 'edit';
		initial: AlbumFormInitial;
		themes: ThemeSummary[];
		/** The site's theme id and scheme, which albums without their own follow. */
		siteTheme: string;
		siteScheme: Scheme;
		origin: string;
		action?: string;
		error?: string | null;
		errorField?: string | null;
		hasPassword?: boolean;
		onsaved?: () => void;
	}

	let {
		mode,
		initial,
		themes,
		siteTheme,
		siteScheme,
		origin,
		action = '',
		error = null,
		errorField = null,
		hasPassword = false,
		onsaved
	}: Props = $props();

	const start = untrack(() => initial);

	let title = $state(start.title);
	let slug = $state(start.slug);
	let slugTouched = $state(untrack(() => mode === 'edit') || !!start.slug);
	let description = $state(start.description);
	let albumDate = $state(start.albumDate);
	let isPublic = $state(start.isPublic);
	let showOnHome = $state(start.showOnHome);
	let passwordEnabled = $state(start.passwordEnabled);
	let password = $state('');
	let expiresLocal = $state('');
	let theme = $state(start.theme);
	let scheme = $state<Scheme | ''>(start.scheme);
	let layout = $state<Layout>(start.layout);
	let sortOrder = $state<SortOrder>(start.sortOrder);
	let sectionsCollapsed = $state(start.sectionsCollapsed);
	let saving = $state(false);

	const effectiveSlug = $derived(slugTouched ? slugify(slug) : slugify(title));
	const expiresIso = $derived.by(() => {
		if (!expiresLocal) return '';
		const date = new Date(expiresLocal);
		return isNaN(date.getTime()) ? '' : date.toISOString();
	});

	function toLocalInput(iso: string) {
		const date = new Date(iso);
		if (isNaN(date.getTime())) return '';
		return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
	}

	// datetime-local values depend on the browser's timezone, so they're filled in after hydration.
	onMount(() => {
		if (start.expiresAt) expiresLocal = toLocalInput(start.expiresAt);
	});

	const layouts: { value: Layout; label: string; hint: string; icon: typeof Grid2x2 }[] = [
		{ value: 'grid', label: 'Grid', hint: 'Uniform square thumbnails', icon: Grid2x2 },
		{ value: 'masonry', label: 'Masonry', hint: 'Natural aspect ratios', icon: LayoutGrid }
	];

	const sorts: { value: SortOrder; label: string }[] = [
		{ value: 'oldest', label: 'Oldest' },
		{ value: 'newest', label: 'Newest' },
		{ value: 'random', label: 'Random' }
	];

	const site = $derived(themes.find((t) => t.id === siteTheme));
	const schemeNames = { system: 'System', light: 'Light', dark: 'Dark' };
</script>

<form
	method="POST"
	{action}
	class="grid gap-10"
	use:enhance={() => {
		saving = true;
		return async ({ result, update }) => {
			await update({ reset: false });
			saving = false;
			if (result.type === 'success') {
				password = '';
				feedback.toast('Album saved');
				onsaved?.();
			} else if (result.type === 'failure') {
				feedback.toast(String(result.data?.error ?? 'Please check the form'), 'error');
			} else if (result.type === 'error') {
				feedback.toast('Something went wrong while saving', 'error');
			}
		};
	}}
>
	<section class="grid gap-[1.4rem]">
		<h3 class="border-b pb-3 text-[1.35rem]">Album information</h3>
		<Field.Field>
			<Field.Label for="title">Title</Field.Label>
			<Input
				id="title"
				name="title"
				bind:value={title}
				required
				maxlength={200}
				placeholder="e.g. Emma & James — Wedding"
				aria-invalid={errorField === 'title'}
			/>
		</Field.Field>

		<Field.Field>
			<Field.Label for="slug">URL slug</Field.Label>
			<InputGroup.Root>
				<InputGroup.Addon class="self-stretch border-r bg-surface pr-3 text-subtle">
					/
				</InputGroup.Addon>
				<InputGroup.Input
					id="slug"
					name="slug"
					value={effectiveSlug}
					oninput={(event) => {
						slugTouched = true;
						slug = event.currentTarget.value;
					}}
					placeholder="emma-and-james"
					aria-invalid={errorField === 'slug'}
				/>
			</InputGroup.Root>
			<Field.Description>
				Album URL: <span class="break-all text-muted-foreground">
					{origin}/{effectiveSlug || '…'}
				</span>
			</Field.Description>
		</Field.Field>

		<Field.Field>
			<Field.Label for="description">Description</Field.Label>
			<Textarea
				id="description"
				name="description"
				rows={5}
				bind:value={description}
				placeholder="A few words about the session. Markdown is supported: **bold**, *italic*, [links](https://…), lists and quotes."
			/>
			<Field.Description>Supports Markdown formatting.</Field.Description>
		</Field.Field>

		{#if mode === 'edit'}
			<Field.Field class="max-w-[420px]">
				<Field.Label for="album_date">Album date</Field.Label>
				<Input id="album_date" type="date" name="album_date" bind:value={albumDate} />
			</Field.Field>
		{/if}
	</section>

	<section class="grid gap-[1.4rem]">
		<h3 class="border-b pb-3 text-[1.35rem]">Visibility</h3>
		<div class="grid gap-[1.1rem]">
			<Toggle
				name="is_public"
				label="Public"
				description="Anyone with the link can view. Private albums are only visible to you."
				bind:checked={isPublic}
			/>
			<Toggle
				name="show_on_home"
				label="Show on homepage"
				description="List this album on the homepage, where search engines can find it unless it has a password. Albums that aren’t listed are only for people with the link."
				bind:checked={showOnHome}
			/>
		</div>
	</section>

	<section class="grid gap-[1.4rem]">
		<h3 class="border-b pb-3 text-[1.35rem]">Access</h3>
		<div class="grid gap-[1.1rem]">
			<Toggle
				name="password_enabled"
				label="Password protection"
				description="Visitors must enter a password to view and download."
				bind:checked={passwordEnabled}
			/>
		</div>
		{#if passwordEnabled}
			<Field.Field class="max-w-[420px]">
				<Field.Label for="password">{hasPassword ? 'Change password' : 'Password'}</Field.Label>
				<Input
					id="password"
					type="text"
					name="password"
					bind:value={password}
					autocomplete="off"
					placeholder={hasPassword
						? 'Leave blank to keep the current password'
						: 'Choose a password'}
					aria-invalid={errorField === 'password'}
				/>
			</Field.Field>
		{/if}

		{#if mode === 'edit'}
			<Field.Field class="max-w-[420px]">
				<Field.Label for="expires">Expires</Field.Label>
				<div class="flex items-center gap-4">
					<Input id="expires" type="datetime-local" bind:value={expiresLocal} />
					{#if expiresLocal}
						<Button type="button" onclick={() => (expiresLocal = '')} variant="link">Clear</Button>
					{/if}
				</div>
				<input type="hidden" name="expires_at" value={expiresIso} />
				<Field.Description>
					After this date visitors see an “expired” notice. You can still view it.
				</Field.Description>
			</Field.Field>
		{/if}
	</section>

	<section class="grid gap-[1.4rem]">
		<h3 class="border-b pb-3 text-[1.35rem]">Appearance</h3>
		<Field.Field>
			<span class="label">Theme</span>
			<ThemePicker
				{themes}
				name="theme"
				bind:value={theme}
				scheme={scheme || siteScheme}
				inherit={{ label: `Site (${site?.name ?? 'default'})`, theme: site }}
				compact
			/>
		</Field.Field>
		<Field.Field>
			<span class="label">Colour scheme</span>
			<SchemePicker
				name="scheme"
				bind:value={scheme}
				theme={themes.find((t) => t.id === theme) ?? site}
				inherit="Site ({schemeNames[siteScheme]})"
				compact
			/>
			<Field.Description>
				The album’s pages, photo pages and password screen use these instead of the site’s.
			</Field.Description>
		</Field.Field>

		<Field.Field>
			<span class="label">Gallery layout</span>
			<div class="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3">
				{#each layouts as option (option.value)}
					<label
						class={[
							'flex cursor-pointer items-center gap-[0.85rem] rounded-md border bg-card px-4 py-[0.9rem] transition-[border-color] duration-200',
							layout === option.value ? 'border-foreground' : 'hover:border-border-strong'
						]}
					>
						<input
							class="pointer-events-none absolute opacity-0"
							type="radio"
							name="layout"
							value={option.value}
							bind:group={layout}
						/>
						<option.icon size={18} strokeWidth={1.4} />
						<span class="grid">
							<strong class="text-[0.92rem] font-medium">{option.label}</strong>
							<small class="text-[0.78rem] text-subtle">{option.hint}</small>
						</span>
					</label>
				{/each}
			</div>
		</Field.Field>

		<Field.Field>
			<span class="label">Default photo order</span>
			<Segmented
				options={sorts}
				bind:value={sortOrder}
				name="sort_order"
				label="Default photo order"
			/>
		</Field.Field>

		<div class="grid gap-[1.1rem]">
			<Toggle
				name="sections_collapsed"
				label="Start sections collapsed"
				description="Each section opens as a row of small previews, and visitors click to see all of it. Only applies once the photos are split between two or more sections."
				bind:checked={sectionsCollapsed}
			/>
		</div>
	</section>

	{#if error}
		<Alert.Root role="alert" variant="destructive">{error}</Alert.Root>
	{/if}

	<div
		class="sticky bottom-0 flex justify-end bg-linear-to-t from-background from-70% to-transparent py-4"
	>
		<Button type="submit" disabled={saving} variant="default">
			{#if saving}<span class="spinner"></span>{/if}
			{mode === 'create' ? 'Create Album' : 'Save Changes'}
		</Button>
	</div>
</form>
