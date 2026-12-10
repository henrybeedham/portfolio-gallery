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
			await goto('/admin/settings/appearance', { invalidateAll: true });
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

<Button href="/admin/settings/appearance" variant="link" class="mb-6">
	<ArrowLeft size={14} /> Appearance
</Button>

<header class="mb-9 flex flex-wrap items-end justify-between gap-4">
	<div>
		<p class="eyebrow">Theme</p>
		<h1 class="mt-2 text-page-title">{name.trim() || (data.id ? start.name : 'New Theme')}</h1>
	</div>
	<div class="flex flex-wrap gap-2">
		<Button href="/admin/settings/appearance" variant="secondary" size="sm">Cancel</Button>
		<Button onclick={save} disabled={saving} variant="default" size="sm">
			{#if saving}<span class="spinner"></span>{/if} Save Theme
		</Button>
	</div>
</header>

{#if data.builtIn}
	<Alert.Root class="mb-6 border-border-strong bg-transparent text-muted-foreground">
		This is a built-in theme. Saving replaces it here until you delete your version, which brings
		the original back.
	</Alert.Root>
{/if}

<div class="grid items-start gap-8 min-[1100px]:grid-cols-[minmax(0,1.1fr)_minmax(340px,1fr)]">
	<div class="grid gap-6">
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
					Description <span class="ml-[0.3rem] tracking-normal text-subtle normal-case">
						optional
					</span>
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
			<div class="grid grid-cols-[1fr_1fr] rounded-sm border" role="tablist">
				{#each ['light', 'dark'] as const as variant (variant)}
					<button
						type="button"
						role="tab"
						aria-selected={side === variant}
						class={[
							'flex cursor-pointer items-center justify-center gap-[0.55rem] border-0 p-[0.7rem] text-[0.86rem] not-first:border-l',
							side === variant
								? 'bg-surface text-foreground'
								: 'bg-transparent text-muted-foreground'
						]}
						onclick={() => (side = variant)}
					>
						<span
							class="relative size-[18px] rounded-full border"
							style:background={colors[variant].bg}
							style:border-color={colors[variant].border}
						>
							<span
								class="absolute inset-1 rounded-full"
								style:background={colors[variant].highlight ?? colors[variant].text}
							></span>
						</span>
						{variant === 'light' ? 'Light' : 'Dark'}
						{#if !sources[variant]}<span
								class="text-[0.6875rem] tracking-[0.14em] text-subtle uppercase"
							>
								Generated
							</span>{/if}
					</button>
				{/each}
			</div>

			{#if !current}
				<div class="grid justify-items-start gap-4 text-muted-foreground">
					<p>
						This side is generated from the {other} side, so it changes when that side does. Design it
						yourself to choose its colours.
					</p>
					<Button type="button" onclick={designSide} size="sm">Design This Side</Button>
				</div>
			{:else}
				<div class="grid gap-3">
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

			<ul
				class="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-x-4 gap-y-[0.4rem] border-t p-0 pt-[0.9rem] text-[0.8rem] text-muted-foreground"
			>
				{#each checks as check (check.label)}
					<li class={['flex items-center gap-[0.4rem]', check.ratio < check.min && 'text-warning']}>
						{#if check.ratio < check.min}
							<TriangleAlert size={13} strokeWidth={1.5} />
						{:else}
							<Check size={13} strokeWidth={1.5} />
						{/if}
						{check.label}
						<span class="ml-auto text-subtle tabular-nums">{check.ratio.toFixed(1)}:1</span>
					</li>
				{/each}
			</ul>
		</Card.Root>

		{#if current}
			<Card.Root tag="section">
				<button
					type="button"
					class="flex w-full cursor-pointer items-center justify-between gap-4 border-0 bg-transparent p-0 text-left"
					aria-expanded={advanced}
					onclick={() => (advanced = !advanced)}
				>
					<span class="grid gap-[0.2rem]">
						<span class="text-[0.95rem]">Advanced</span>
						<span class="hint">
							{handSetCount
								? `${handSetCount} of the ${side} colours set by hand; they don’t follow the seeds.`
								: 'Set any single colour by hand.'}
						</span>
					</span>
					<span
						class={[
							'text-[1.4rem] text-subtle transition-transform duration-300 ease-editorial',
							advanced && 'rotate-90'
						]}
					>
						›
					</span>
				</button>
				{#if advanced}
					{#if handSetCount}
						<Button type="button" onclick={resetHandSet} variant="link" class="justify-self-start">
							Reset all to the seeds
						</Button>
					{/if}
					{#each TOKEN_GROUPS as group (group.label)}
						<div class="grid gap-[0.6rem] border-t pt-4">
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
						Charts{data.settings.features.jobs ? ' and job stages' : ''} have sensible colours when left
						empty. Highlight is the colour of solid buttons, labels and focus rings.
					</p>
				{/if}
			</Card.Root>
		{/if}
	</div>

	<aside class="grid gap-[0.6rem] min-[1100px]:sticky min-[1100px]:top-6">
		<span class="label">Preview · {side === 'light' ? 'Light' : 'Dark'}</span>
		<Preview
			colors={colors[side]}
			variant={side}
			photos={data.photos}
			siteTitle={data.settings.siteTitle}
		/>
	</aside>
</div>
