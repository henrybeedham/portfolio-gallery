<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import Grid2x2 from '@lucide/svelte/icons/grid-2x2';
	import LayoutGrid from '@lucide/svelte/icons/layout-grid';
	import ThemePicker from './ThemePicker.svelte';
	import SchemePicker from './appearance/SchemePicker.svelte';
	import Toggle from './Toggle.svelte';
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
	class="album-form"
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
	<section class="group">
		<h3>Album information</h3>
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
			<div class="slug-input">
				<span class="prefix">/</span>
				<Input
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
			</div>
			<Field.Description>
				Album URL: <span class="url">{origin}/{effectiveSlug || '…'}</span>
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
			<Field.Field class="narrow">
				<Field.Label for="album_date">Album date</Field.Label>
				<Input id="album_date" type="date" name="album_date" bind:value={albumDate} />
			</Field.Field>
		{/if}
	</section>

	<section class="group">
		<h3>Visibility</h3>
		<div class="toggles">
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

	<section class="group">
		<h3>Access</h3>
		<div class="toggles">
			<Toggle
				name="password_enabled"
				label="Password protection"
				description="Visitors must enter a password to view and download."
				bind:checked={passwordEnabled}
			/>
		</div>
		{#if passwordEnabled}
			<Field.Field class="narrow">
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
			<Field.Field class="narrow">
				<Field.Label for="expires">Expires</Field.Label>
				<div class="inline">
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

	<section class="group">
		<h3>Appearance</h3>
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
			<div class="options two">
				{#each layouts as option (option.value)}
					<label class="option" class:checked={layout === option.value}>
						<input type="radio" name="layout" value={option.value} bind:group={layout} />
						<option.icon size={18} strokeWidth={1.4} />
						<span>
							<strong>{option.label}</strong>
							<small>{option.hint}</small>
						</span>
					</label>
				{/each}
			</div>
		</Field.Field>

		<Field.Field>
			<span class="label">Default photo order</span>
			<div class="segmented">
				{#each sorts as option (option.value)}
					<label class:checked={sortOrder === option.value}>
						<input type="radio" name="sort_order" value={option.value} bind:group={sortOrder} />
						{option.label}
					</label>
				{/each}
			</div>
		</Field.Field>

		<div class="toggles">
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

	<div class="submit">
		<Button type="submit" disabled={saving} variant="default">
			{#if saving}<span class="spinner"></span>{/if}
			{mode === 'create' ? 'Create Album' : 'Save Changes'}
		</Button>
	</div>
</form>

<style>
	.album-form {
		display: grid;
		gap: 2.5rem;
	}

	.group {
		display: grid;
		gap: 1.4rem;
	}

	.group h3 {
		font-size: 1.35rem;
		padding-bottom: 0.75rem;
		border-bottom: 1px solid var(--border);
	}

	.narrow {
		max-width: 420px;
	}

	.slug-input {
		display: flex;
		align-items: stretch;
	}

	.prefix {
		display: grid;
		place-items: center;
		padding: 0 0.85rem;
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		border-right: 0;
		background: var(--surface);
		color: var(--text-subtle);
	}

	.url {
		color: var(--text-muted);
		word-break: break-all;
	}

	.toggles {
		display: grid;
		gap: 1.1rem;
	}

	.inline {
		display: flex;
		align-items: center;
		gap: 1rem;
	}

	.options {
		display: grid;
		gap: 0.75rem;
	}

	.options.two {
		grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
	}

	.option {
		display: flex;
		align-items: center;
		gap: 0.85rem;
		padding: 0.9rem 1rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--bg-elevated);
		cursor: pointer;
		transition: border-color 0.2s;
	}

	.option:hover {
		border-color: var(--border-strong);
	}

	.option.checked {
		border-color: var(--text);
	}

	.option input,
	.segmented input {
		position: absolute;
		opacity: 0;
		pointer-events: none;
	}

	.option span {
		display: grid;
	}

	.option strong {
		font-weight: 500;
		font-size: 0.92rem;
	}

	.option small {
		font-size: 0.78rem;
		color: var(--text-subtle);
	}

	.submit {
		position: sticky;
		bottom: 0;
		display: flex;
		justify-content: flex-end;
		padding-block: 1rem;
		background: linear-gradient(to top, var(--bg) 70%, transparent);
	}

	:global(.input[aria-invalid='true']) {
		border-color: var(--danger);
	}
</style>
