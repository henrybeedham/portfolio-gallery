<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import Copy from '@lucide/svelte/icons/copy';
	import Download from '@lucide/svelte/icons/download';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Upload from '@lucide/svelte/icons/upload';
	import ThemePicker from '#lib/components/admin/ThemePicker.svelte';
	import ActionMenu, { type MenuItem } from '#lib/components/admin/ActionMenu.svelte';
	import SchemePicker from '#lib/components/admin/appearance/SchemePicker.svelte';
	import RangeSlider from '#lib/components/admin/appearance/RangeSlider.svelte';
	import { api, feedback } from '#lib/components/admin/feedback.svelte.js';
	import { DENSITIES, type Density, type Scheme, type ThemeSummary } from '#lib/types.js';
	import type { PageProps } from './$types';
	import { Button } from '#lib/components/ui/button/index.js';
	import { NativeSelect } from '#lib/components/ui/native-select/index.js';

	let { data }: PageProps = $props();

	const a = $derived(data.appearance);
	const siteTheme = $derived(data.themes.find((t) => t.id === a.theme));

	// Sliders show where they're being dragged, then follow the saved value.
	let radius = $state<number | null>(null);
	let contrast = $state<number | null>(null);
	let glass = $state<number | null>(null);
	let photoGap = $state<number | null>(null);

	let busy = $state<string | null>(null);
	let themeInput = $state<HTMLInputElement>();
	let fontInput = $state<HTMLInputElement>();
	let notes = $state<string[]>([]);

	async function save(patch: Record<string, unknown>, message = 'Appearance saved') {
		try {
			await api('/admin/api/appearance', { action: 'settings', patch });
			await invalidateAll();
			feedback.toast(message);
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		}
	}

	/** Shows a rounding while it's dragged, before it's saved. */
	function previewRadius(value: number) {
		radius = value;
		const root = document.documentElement.style;
		root.setProperty('--radius', `${value}px`);
		root.setProperty('--radius-sm', `${Math.round(value * 6) / 10}px`);
	}

	async function saveRadius(value: number) {
		await save({ radius: value });
		const root = document.documentElement.style;
		root.removeProperty('--radius');
		root.removeProperty('--radius-sm');
		radius = null;
	}

	/** Shows a glass opacity while it's dragged, before it's saved. */
	function previewGlass(value: number) {
		glass = value;
		document.documentElement.style.setProperty('--glass', String(value / 100));
	}

	/** Shows a photo spacing while it's dragged, before it's saved. */
	function previewPhotoGap(value: number) {
		photoGap = value;
		document.documentElement.style.setProperty('--photo-gap', `${value}px`);
	}

	async function savePhotoGap(value: number) {
		await save({ photoGap: value });
		document.documentElement.style.removeProperty('--photo-gap');
		photoGap = null;
	}

	async function saveGlass(value: number) {
		await save({ glass: value });
		document.documentElement.style.removeProperty('--glass');
		glass = null;
	}

	async function saveContrast(value: number) {
		await save({ contrast: value });
		contrast = null;
	}

	const densityLabels: Record<Density, string> = {
		compact: 'Compact',
		comfortable: 'Comfortable',
		spacious: 'Spacious'
	};

	/* ------------------------------------------------------------ themes */

	async function duplicate(theme: ThemeSummary) {
		busy = theme.id;
		try {
			const { id } = await api<{ id: string }>('/admin/api/appearance', {
				action: 'duplicate-theme',
				id: theme.id
			});
			await goto(`/admin/settings/appearance/themes/${id}`);
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		} finally {
			busy = null;
		}
	}

	async function remove(theme: ThemeSummary) {
		const uses = data.inUse[theme.id];
		const ok = await feedback.confirm({
			title: `Delete “${theme.name}”?`,
			message:
				(theme.source === 'replaced'
					? 'Your version is deleted and the built-in theme with the same name comes back.'
					: theme.source === 'built-in'
						? 'It’s removed from every picker. Restore Built-in Themes brings it back.'
						: 'This can’t be undone; export it first to keep a copy.') +
				(uses && theme.source !== 'replaced'
					? ` It’s used for ${uses}, which will go back to the default theme.`
					: ''),
			confirmLabel: 'Delete Theme',
			danger: true
		});
		if (!ok) return;
		busy = theme.id;
		try {
			await api('/admin/api/appearance', { action: 'delete-theme', id: theme.id });
			await invalidateAll();
			feedback.toast(`Deleted ${theme.name}`);
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		} finally {
			busy = null;
		}
	}

	/** Edit (themes made here), Duplicate, Export and Delete, behind each card's More button. */
	function themeActions(theme: ThemeSummary): MenuItem[] {
		const lastOne = data.themes.length === 1 && theme.source !== 'replaced';
		return [
			...(theme.source !== 'built-in'
				? [{ label: 'Edit', icon: Pencil, href: `/admin/settings/appearance/themes/${theme.id}` }]
				: []),
			{
				label: 'Duplicate',
				icon: Copy,
				disabled: busy === theme.id,
				onclick: () => duplicate(theme)
			},
			{
				label: 'Export',
				icon: Download,
				href: `/admin/api/themes/${theme.id}`,
				download: `${theme.id}.json`
			},
			{
				label: theme.source === 'replaced' ? 'Delete Your Version' : 'Delete',
				icon: Trash2,
				danger: true,
				disabled: busy === theme.id || lastOne,
				onclick: () => remove(theme)
			}
		];
	}

	async function restoreBuiltIns() {
		try {
			await api('/admin/api/appearance', { action: 'restore-built-ins' });
			await invalidateAll();
			feedback.toast('Built-in themes restored');
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		}
	}

	interface ImportResult {
		saved: { id: string; file: string; replaced: boolean; warnings: string[] }[];
		failed: { file: string; error: string }[];
	}

	async function importThemes(files: FileList | null) {
		if (!files?.length) return;
		const body = new FormData();
		for (const file of files) body.append('themes', file);
		busy = 'import';
		notes = [];
		try {
			const response = await fetch('/admin/api/themes', { method: 'POST', body });
			const result = (await response.json().catch(() => ({}))) as ImportResult & {
				message?: string;
			};
			if (!response.ok) throw new Error(result.message ?? 'The import failed.');
			notes = [
				...result.failed.map((f) => `${f.file}: ${f.error}`),
				...result.saved.flatMap((s) => s.warnings.map((w) => `${s.file}: ${w}`))
			];
			if (result.saved.length) {
				await invalidateAll();
				const updated = result.saved.some((s) => s.replaced);
				feedback.toast(
					`${updated ? 'Updated' : 'Imported'} ${result.saved.map((s) => s.id).join(', ')}`
				);
			} else {
				feedback.toast('No themes were imported', 'error');
			}
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		} finally {
			busy = null;
			if (themeInput) themeInput.value = '';
		}
	}

	/* ------------------------------------------------------------- fonts */

	const builtInFonts = $derived(data.fonts.filter((f) => f.source === 'built-in'));
	const uploadedFonts = $derived(data.fonts.filter((f) => f.source === 'uploaded'));

	async function uploadFonts(files: FileList | null) {
		if (!files?.length) return;
		const body = new FormData();
		for (const file of files) body.append('fonts', file);
		busy = 'fonts';
		notes = [];
		try {
			const response = await fetch('/admin/api/fonts', { method: 'POST', body });
			const result = (await response.json().catch(() => ({}))) as {
				saved?: { family: string }[];
				failed?: { file: string; error: string }[];
				message?: string;
			};
			if (!response.ok) throw new Error(result.message ?? 'The upload failed.');
			notes = (result.failed ?? []).map((f) => `${f.file}: ${f.error}`);
			if (result.saved?.length) {
				await invalidateAll();
				const families = [...new Set(result.saved.map((s) => s.family))].join(', ');
				feedback.toast(`Added ${families}`);
			}
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		} finally {
			busy = null;
			if (fontInput) fontInput.value = '';
		}
	}

	async function setCategory(id: string, category: string) {
		try {
			await api(`/admin/api/fonts/${id}`, { category });
			await invalidateAll();
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		}
	}

	async function removeFont(id: string, name: string) {
		const used = a.headingFont === id || a.bodyFont === id;
		const ok = await feedback.confirm({
			title: `Delete “${name}”?`,
			message: used
				? 'It’s in use, so the default font comes back where it was used.'
				: 'Its files are deleted from the server.',
			confirmLabel: 'Delete Font',
			danger: true
		});
		if (!ok) return;
		try {
			await api(`/admin/api/fonts/${id}`, undefined, 'DELETE');
			await invalidateAll();
			feedback.toast(`Deleted ${name}`);
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		}
	}
