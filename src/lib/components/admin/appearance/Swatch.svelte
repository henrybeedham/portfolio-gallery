<script lang="ts">
	import type { ThemeSwatch } from '#lib/types.js';

	interface Props {
		/** One variant, or two for a scheme that follows the device (light left, dark right). */
		swatch: ThemeSwatch;
		dark?: ThemeSwatch;
		/** A smaller drawing, for theme cards. */
		small?: boolean;
	}

	let { swatch, dark, small = false }: Props = $props();
</script>

{#snippet page(s: ThemeSwatch)}
	<span
		class="page"
		style:--w-bg={s.bg}
		style:--w-surface={s.surface}
		style:--w-text={s.text}
		style:--w-muted={s.muted}
		style:--w-border={s.border}
		style:--w-accent={s.accent}
	>
		<span class="w-head"><span class="w-title"></span><span class="w-dot"></span></span>
		<span class="w-line"></span>
		<span class="w-tiles"><span></span><span></span><span></span></span>
		<span class="w-panel"><span class="w-line short"></span><span class="w-button"></span></span>
	</span>
{/snippet}

<span class="swatch" class:small aria-hidden="true">
	{@render page(swatch)}
	{#if dark}
		<span class="half">{@render page(dark)}</span>
	{/if}
</span>

<style>
	.swatch {
		position: relative;
		display: block;
		aspect-ratio: 16 / 10;
		overflow: hidden;
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		font-size: 12px;
	}

	.swatch.small {
		font-size: 8px;
	}

	.half {
		position: absolute;
		inset: 0;
		clip-path: inset(0 0 0 50%);
	}

	.page {
		position: absolute;
		inset: 0;
		display: grid;
		grid-template-rows: auto auto 1fr auto;
		gap: 7%;
		padding: 9% 10%;
		background: var(--w-bg);
	}

	.small .page {
		gap: 9%;
		padding: 11% 12%;
	}

	.w-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.w-title {
		width: 46%;
		height: 0.55em;
		background: var(--w-text);
	}

	.w-dot {
		width: 0.55em;
		height: 0.55em;
		border-radius: 50%;
		background: var(--w-accent);
	}

	.w-line {
		width: 70%;
		height: 0.3em;
		background: var(--w-muted);
		opacity: 0.7;
	}

	.w-line.short {
		width: 45%;
	}

	.w-tiles {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 6%;
	}

	.w-tiles span {
		background: var(--w-surface);
		border: 1px solid var(--w-border);
	}

	.w-panel {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 4% 5%;
		background: var(--w-surface);
		border: 1px solid var(--w-border);
	}

	.w-button {
		width: 22%;
		height: 0.55em;
		background: var(--w-accent);
	}

	.small .w-line,
	.small .w-panel {
		display: none;
	}

	.small .page {
		grid-template-rows: auto 1fr;
	}
</style>
