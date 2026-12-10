<script lang="ts" module>
	export interface LinePoint {
		key: string;
		label: string;
		value: number;
		note?: string;
	}
</script>

<script lang="ts">
	import { clampTip, niceTicks } from './scale.js';
	import { chart } from './styles.js';
	import * as Table from '#lib/components/ui/table/index.js';

	interface Props {
		label: string;
		/** What one unit is called in the tooltip, e.g. “views”. */
		unit: string;
		points: LinePoint[];
		format?: (value: number) => string;
		color?: string;
		height?: number;
		empty?: string;
	}

	let {
		label,
		unit,
		points,
		format = (value: number) => value.toLocaleString('en-GB'),
		color = 'var(--viz-1)',
		height = 190,
		empty = 'Not enough data yet.'
	}: Props = $props();

	let width = $state(0);
	let active = $state<number | null>(null);
	let svg = $state<SVGSVGElement>();

	const M = { top: 18, right: 44, bottom: 28, left: 44 };
	const plotW = $derived(Math.max(0, width - M.left - M.right));
	const plotH = $derived(height - M.top - M.bottom);
	const max = $derived(Math.max(0, ...points.map((p) => p.value)));
	const ticks = $derived(niceTicks(max, 3));
	const top = $derived(ticks[ticks.length - 1] || 1);

	const x = (i: number) =>
		M.left + (points.length > 1 ? (i / (points.length - 1)) * plotW : plotW / 2);
	const y = (value: number) => M.top + plotH - (value / top) * plotH;

	const line = $derived(points.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p.value)}`).join(''));
	const area = $derived(
		points.length ? `${line}L${x(points.length - 1)},${y(0)}L${x(0)},${y(0)}Z` : ''
	);
	const last = $derived(points.length - 1);

	function onpointermove(event: PointerEvent) {
		if (!svg || points.length < 2) return;
		const box = svg.getBoundingClientRect();
		const px = event.clientX - box.left - M.left;
		active = Math.max(0, Math.min(last, Math.round((px / plotW) * last)));
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
			event.preventDefault();
			const step = event.key === 'ArrowRight' ? 1 : -1;
			active = Math.max(0, Math.min(last, (active ?? last) + step));
		} else if (event.key === 'Escape') {
			active = null;
		}
	}
</script>

<figure class={chart.figure}>
	{#if points.length > 1}
		<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
		<div
			class={chart.plot}
			bind:clientWidth={width}
			style:height="{height}px"
			tabindex="0"
			role="group"
			aria-label="{label}. Use the arrow keys to read each week."
			{onkeydown}
			onfocus={() => (active ??= last)}
			onblur={() => (active = null)}
			onpointerleave={() => (active = null)}
		>
			{#if width}
				<svg bind:this={svg} class={chart.svg} {width} {height} aria-hidden="true" {onpointermove}>
					{#each ticks as tick (tick)}
						<line
							class={tick === 0 ? chart.axis : chart.grid}
							x1={M.left}
							x2={width - M.right}
							y1={y(tick)}
							y2={y(tick)}
						/>
						<text
							class={[chart.text, 'fill-subtle']}
							x={M.left - 10}
							y={y(tick)}
							dy="0.32em"
							text-anchor="end"
						>
							{format(tick)}
						</text>
					{/each}
					<text
						class={[chart.text, 'fill-muted-foreground']}
						x={x(0)}
						y={height - 8}
						text-anchor="start"
					>
						{points[0].label.replace('w/c ', '')}
					</text>
					<text
						class={[chart.text, 'fill-muted-foreground']}
						x={x(last)}
						y={height - 8}
						text-anchor="end"
					>
						{points[last].label.replace('w/c ', '')}
					</text>

					<path class="opacity-10" d={area} fill={color} />
					<path
						class="fill-none stroke-2 [stroke-linecap:round] [stroke-linejoin:round]"
						d={line}
						stroke={color}
					/>

					{#if active !== null}
						<line class={chart.axis} x1={x(active)} x2={x(active)} y1={M.top} y2={y(0)} />
						<circle
							class="stroke-(--viz-surface) stroke-2"
							cx={x(active)}
							cy={y(points[active].value)}
							r="4"
							fill={color}
						/>
					{:else}
						<circle
							class="stroke-(--viz-surface) stroke-2"
							cx={x(last)}
							cy={y(points[last].value)}
							r="4"
							fill={color}
						/>
						<text
							class={[chart.text, 'fill-muted-foreground font-medium']}
							x={x(last) + 9}
							y={y(points[last].value)}
							dy="0.32em"
						>
							{format(points[last].value)}
						</text>
					{/if}
				</svg>

				{#if active !== null}
					{@const point = points[active]}
					<div
						class={chart.tip}
						style:left="{clampTip(x(active), width, 90)}px"
						style:top="{Math.max(0, y(point.value) - 14)}px"
						role="status"
					>
						<p class={chart.tipTitle}>{point.label}</p>
						<p class={chart.tipRow}>
							<span class={chart.lineKey} style:background={color}></span>
							<strong>{format(point.value)}</strong>
							<span>{unit}</span>
						</p>
						{#if point.note}<p class={chart.tipTotal}>{point.note}</p>{/if}
					</div>
				{/if}
			{/if}
		</div>
	{:else}
		<p class={chart.empty}>{empty}</p>
	{/if}

	{#if points.length}
		<details class={chart.tableView}>
			<summary class={chart.tableSummary}>Show as table</summary>
			<Table.Root>
				<Table.Caption class="visually-hidden">{label}</Table.Caption>
				<Table.Header>
					<Table.Row>
						<Table.Head scope="col">Week</Table.Head><Table.Head
							scope="col"
							class="text-right whitespace-nowrap tabular-nums"
						>
							{unit}
						</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each points as point (point.key)}
						<Table.Row>
							<Table.Head scope="row" class={chart.rowHead}>
								{point.label}{#if point.note}<span class={chart.note}>{point.note}</span>{/if}
							</Table.Head>
							<Table.Cell class="text-right whitespace-nowrap tabular-nums">
								{format(point.value)}
							</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		</details>
	{/if}
</figure>
