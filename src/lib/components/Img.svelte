<script lang="ts">
	import { untrack } from 'svelte';
	import { cn } from '#lib/cn.js';
	import type { HTMLImgAttributes } from 'svelte/elements';

	type Props = Pick<
		HTMLImgAttributes,
		'src' | 'srcset' | 'sizes' | 'alt' | 'width' | 'height' | 'fetchpriority' | 'class'
	> & { eager?: boolean };

	// Named one by one: a spread (like `onload`) makes Svelte server-render inline `onload` and
	// `onerror` handlers on the image, which the CSP blocks.
	let {
		src,
		srcset,
		sizes,
		alt,
		width,
		height,
		fetchpriority,
		eager = false,
		class: className = ''
	}: Props = $props();

	// svelte-ignore state_referenced_locally
	let loaded = $state(eager);

	/**
	 * Lazy images fade in once they've loaded. The listeners are added here rather than with
	 * `onload` (see above). Images that finished before hydration are caught by `complete`.
	 *
	 * Eager images are the first ones on screen, so they're never hidden: waiting for the script to
	 * reveal them would hold back the page's largest paint.
	 */
	function fadeIn(node: HTMLImageElement) {
		if (untrack(() => loaded)) return;
		const done = () => {
			loaded = true;
		};
		if (node.complete && node.naturalWidth > 0) {
			done();
			return;
		}
		node.addEventListener('load', done, { once: true });
		node.addEventListener('error', done, { once: true });
		return () => {
			node.removeEventListener('load', done);
			node.removeEventListener('error', done);
		};
	}
</script>

<!-- Fades in once loaded; data-loaded lets a parent style it then (group-hover:data-loaded:…). -->
<img
	{src}
	{srcset}
	{sizes}
	{alt}
	{width}
	{height}
	{fetchpriority}
	class={cn(
		'opacity-0 [transition:opacity_0.7s_var(--ease),transform_0.9s_var(--ease),scale_0.9s_var(--ease),filter_0.5s_var(--ease)]',
		loaded && 'opacity-100',
		className
	)}
	data-loaded={loaded || undefined}
	loading={eager ? 'eager' : 'lazy'}
	decoding={eager ? undefined : 'async'}
	{@attach fadeIn}
/>
