<script lang="ts">
	import { untrack } from 'svelte';
	import { beforeNavigate, goto } from '$app/navigation';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import Check from '@lucide/svelte/icons/check';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import ColorField from '#lib/components/admin/appearance/ColorField.svelte';
	import Preview from '#lib/components/admin/appearance/Preview.svelte';
	import { api, feedback } from '#lib/components/admin/feedback.svelte.js';
	import { contrast as ratio, flatten, parseColor } from '#lib/color.js';
	import {
		TOKEN_GROUPS,
		deriveColors,
		oppositeSeeds,
		resolveVariant,
		type Seeds,
		type Variant,
		type VariantSource
	} from '#lib/theme-colors.js';
	import type { PageProps } from './$types';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';

	let { data }: PageProps = $props();

	const start = untrack(() => structuredClone(data.draft));
	let name = $state(start.name);
	let description = $state(start.description);
	let sources = $state<Record<Variant, VariantSource | null>>({
		light: start.light,
		dark: start.dark
	});
	let side = $state<Variant>(start.light ? 'light' : 'dark');
	let dirty = $state(false);
	let saving = $state(false);
	let advanced = $state(false);

	const other = $derived<Variant>(side === 'light' ? 'dark' : 'light');

	/** The seeds a side is drawn from: its own, or generated from the other side's. */
	function seedsOf(variant: Variant): Seeds {
		const own = sources[variant];
		if (own) return own.seeds;
		const from: Variant = variant === 'light' ? 'dark' : 'light';
		return oppositeSeeds((sources[from] as VariantSource).seeds, from);
	}

	const colors = $derived.by(() => ({
		light: resolveVariant(sources.light ?? { seeds: seedsOf('light'), colors: {} }, 'light'),
		dark: resolveVariant(sources.dark ?? { seeds: seedsOf('dark'), colors: {} }, 'dark')
	}));
	const current = $derived(sources[side]);
	const fromSeeds = $derived(deriveColors(seedsOf(side), side));
	const handSetCount = $derived(current ? Object.keys(current.colors).length : 0);

	function change(apply: () => void) {
		apply();
		dirty = true;
	}

	function setSeed(key: keyof Seeds, value: string) {
		if (!current || !parseColor(value)) return;
		change(() => (current.seeds[key] = value));
	}

	function setToken(key: string, value: string) {
		if (!current) return;
		change(() => {
			if (value) current.colors[key] = value;
			else delete current.colors[key];
		});
	}

	function designSide() {
		change(() => (sources[side] = { seeds: seedsOf(side), colors: {} }));
	}

	function generateSide() {
		change(() => (sources[side] = null));
	}

	function resetHandSet() {
		if (!current) return;
		change(() => (current.colors = {}));
	}

	/* ------------------------------------------------------------ checks */

	interface Pair {
		label: string;
		fg: string;
		bg: string;
		/** 4.5 for text, 3 for large text and lines. */
		min: number;
	}

	const checks = $derived.by((): (Pair & { ratio: number })[] => {
		const c = colors[side];
		const pairs: Pair[] = [
			{ label: 'Text on page', fg: c.text, bg: c.bg, min: 4.5 },
			{ label: 'Muted text', fg: c['text-muted'], bg: c.bg, min: 4.5 },
			{ label: 'Highlight on page', fg: c.highlight ?? c.text, bg: c.bg, min: 3 },
			{ label: 'Text on selected', fg: c['accent-text'], bg: c.accent, min: 4.5 }
		];
		return pairs.flatMap((pair) => {
			const fg = parseColor(pair.fg);
			const bg = parseColor(pair.bg);
			if (!fg || !bg) return [];
			const page = parseColor(c.bg) ?? bg;
			const solidBg = flatten(bg, page);
			return [{ ...pair, ratio: ratio(flatten(fg, solidBg), solidBg) }];
		});
	});

	/* -------------------------------------------------------------- save */

	async function save() {
		if (!name.trim()) {
			feedback.toast('Give the theme a name', 'error');
			return;
		}
		saving = true;
		try {
			const result = await api<{ id: string; warnings: string[] }>('/admin/api/appearance', {
				action: 'save-theme',
				id: data.id,
				draft: {
					name,
					description,
					light: sources.light,
					dark: sources.dark,
					invoice: data.draft.invoice
				}
			});
			dirty = false;
			feedback.toast(result.warnings.length ? result.warnings.join(' ') : `Saved ${name}`);
			await goto('/admin/appearance', { invalidateAll: true });
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		} finally {
			saving = false;
		}
	}

	beforeNavigate(({ cancel, to, type }) => {
		if (!dirty || saving) return;
		cancel();
		if (type === 'leave' || !to) return;
		feedback
			.confirm({
				title: 'Leave without saving?',
				message: 'Your changes to this theme will be lost.',
				confirmLabel: 'Leave',
				danger: true
			})
			.then((ok) => {
				if (ok) {
					dirty = false;
					goto(to.url);
				}
			});
	});

	const seedFields: { key: keyof Seeds; label: string }[] = [
		{ key: 'bg', label: 'Background' },
		{ key: 'text', label: 'Text' },
		{ key: 'accent', label: 'Accent' }
	];
