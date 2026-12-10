/** Tailwind classes shared by the charts, which all sit in a `viz` figure (see app.css). */
export const chart = {
	figure: 'viz m-0 min-w-0',
	legend:
		'mb-[0.9rem] flex flex-wrap gap-x-[1.1rem] gap-y-[0.4rem] text-[0.78rem] text-muted-foreground',
	key: 'inline-flex items-center gap-[0.45rem]',
	swatch: 'size-2.5 rounded-[2px]',
	plot: 'relative w-full outline-offset-4',
	svg: 'block overflow-visible',
	grid: 'stroke-(--viz-grid) stroke-1 [shape-rendering:crispEdges]',
	axis: 'stroke-(--viz-axis) stroke-1 [shape-rendering:crispEdges]',
	/** Axis labels; add a fill. */
	text: 'font-sans text-[11px] tabular-nums',
	tip: 'pointer-events-none absolute z-5 min-w-[150px] -translate-x-1/2 -translate-y-full border bg-card px-[0.8rem] py-[0.65rem] text-[0.8rem] whitespace-nowrap shadow-[0_14px_40px_rgba(0,0,0,0.18)]',
	tipTitle: 'mb-[0.4rem] text-[0.6875rem] font-medium tracking-[0.14em] text-subtle uppercase',
	tipRow:
		'flex items-center gap-2 leading-[1.7] text-muted-foreground [&_strong]:font-semibold [&_strong]:text-foreground [&_strong]:tabular-nums',
	tipTotal:
		'mt-[0.35rem] border-t pt-[0.35rem] text-muted-foreground [&_strong]:font-semibold [&_strong]:text-foreground [&_strong]:tabular-nums',
	lineKey: 'h-0.5 w-3 rounded-[1px]',
	empty: 'py-10 text-center text-[0.88rem] text-subtle',
	tableView: 'group mt-3',
	tableSummary:
		'inline-block cursor-pointer text-[0.6875rem] font-medium tracking-[0.14em] text-subtle uppercase group-open:mb-2 hover:text-foreground',
	rowHead: 'text-[0.86rem] font-normal tracking-normal text-foreground normal-case',
	note: 'block text-[0.78rem] leading-normal text-subtle'
};
