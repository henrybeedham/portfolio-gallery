<script lang="ts" module>
	export interface BarItem {
		key: string;
		label: string;
		value: number;
		note?: string;
		href?: string;
	}
</script>

<script lang="ts">
	import { chart } from './styles.js';

	interface Props {
		label: string;
		items: BarItem[];
		format: (value: number) => string;
		color?: string;
		empty?: string;
		/** Each item's share of the total, after its value. Off for lists that aren't parts of a whole. */
		shares?: boolean;
	}

	let {
		label,
		items,
		format,
		color = 'var(--viz-1)',
		empty = 'Nothing to show.',
		shares = true
	}: Props = $props();

	const max = $derived(Math.max(0, ...items.map((item) => item.value)));
	const total = $derived(items.reduce((sum, item) => sum + item.value, 0));
	let active = $state<string | null>(null);

	const share = (value: number) => (total ? Math.round((value / total) * 100) : 0);
</script>

<figure class={chart.figure} aria-label={label}>
	{#if items.length && max > 0}
		<ul class="m-0 grid list-none gap-[0.15rem] p-0">
			{#each items as item (item.key)}
				<li
					class={[
						'grid grid-cols-[minmax(90px,34%)_minmax(0,1fr)] items-center gap-x-4 gap-y-[0.2rem] py-[0.45rem] transition-opacity duration-150 ease-editorial',
						active !== null && active !== item.key && 'opacity-50'
					]}
					onpointerenter={() => (active = item.key)}
					onpointerleave={() => (active = null)}
				>
					<span class="truncate text-[0.86rem]">
						{#if item.href}<a
								href={item.href}
								class="no-underline hover:underline hover:underline-offset-3"
							>
								{item.label}
							</a>{:else}{item.label}{/if}
					</span>
					<span class="flex min-w-0 items-center gap-[0.6rem]">
						<span
							class="h-2.5 flex-none rounded-r-[4px]"
							style:width="calc((100% - 7.5rem) * {Math.max(0.006, item.value / max)})"
							style:background={color}
						></span>
						<span class="text-[0.82rem] whitespace-nowrap tabular-nums">
							{format(item.value)}
							{#if shares}<span class="ml-[0.3rem] text-subtle">{share(item.value)}%</span>{/if}
						</span>
					</span>
					{#if item.note}<span class="col-start-2 text-[0.74rem] text-subtle">
							{item.note}
						</span>{/if}
				</li>
			{/each}
		</ul>
	{:else}
		<p class={chart.empty}>{empty}</p>
	{/if}
</figure>