</script>

<svelte:head>
	<title>Appearance — {data.settings.siteTitle}</title>
</svelte:head>

<header class="mb-9 flex flex-wrap items-end justify-between gap-4">
	<div>
		<p class="eyebrow">Settings</p>
		<h1 class="mt-2 text-page-title">Appearance</h1>
	</div>
</header>

<div class="grid max-w-[980px] grid-cols-1 gap-12">
	<section class="grid grid-cols-1 gap-5">
		<div class="grid gap-[0.35rem] [&_h2]:text-[1.6rem]">
			<h2>Colour scheme</h2>
			<p class="hint">
				How visitors see the site. System follows each visitor’s device, switching with its light or
				dark setting.
			</p>
		</div>
		<SchemePicker
			name="scheme"
			value={a.scheme}
			theme={siteTheme}
			onchange={(scheme) => save({ scheme })}
		/>
	</section>

	<section class="grid grid-cols-1 gap-5">
		<div
			class="flex flex-wrap items-end justify-between gap-4 [&_h2]:text-[1.6rem] [&>div:first-child]:grid [&>div:first-child]:gap-[0.35rem]"
		>
			<div>
				<h2>Themes</h2>
				<p class="hint">
					Every theme has a light and a dark side. Albums can choose their own under Details →
					Appearance.
				</p>
			</div>
			<div class="flex flex-wrap gap-2">
				<Button href="/admin/settings/appearance/themes/new" variant="secondary" size="sm">
					<Plus size={13} /> Create Theme
				</Button>
				<input
					bind:this={themeInput}
					type="file"
					accept=".json,application/json"
					multiple
					class="visually-hidden"
					onchange={(event) => importThemes(event.currentTarget.files)}
					tabindex="-1"
					aria-hidden="true"
				/>
				<Button
					type="button"
					onclick={() => themeInput?.click()}
					disabled={busy === 'import'}
					variant="secondary"
					size="sm"
				>
					{#if busy === 'import'}<span class="spinner"></span>{:else}<Upload size={13} />{/if}
					Import Theme
				</Button>
			</div>
		</div>

		{#if notes.length}
			<ul class="m-0 grid gap-1 pl-8">
				{#each notes as note, i (i)}<li>{note}</li>{/each}
			</ul>
		{/if}

		<ThemePicker
			themes={data.themes}
			name="theme"
			value={a.theme}
			scheme={a.scheme}
			onchange={(theme) => save({ theme })}
		>
			{#snippet actions(theme)}
				<ActionMenu label="More for {theme.name}" items={themeActions(theme)} />
			{/snippet}
		</ThemePicker>
		<p class="hint">
			Built-in themes can’t be edited; duplicate one to make it your own.
			{#if data.settings.features.invoices}
				Invoices choose their style under <a href="/admin/invoices/settings">Invoices → Settings</a>
				and always print on its light side.
			{/if}
			{#if data.hiddenBuiltIns}
				<Button type="button" onclick={restoreBuiltIns} variant="link">
					Restore Built-in Themes ({data.hiddenBuiltIns})
				</Button>
			{/if}
		</p>
	</section>

	<section class="grid grid-cols-1 gap-5">
		<div class="grid gap-[0.35rem] [&_h2]:text-[1.6rem]">
			<h2>Interface</h2>
			<p class="hint">These apply to every theme, on the public site and here.</p>
		</div>
		<div class="rounded-md border bg-card">
			<div
				class="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 border-b px-[1.4rem] py-[1.1rem] last:border-b-0"
			>
				<div class="grid flex-[1_1_260px] gap-[0.2rem]">
					<span class="text-[0.95rem] text-foreground">Contrast</span>
					<span class="hint">How far muted text and lines stand out from the background.</span>
				</div>
				<div
					class="flex flex-[0_1_300px] items-center justify-end gap-[0.9rem] max-[520px]:basis-full [&_output]:min-w-[3.6rem] [&_output]:rounded-sm [&_output]:bg-surface [&_output]:px-2 [&_output]:py-[0.3rem] [&_output]:text-center [&_output]:text-[0.82rem] [&_output]:tabular-nums"
				>
					<output>{contrast ?? a.contrast}%</output>
					<RangeSlider
						min={50}
						max={150}
						step={5}
						value={a.contrast}
						label="Contrast"
						oninput={(v) => (contrast = v)}
						onchange={(v) => saveContrast(v)}
					/>
				</div>
			</div>
			<div
				class="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 border-b px-[1.4rem] py-[1.1rem] last:border-b-0"
			>
				<div class="grid flex-[1_1_260px] gap-[0.2rem]">
					<span class="text-[0.95rem] text-foreground">Corner rounding</span>
					<span class="hint"> For buttons, fields, panels, the admin sidebar and photos. </span>
				</div>
				<div
					class="flex flex-[0_1_300px] items-center justify-end gap-[0.9rem] max-[520px]:basis-full [&_output]:min-w-[3.6rem] [&_output]:rounded-sm [&_output]:bg-surface [&_output]:px-2 [&_output]:py-[0.3rem] [&_output]:text-center [&_output]:text-[0.82rem] [&_output]:tabular-nums"
				>
					<output>{radius ?? a.radius} px</output>
					<RangeSlider
						min={0}
						max={16}
						step={1}
						value={a.radius}
						label="Corner rounding"
						oninput={(v) => previewRadius(v)}
						onchange={(v) => saveRadius(v)}
					/>
				</div>
			</div>
			<div
				class="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 border-b px-[1.4rem] py-[1.1rem] last:border-b-0"
			>
				<div class="grid flex-[1_1_260px] gap-[0.2rem]">
					<span class="text-[0.95rem] text-foreground">Glass opacity</span>
					<span class="hint">
						Higher values make the header, toolbars, menus and dialogs more solid. Devices set to
						reduce transparency always get solid ones.
					</span>
				</div>
				<div
					class="flex flex-[0_1_300px] items-center justify-end gap-[0.9rem] max-[520px]:basis-full [&_output]:min-w-[3.6rem] [&_output]:rounded-sm [&_output]:bg-surface [&_output]:px-2 [&_output]:py-[0.3rem] [&_output]:text-center [&_output]:text-[0.82rem] [&_output]:tabular-nums"
				>
					<output>{glass ?? a.glass}%</output>
					<RangeSlider
						min={0}
						max={100}
						step={5}
						value={a.glass}
						label="Glass opacity"
						oninput={(v) => previewGlass(v)}
						onchange={(v) => saveGlass(v)}
					/>
				</div>
			</div>
			<div
				class="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 border-b px-[1.4rem] py-[1.1rem] last:border-b-0"
			>
				<div class="grid flex-[1_1_260px] gap-[0.2rem]">
					<label class="text-[0.95rem] text-foreground" for="textSize">Text size</label>
					<span class="hint">Everything sized with the text scales with it.</span>
				</div>
				<div class="flex flex-[0_1_300px] justify-end max-[520px]:basis-full">
					<NativeSelect
						id="textSize"
						value={String(a.textSize)}
						onchange={(e) => save({ textSize: Number(e.currentTarget.value) })}
					>
						{#each [14, 15, 16, 17, 18] as size (size)}
							<option value={String(size)}>{size} px{size === 15 ? ' (default)' : ''}</option>
						{/each}
					</NativeSelect>
				</div>
			</div>
			<div
				class="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 border-b px-[1.4rem] py-[1.1rem] last:border-b-0"
			>
				<div class="grid flex-[1_1_260px] gap-[0.2rem]">
					<label class="text-[0.95rem] text-foreground" for="density">Page spacing</label>
					<span class="hint">The margins around pages.</span>
				</div>
				<div class="flex flex-[0_1_300px] justify-end max-[520px]:basis-full">
					<NativeSelect
						id="density"
						value={a.density}
						onchange={(e) => save({ density: e.currentTarget.value })}
					>
						{#each DENSITIES as density (density)}
							<option value={density}>{densityLabels[density]}</option>
						{/each}
					</NativeSelect>
				</div>
			</div>
			<div
				class="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 border-b px-[1.4rem] py-[1.1rem] last:border-b-0"
			>
				<div class="grid flex-[1_1_260px] gap-[0.2rem]">
					<span class="text-[0.95rem] text-foreground">Space between photos</span>
					<span class="hint">The gap between photos in every gallery and on the homepage.</span>
					<!-- A strip of photo-shaped tiles, to see the spacing as it changes. -->
					<span
						class="mt-[0.6rem] grid max-w-[300px] grid-cols-6 gap-(--photo-gap)"
						aria-hidden="true"
					>
						{#each [0, 1, 2, 3, 4, 5] as i (i)}<span
								class="aspect-[3/2] rounded-(--photo-radius) border bg-placeholder"
							></span>{/each}
					</span>
				</div>
				<div
					class="flex flex-[0_1_300px] items-center justify-end gap-[0.9rem] max-[520px]:basis-full [&_output]:min-w-[3.6rem] [&_output]:rounded-sm [&_output]:bg-surface [&_output]:px-2 [&_output]:py-[0.3rem] [&_output]:text-center [&_output]:text-[0.82rem] [&_output]:tabular-nums"
				>
					<output>{photoGap ?? a.photoGap} px</output>
					<RangeSlider
						min={0}
						max={40}
						step={1}
						value={a.photoGap}
						label="Space between photos"
						oninput={(v) => previewPhotoGap(v)}
						onchange={(v) => savePhotoGap(v)}
					/>
				</div>
			</div>
		</div>
	</section>

	<section class="grid grid-cols-1 gap-5">
		<div
			class="flex flex-wrap items-end justify-between gap-4 [&_h2]:text-[1.6rem] [&>div:first-child]:grid [&>div:first-child]:gap-[0.35rem]"
		>
			<div>
				<h2>Typography</h2>
				<p class="hint">Self-hosted, so visitors’ browsers never contact a font service.</p>
			</div>
			<div class="flex flex-wrap gap-2">
				<input
					bind:this={fontInput}
					type="file"
					accept=".woff2,.woff,.ttf,.otf,font/woff2,font/woff,font/ttf,font/otf"
					multiple
					class="visually-hidden"
					onchange={(event) => uploadFonts(event.currentTarget.files)}
					tabindex="-1"
					aria-hidden="true"
				/>
				<Button
					type="button"
					onclick={() => fontInput?.click()}
					disabled={busy === 'fonts'}
					variant="secondary"
					size="sm"
				>
					{#if busy === 'fonts'}<span class="spinner"></span>{:else}<Upload size={13} />{/if}
					Upload Font
				</Button>
			</div>
		</div>
		<div class="rounded-md border bg-card">
			{#each [{ key: 'headingFont', label: 'Headings', hint: 'Titles, the hero and big numbers.' }, { key: 'bodyFont', label: 'Text', hint: 'Everything else: paragraphs, labels and buttons.' }] as role (role.key)}
				{@const value = a[role.key as 'headingFont' | 'bodyFont']}
				<div
					class="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 border-b px-[1.4rem] py-[1.1rem] last:border-b-0"
				>
					<div class="grid flex-[1_1_260px] gap-[0.2rem]">
						<label class="text-[0.95rem] text-foreground" for={role.key}>{role.label}</label>
						<span class="hint">{role.hint}</span>
					</div>
					<div class="flex flex-[0_1_300px] justify-end max-[520px]:basis-full">
						<NativeSelect
							id={role.key}
							{value}
							onchange={(e) => save({ [role.key]: e.currentTarget.value })}
						>
							<optgroup label="Serif">
								{#each builtInFonts.filter((f) => f.category === 'serif') as font (font.id)}
									<option value={font.id}>{font.name}</option>
								{/each}
							</optgroup>
							<optgroup label="Sans serif">
								{#each builtInFonts.filter((f) => f.category === 'sans') as font (font.id)}
									<option value={font.id}>{font.name}</option>
								{/each}
							</optgroup>
							{#if uploadedFonts.length}
								<optgroup label="Uploaded">
									{#each uploadedFonts as font (font.id)}
										<option value={font.id}>{font.name}</option>
									{/each}
								</optgroup>
							{/if}
						</NativeSelect>
					</div>
				</div>
			{/each}
			<div class="grid gap-[0.6rem] p-[1.4rem]">
				<p class="font-serif text-[clamp(1.6rem,3.4vw,2.3rem)] leading-[1.1] text-foreground">
					Light, stillness and <em>the moments in between</em>
				</p>
				<p class="max-w-[62ch] text-muted-foreground">
					Documentary and portrait photography for people, places and the quiet stories worth
					keeping. <strong>Every gallery is delivered privately.</strong>
				</p>
			</div>
		</div>

		{#if uploadedFonts.length}
			<ul class="m-0 list-none rounded-md border p-0">
				{#each uploadedFonts as font (font.id)}
					<li class="flex items-center gap-[0.9rem] border-b px-3 py-[0.6rem] last:border-b-0">
						<div class="grid min-w-0 flex-1">
							<span class="text-[0.9rem]">{font.name}</span>
							<span class="block text-[0.78rem] leading-normal text-subtle">
								{font.files
									.map((f) => `${f.weight}${f.style === 'italic' ? ' italic' : ''} ${f.format}`)
									.join(' · ')}
							</span>
						</div>
						<NativeSelect
							value={font.category}
							aria-label="Kind of font"
							onchange={(e) => setCategory(font.id, e.currentTarget.value)}
							size="sm"
							class="w-auto min-w-0"
						>
							<option value="serif">Serif</option>
							<option value="sans">Sans serif</option>
						</NativeSelect>
						<Button
							type="button"
							onclick={() => removeFont(font.id, font.name)}
							title="Delete"
							aria-label="Delete {font.name}"
							variant="ghostDestructive"
							size="icon"
						>
							<Trash2 size={15} strokeWidth={1.5} />
						</Button>
					</li>
				{/each}
			</ul>
		{/if}
		<p class="hint">
			Upload .woff2, .woff, .ttf or .otf files; files of one family are grouped together, so upload
			its regular, italic and bold styles.{data.settings.features.invoices
				? ' Invoices need a .woff, .ttf or .otf file of a family.'
				: ''}
		</p>
	</section>

	<section class="grid grid-cols-1 gap-5">
		<div class="grid gap-[0.35rem] [&_h2]:text-[1.6rem]">
			<h2>Admin</h2>
			<p class="hint">
				This dashboard can look different from the public site. Fonts and the interface settings
				above are shared.
			</p>
		</div>
		<div class="rounded-md border bg-card">
			<div
				class="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 border-b px-[1.4rem] py-[1.1rem] last:border-b-0"
			>
				<div class="grid flex-[1_1_260px] gap-[0.2rem]">
					<label class="text-[0.95rem] text-foreground" for="adminTheme">Theme</label>
				</div>
				<div class="flex flex-[0_1_300px] justify-end max-[520px]:basis-full">
					<NativeSelect
						id="adminTheme"
						value={a.adminTheme}
						onchange={(e) => save({ adminTheme: e.currentTarget.value })}
					>
						<option value="">Same as the site ({siteTheme?.name ?? 'default'})</option>
						{#each data.themes as theme (theme.id)}
							<option value={theme.id}>{theme.name}</option>
						{/each}
					</NativeSelect>
				</div>
			</div>
			<div
				class="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 border-b px-[1.4rem] py-[1.1rem] last:border-b-0"
			>
				<div class="grid flex-[1_1_260px] gap-[0.2rem]">
					<span class="text-[0.95rem] text-foreground">Colour scheme</span>
				</div>
				<div class="flex flex-[0_1_300px] justify-end max-[520px]:basis-full">
					<SchemePicker
						name="adminScheme"
						value={a.adminScheme}
						theme={siteTheme}
						inherit="Site"
						compact
						onchange={(adminScheme: Scheme | '') => save({ adminScheme })}
					/>
				</div>
			</div>
		</div>
	</section>
</div>