</script>

<svelte:head>
	<title>{data.id ? `Edit ${start.name}` : 'New Theme'} — {data.settings.siteTitle}</title>
</svelte:head>

<Button href="/admin/appearance" variant="link" class="back">
	<ArrowLeft size={14} /> Appearance
</Button>

<header class="ui-head">
	<div>
		<p class="eyebrow">Theme</p>
		<h1>{name.trim() || (data.id ? start.name : 'New Theme')}</h1>
	</div>
	<div class="ui-actions">
		<Button href="/admin/appearance" variant="secondary" size="sm">Cancel</Button>
		<Button type="submit" onclick={save} disabled={saving} variant="default" size="sm">
			{#if saving}<span class="spinner"></span>{/if} Save Theme
		</Button>
	</div>
</header>

{#if data.builtIn}
	<Alert.Root class="notice">
		This is a built-in theme. Saving replaces it here until you delete your version, which brings
		the original back.
	</Alert.Root>
{/if}

<div class="editor">
	<div class="form">
		<Card.Root tag="section">
			<Field.Field>
				<Field.Label for="name">Name</Field.Label>
				<Input
					id="name"
					maxlength={40}
					bind:value={name}
					oninput={() => (dirty = true)}
					placeholder="e.g. Harbour"
				/>
			</Field.Field>
			<Field.Field>
				<Field.Label for="description">
					Description <span class="optional">optional</span>
				</Field.Label>
				<Input
					id="description"
					maxlength={200}
					bind:value={description}
					oninput={() => (dirty = true)}
					placeholder="Shown when hovering over the theme"
				/>
			</Field.Field>
		</Card.Root>

		<Card.Root tag="section">
			<div class="sides" role="tablist">
				{#each ['light', 'dark'] as const as variant (variant)}
					<button
						type="button"
						role="tab"
						aria-selected={side === variant}
						class:active={side === variant}
						onclick={() => (side = variant)}
					>
						<span
							class="dot"
							style:background={colors[variant].bg}
							style:border-color={colors[variant].border}
						>
							<span style:background={colors[variant].highlight ?? colors[variant].text}></span>
						</span>
						{variant === 'light' ? 'Light' : 'Dark'}
						{#if !sources[variant]}<span class="tag">Generated</span>{/if}
					</button>
				{/each}
			</div>

			{#if !current}
				<div class="generated">
					<p>
						This side is generated from the {other} side, so it changes when that side does. Design it
						yourself to choose its colours.
					</p>
					<Button type="button" onclick={designSide} size="sm">Design This Side</Button>
				</div>
			{:else}
				<div class="seeds">
					{#each seedFields as field (field.key)}
						<ColorField
							id="seed-{side}-{field.key}"
							label={field.label}
							value={current.seeds[field.key]}
							onchange={(value) => setSeed(field.key, value)}
						/>
					{/each}
				</div>
				<p class="hint">
					Everything else is worked out from these three. Use an accent the same as the text for a
					quiet, monochrome theme.
				</p>
				{#if sources[other]}
					<Button type="button" onclick={generateSide} variant="link">
						Generate this side from the {other} side instead
					</Button>
				{/if}
			{/if}

			<ul class="checks">
				{#each checks as check (check.label)}
					<li class:low={check.ratio < check.min}>
						{#if check.ratio < check.min}
							<TriangleAlert size={13} strokeWidth={1.5} />
						{:else}
							<Check size={13} strokeWidth={1.5} />
						{/if}
						{check.label}
						<span>{check.ratio.toFixed(1)}:1</span>
					</li>
				{/each}
			</ul>
		</Card.Root>

		{#if current}
			<Card.Root tag="section">
				<button
					type="button"
					class="advanced-toggle"
					aria-expanded={advanced}
					onclick={() => (advanced = !advanced)}
				>
					<span>
						<span class="setting-title">Advanced</span>
						<span class="hint">
							{handSetCount
								? `${handSetCount} of the ${side} colours set by hand; they don’t follow the seeds.`
								: 'Set any single colour by hand.'}
						</span>
					</span>
					<span class="chevron" class:open={advanced}>›</span>
				</button>
				{#if advanced}
					{#if handSetCount}
						<Button type="button" onclick={resetHandSet} variant="link" class="reset-all">
							Reset all to the seeds
						</Button>
					{/if}
					{#each TOKEN_GROUPS as group (group.label)}
						<div class="group">
							<span class="label">{group.label}</span>
							{#each group.tokens as token (token.key)}
								<ColorField
									id="token-{side}-{token.key}"
									label={token.label}
									value={current.colors[token.key] ?? ''}
									fallback={fromSeeds[token.key] ?? ''}
									resettable
									onchange={(value) => setToken(token.key, value)}
								/>
							{/each}
						</div>
					{/each}
					<p class="hint">
						Charts and job stages have sensible colours when left empty. Highlight is the colour of
						solid buttons, labels and focus rings.
					</p>
				{/if}
			</Card.Root>
		{/if}
	</div>

	<aside class="preview-column">
		<span class="label">Preview · {side === 'light' ? 'Light' : 'Dark'}</span>
		<Preview
			colors={colors[side]}
			variant={side}
			photos={data.photos}
			siteTitle={data.settings.siteTitle}
		/>
	</aside>
</div>

<style>
	.back {
		display: inline-flex;
		margin-bottom: 1.5rem;
	}

	.notice {
		margin-bottom: 1.5rem;
		border: 1px solid var(--border-strong);
		color: var(--text-muted);
	}

	.editor {
		display: grid;
		gap: 2rem;
		align-items: start;
	}

	@media (min-width: 1100px) {
		.editor {
			grid-template-columns: minmax(0, 1.1fr) minmax(340px, 1fr);
		}

		.preview-column {
			position: sticky;
			top: 1.5rem;
		}
	}

	.form {
		display: grid;
		gap: 1.5rem;
	}

	.optional {
		text-transform: none;
		letter-spacing: 0;
		color: var(--text-subtle);
		margin-left: 0.3rem;
	}

	.sides {
		display: grid;
		grid-template-columns: 1fr 1fr;
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
	}

	.sides button {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.55rem;
		padding: 0.7rem;
		border: 0;
		background: transparent;
		font-size: 0.86rem;
		color: var(--text-muted);
		cursor: pointer;
	}

	.sides button + button {
		border-left: 1px solid var(--border);
	}

	.sides button.active {
		background: var(--surface);
		color: var(--text);
	}

	.dot {
		position: relative;
		width: 18px;
		height: 18px;
		border: 1px solid;
		border-radius: 50%;
	}

	.dot span {
		position: absolute;
		inset: 4px;
		border-radius: 50%;
	}

	.tag {
		font-size: 0.6875rem;
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: var(--text-subtle);
	}

	.generated {
		display: grid;
		gap: 1rem;
		justify-items: start;
		color: var(--text-muted);
	}

	.seeds {
		display: grid;
		gap: 0.75rem;
	}

	.checks {
		list-style: none;
		margin: 0;
		padding: 0.9rem 0 0;
		border-top: 1px solid var(--border);
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
		gap: 0.4rem 1rem;
		font-size: 0.8rem;
		color: var(--text-muted);
	}

	.checks li {
		display: flex;
		align-items: center;
		gap: 0.4rem;
	}

	.checks li span {
		margin-left: auto;
		font-variant-numeric: tabular-nums;
		color: var(--text-subtle);
	}

	.checks li.low {
		color: var(--warning);
	}

	.advanced-toggle {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		width: 100%;
		padding: 0;
		border: 0;
		background: none;
		text-align: left;
		cursor: pointer;
	}

	.advanced-toggle > span:first-child {
		display: grid;
		gap: 0.2rem;
	}

	.setting-title {
		font-size: 0.95rem;
	}

	.chevron {
		font-size: 1.4rem;
		color: var(--text-subtle);
		transition: transform 0.3s var(--ease);
	}

	.chevron.open {
		transform: rotate(90deg);
	}

	.reset-all {
		justify-self: start;
	}

	.group {
		display: grid;
		gap: 0.6rem;
		padding-top: 1rem;
		border-top: 1px solid var(--border);
	}

	.preview-column {
		display: grid;
		gap: 0.6rem;
	}
</style>
