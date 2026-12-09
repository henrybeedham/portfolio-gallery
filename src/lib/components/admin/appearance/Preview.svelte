<script lang="ts">
	import { TOKEN_KEYS, type Variant } from '#lib/theme-colors.js';
	import type { ImageRef } from '#lib/types.js';
	import { mediaUrl } from '#lib/utils.js';
	import { buttonVariants } from '#lib/components/ui/button/index.js';
	import { cn } from '#lib/cn.js';

	interface Props {
		colors: Record<string, string>;
		variant: Variant;
		/** Recent photos to fill the grid with; plain tiles without. */
		photos: ImageRef[];
		siteTitle: string;
	}

	let { colors, variant, photos, siteTitle }: Props = $props();

	// Every token is set, so nothing leaks in from the admin's own theme (unset ones use fallbacks).
	const style = $derived(
		[...new Set([...TOKEN_KEYS, ...Object.keys(colors)])]
			.map((key) => `--${key}:${colors[key] ?? 'initial'}`)
			.join(';') + `;color-scheme:${variant}`
	);
	const tiles = $derived(Array.from({ length: 6 }, (_, i) => photos[i] ?? null));
</script>

<div class="preview" {style}>
	<div class="bar">
		<span class="logo">{siteTitle}</span>
		<span class="nav"><span>Galleries</span><span>About</span><span>Contact</span></span>
	</div>

	<div class="hero">
		<p class="eyebrow">Wedding · June</p>
		<p class="title">Light, stillness and <em>the moments in between</em></p>
		<p class="text">A private gallery of 248 photographs, ready to download in full resolution.</p>
		<div class="actions">
			<span class={cn(buttonVariants({ variant: 'default', size: 'sm' }), 'cursor-default')}>
				View Gallery
			</span>
			<span class={cn(buttonVariants({ size: 'sm' }), 'cursor-default')}>Download All</span>
		</div>
	</div>

	<div class="tiles">
		{#each tiles as tile, i (i)}
			<span class="tile">
				{#if tile}<img src={mediaUrl(tile, 'thumb')} alt="" loading="lazy" />{/if}
			</span>
		{/each}
	</div>

	<div class="panel">
		<span class="label">Password</span>
		<span
			class="flex min-h-11 w-full items-center rounded-md border bg-elevated px-[0.85rem] text-[0.95rem] text-subtle"
		>
			••••••••
		</span>
		<div class="chips">
			<span class="chip on">Ceremony</span>
			<span class="chip">Portraits</span>
			<span class="chip">Reception</span>
		</div>
		<div class="states">
			<span class="state danger">Overdue</span>
			<span class="state warning">Expires soon</span>
			<span class="state success">Paid</span>
		</div>
		<p class="subtle small">Delivered 3 June · 1,204 views</p>
	</div>
</div>

<style>
	.preview {
		display: grid;
		gap: 1.25rem;
		padding: 1.1rem 1.2rem 1.3rem;
		background: var(--bg);
		color: var(--text);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		transition:
			background 0.3s var(--ease),
			color 0.3s var(--ease);
	}

	.bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		padding-bottom: 0.8rem;
		border-bottom: 1px solid var(--border);
	}

	.logo {
		font-family: var(--font-serif);
		font-size: 1.05rem;
	}

	.nav {
		display: flex;
		gap: 0.9rem;
		font-size: 0.58rem;
		font-weight: 500;
		letter-spacing: 0.16em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.hero {
		display: grid;
		gap: 0.6rem;
	}

	.title {
		font-family: var(--font-serif);
		font-size: 1.75rem;
		line-height: 1.08;
		letter-spacing: -0.01em;
	}

	.text {
		font-size: 0.86rem;
		color: var(--text-muted);
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-top: 0.3rem;
	}

	.tiles {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 4px;
	}

	.tile {
		aspect-ratio: 1;
		background: var(--placeholder);
		overflow: hidden;
	}

	.tile img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.panel {
		display: grid;
		gap: 0.6rem;
		padding: 1rem;
		background: var(--bg-elevated);
		border: 1px solid var(--border);
		border-radius: var(--radius);
	}

	.chips,
	.states {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
	}

	.chip {
		padding: 0.3rem 0.65rem;
		font-size: 0.72rem;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		color: var(--text-muted);
	}

	.chip.on {
		background: var(--accent);
		border-color: var(--accent);
		color: var(--accent-text);
	}

	.state {
		padding: 0.2rem 0.55rem;
		font-size: 0.62rem;
		font-weight: 500;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		border-radius: var(--radius-sm);
	}

	.state.danger {
		color: var(--danger);
		background: var(--danger-soft);
	}

	.state.warning {
		color: var(--warning);
		background: var(--warning-soft);
	}

	.state.success {
		color: var(--success);
		background: var(--success-soft);
	}

	.small {
		font-size: 0.75rem;
	}
</style>
