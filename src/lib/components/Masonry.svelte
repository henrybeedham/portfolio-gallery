<script lang="ts" generics="T">
	import type { Snippet } from 'svelte';

	interface Props {
		items: T[];
		/** Height divided by width for each item. */
		ratio: (item: T) => number;
		key: (item: T) => string | number;
		children: Snippet<[T, number]>;
	}

	let { items, ratio, key, children }: Props = $props();

	/** The column counts, chosen by the container queries in the styles below. */
	const COUNTS = [2, 3, 4];

	const round = (value: number) => Math.round(value * 1e5) / 1e5;

	/**
	 * Greedy shortest-column placement (reading order runs left to right, and it's stable when
	 * photos are appended), worked out for every column count at once. Each item gets its column and
	 * the sum of the ratios and the number of gaps above it, and CSS turns those into a position for
	 * whichever count the width calls for. So the server's HTML is already laid out at any width,
	 * nothing moves or is rebuilt when the page hydrates or the window resizes, and the items stay in
	 * one list, in reading order.
	 */
	const layout = $derived.by(() => {
		const cells = items.map(() => '');
		const heights: string[] = [];
		for (const count of COUNTS) {
			const sums = new Array<number>(count).fill(0);
			const above = new Array<number>(count).fill(0);
			const height = (c: number) => sums[c] + above[c] * 0.04;
			items.forEach((item, index) => {
				let target = 0;
				for (let c = 1; c < count; c++) if (height(c) < height(target) - 0.01) target = c;
				cells[index] +=
					`--c${count}:${target};--r${count}:${round(sums[target])};--k${count}:${above[target]};`;
				sums[target] += ratio(item) || 1;
				above[target]++;
			});
			const columns = sums.map(
				(sum, c) =>
					`calc(${round(sum)} * var(--w${count}) + ${Math.max(0, above[c] - 1)} * var(--gap))`
			);
			heights.push(`--h${count}:max(${columns.join(',')})`);
		}
		return { cells, height: heights.join(';') };
	});
</script>

<div class="masonry">
	<div class="cells" style={layout.height}>
		{#each items as item, index (key(item))}
			<div class="cell" style={layout.cells[index]}>
				{@render children(item, index)}
			</div>
		{/each}
	</div>
</div>

<style>
	.masonry {
		container-type: inline-size;
	}

	.cells {
		--gap: var(--photo-gap);
		--w2: calc((100cqw - var(--gap)) / 2);
		--w3: calc((100cqw - 2 * var(--gap)) / 3);
		--w4: calc((100cqw - 3 * var(--gap)) / 4);
		--w: var(--w2);
		position: relative;
		height: var(--h2);
	}

	.cell {
		position: absolute;
		width: var(--w);
		left: calc(var(--c2) * (var(--w) + var(--gap)));
		top: calc(var(--r2) * var(--w) + var(--k2) * var(--gap));
	}

	@container (min-width: 720px) {
		.cells {
			--w: var(--w3);
			height: var(--h3);
		}

		.cell {
			left: calc(var(--c3) * (var(--w) + var(--gap)));
			top: calc(var(--r3) * var(--w) + var(--k3) * var(--gap));
		}
	}

	@container (min-width: 1180px) {
		.cells {
			--w: var(--w4);
			height: var(--h4);
		}

		.cell {
			left: calc(var(--c4) * (var(--w) + var(--gap)));
			top: calc(var(--r4) * var(--w) + var(--k4) * var(--gap));
		}
	}
</style>
