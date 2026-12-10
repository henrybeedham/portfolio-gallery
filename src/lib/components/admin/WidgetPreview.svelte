<!--
	An approximate preview of one Scriptable widget (scriptable/Gallery.js), drawn from the same data.
	It mirrors the script's layouts; keep the two in step when either changes.
-->
<script lang="ts">
	import type {
		WidgetColor,
		WidgetData,
		WidgetFamily,
		WidgetJob,
		WidgetKind,
		WidgetTask
	} from '#lib/types.js';

	let {
		data,
		kind,
		family,
		theme
	}: { data: WidgetData; kind: WidgetKind; family: WidgetFamily; theme: string } = $props();

	const lock = $derived(family === 'rectangular' || family === 'circular' || family === 'inline');

	const css = ([hex, alpha]: WidgetColor) => {
		const n = parseInt(hex.slice(1), 16);
		return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
	};

	// “auto” previews as the site theme; on the phone it follows light and dark appearance.
	const palette = $derived(
		(data.themes[theme] ?? data.themes[data.theme] ?? Object.values(data.themes)[0]).colors
	);
	const style = $derived(
		Object.entries(palette)
			.map(([key, value]) => `--w-${key}: ${css(value)}`)
			.join('; ')
	);

	const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
	const jobWhen = (job: WidgetJob) => [job.day, job.time].filter(Boolean).join(' · ');
	function change(now: number, before: number) {
		if (!before) return now ? 'New this week' : 'Quiet so far';
		const pct = Math.round(((now - before) / before) * 100);
		if (pct === 0) return 'Same as last week';
		return `${pct > 0 ? '↑' : '↓'} ${Math.abs(pct)}% on last week`;
	}

	const job = $derived(data.jobs[0]);
	const m = $derived(data.money);
	const a = $derived(data.activity);
	const t = $derived(data.todo);
	const overdueTasks = $derived(t.tasks.filter((task) => task.kind === 'overdue'));
	const chartMax = $derived(Math.max(1, ...a.daily.map((d) => d.views + d.downloads)));

	/** The Lock Screen versions, as [big, small] or lines of text. */
	const circular = $derived.by((): [string, string] => {
		if (kind === 'jobs') {
			if (!job) return ['–', 'jobs'];
			return job.daysUntil === 0
				? ['Today', '']
				: [String(job.daysUntil), job.daysUntil === 1 ? 'day' : 'days'];
		}
		if (kind === 'money') return [String(m.unpaidCount), 'unpaid'];
		if (kind === 'activity') return [String(a.views), 'views'];
		return [String(t.count), 'to do'];
	});

	const inline = $derived.by(() => {
		if (kind === 'overview' || kind === 'jobs') {
			if (job) return `${job.when}: ${job.title}`;
			return kind === 'jobs' ? 'Nothing booked' : `${m.outstanding} outstanding`;
		}
		if (kind === 'money') return `${m.outstanding} outstanding`;
		if (kind === 'activity') return `${a.views} views · ${a.downloads} downloads`;
		return t.count ? `${t.count} to do` : 'All caught up';
	});

	const rectangular = $derived.by((): string[] => {
		if (kind === 'overview') {
			return job
				? [`${job.when} · ${job.time || job.day}`, job.title, `${m.outstanding} outstanding`]
				: ['Nothing booked', `${m.outstanding} outstanding`];
		}
		if (kind === 'jobs') {
			return job
				? [
						`${job.when}${job.time ? ` · ${job.time}` : ''}`,
						job.title,
						...(job.location ? [job.location] : [])
					]
				: ['Nothing booked'];
		}
		if (kind === 'money') {
			return [
				'Outstanding',
				m.outstanding,
				m.overdueCount ? `${m.overdue} overdue` : plural(m.unpaidCount, 'unpaid invoice')
			];
		}
		if (kind === 'activity') {
			return ['This week', `${a.views} views`, plural(a.downloads, 'download')];
		}
		return [
			t.count ? `${t.count} to do` : 'All caught up',
			...t.tasks.slice(0, 2).map((task) => `${task.label} — ${task.detail}`)
		];
	});

	// Sizes are iPhone points times --u, which shrinks on narrow screens so a large widget fits.
	const base =
		'flex-none overflow-hidden font-[family-name:-apple-system,system-ui,sans-serif] [--u:1px] max-[420px]:[--u:0.84px]';
	const serif = "font-[family-name:Georgia,'Times_New_Roman',serif] leading-[1.1] font-normal";
	const small = 'truncate text-[calc(11*var(--u))] leading-[1.3]';
	const strong = 'truncate leading-[1.3] font-medium text-(--w-text)';
	const w = {
		/* The system rounds widgets; a hairline marks a background that matches the page. */
		widget: `${base} flex flex-col gap-[calc(3*var(--u))] rounded-[calc(22*var(--u))] bg-(--w-bg) px-[calc(15*var(--u))] pt-[calc(14*var(--u))] pb-[calc(12*var(--u))] text-(--w-text) shadow-[inset_0_0_0_1px_var(--w-border)]`,
		size: {
			small: 'size-[calc(158*var(--u))]',
			medium: 'h-[calc(158*var(--u))] w-[calc(338*var(--u))]',
			large: 'h-[calc(354*var(--u))] w-[calc(338*var(--u))]'
		} as Record<string, string>,
		label: 'truncate text-[calc(9*var(--u))] font-medium tracking-[0.06em] uppercase',
		serif: `truncate ${serif}`,
		title: `overflow-hidden text-ellipsis ${serif} text-[calc(16*var(--u))]`,
		small: `${small} text-(--w-muted)`,
		smallSubtle: `${small} text-(--w-subtle)`,
		strong: `${strong} text-[calc(12*var(--u))]`,
		note: 'truncate text-[calc(10*var(--u))] leading-[1.3] text-(--w-subtle)',
		row: 'flex min-w-0 gap-[calc(14*var(--u))]',
		spread:
			'my-[calc(4*var(--u))] flex min-w-0 items-start justify-between gap-[calc(14*var(--u))]',
		col: 'flex min-w-0 flex-1 flex-col gap-[calc(3*var(--u))]',
		side: 'flex max-w-[45%] min-w-0 flex-none flex-col gap-[calc(8*var(--u))]',
		stat: 'flex min-w-0 flex-col gap-[calc(2*var(--u))]',
		list: 'mt-[calc(5*var(--u))] flex min-w-0 flex-col gap-[calc(8*var(--u))]',
		listTight: 'mt-[calc(5*var(--u))] flex min-w-0 flex-col gap-[calc(6*var(--u))]',
		task: 'flex min-w-0 items-center gap-[calc(8*var(--u))]',
		/* Lock Screen widgets: the system tints them, here white on a photo-dark background. */
		lock: `${base} flex flex-col justify-center bg-[linear-gradient(135deg,#3a4a5c,#1f2a36)] text-[calc(12*var(--u))] leading-[1.25] text-white [&_span]:truncate`,
		lockSize: {
			rectangular:
				'h-[calc(76*var(--u))] w-[calc(172*var(--u))] rounded-[calc(14*var(--u))] px-[calc(12*var(--u))] py-[calc(8*var(--u))]',
			circular: 'size-[calc(76*var(--u))] items-center rounded-full p-0',
			inline:
				'h-auto w-[calc(240*var(--u))] rounded-[calc(8*var(--u))] px-[calc(12*var(--u))] py-[calc(6*var(--u))]'
		} as Record<string, string>
	};
</script>

{#snippet label(text: string, tone = 'muted')}
	<span class={w.label} style="color: var(--w-{tone})">{text}</span>
{/snippet}

{#snippet stat(name: string, value: string, size = 20, note = '', tone = 'text')}
	<div class={w.stat}>
		{@render label(name)}
		<span class={w.serif} style="font-size: calc({size} * var(--u)); color: var(--w-{tone})">
			{value}
		</span>
		{#if note}<span class={w.note}>{note}</span>{/if}
	</div>
{/snippet}

{#snippet jobRow(j: WidgetJob)}
	{@const detail = [j.time || j.when, j.location || j.client].filter(Boolean).join(' · ')}
	<div class="flex min-w-0 items-center gap-[calc(10*var(--u))]">
		<div class="flex w-[calc(34*var(--u))] flex-none flex-col items-center">
			<span
				class="{w.serif} text-[calc(18*var(--u))]"
				style:color={j.daysUntil === 0 ? 'var(--w-highlight)' : undefined}
			>
				{j.date}
			</span>
			<span class="text-[calc(8*var(--u))] font-medium text-(--w-muted) uppercase">
				{j.weekday}
			</span>
		</div>
		<div class="flex min-w-0 flex-col">
			<span class="{strong} text-[calc(13*var(--u))]">{j.title}</span>
			<span class={w.small}>{j.tentative ? `Tentative · ${detail}` : detail}</span>
		</div>
	</div>
{/snippet}

{#snippet taskRow(task: WidgetTask)}
	<div class={w.task}>
		<span
			class="size-[calc(6*var(--u))] flex-none rounded-full"
			style="background: var(--w-{task.kind === 'overdue'
				? 'danger'
				: task.kind === 'deliver'
					? 'warning'
					: 'highlight'})"
		></span>
		<span class={w.strong}>{task.label}</span>
		<span class="{w.small} ml-auto flex-none">{task.detail}</span>
	</div>
{/snippet}

{#snippet hairline()}
	<div class="my-[calc(8*var(--u))] h-px flex-none bg-(--w-border)"></div>
{/snippet}

{#snippet chart(height: number)}
	<div
		class="mt-[calc(8*var(--u))] mb-[calc(4*var(--u))] flex flex-none items-stretch gap-[calc(3*var(--u))]"
		style="height: calc({height} * var(--u))"
		aria-hidden="true"
	>
		{#each a.daily as d, i (d.day)}
			{@const recent = i >= a.daily.length - 7}
			<div class="flex flex-1 flex-col justify-end">
				<span
					style="height: {Math.max(1, (d.views / chartMax) * 100)}%; background: var(--w-{recent
						? 'text'
						: 'border'})"
				></span>
				{#if d.downloads}
					<span
						style="height: {(d.downloads / chartMax) * 100}%; background: var(--w-{recent
							? 'highlight'
							: 'subtle'})"
					></span>
				{/if}
			</div>
		{/each}
	</div>
{/snippet}

{#if lock}
	<div class={[w.lock, w.lockSize[family]]} aria-label="Lock Screen preview">
		{#if family === 'circular'}
			<span
				class={[
					w.serif,
					circular[0].length > 3 ? 'text-[calc(13*var(--u))]' : 'text-[calc(20*var(--u))]'
				]}
			>
				{circular[0]}
			</span>
			{#if circular[1]}<span
					class="text-[calc(7*var(--u))] font-medium tracking-[0.06em] uppercase"
				>
					{circular[1]}
				</span>{/if}
		{:else if family === 'inline'}
			<span>{inline}</span>
		{:else}
			{#each rectangular as line, i (i)}
				<span
					class={[
						i === 0 && 'font-bold',
						kind === 'money' &&
							i === 1 &&
							'font-[family-name:Georgia,serif] text-[calc(18*var(--u))]'
					]}
				>
					{line}
				</span>
			{/each}
		{/if}
	</div>
{:else}
	<div class={[w.widget, w.size[family]]} {style} aria-label="Widget preview">
		{#if kind === 'overview'}
			{#if family === 'small'}
				{@render label(job ? job.when : 'Next job', 'highlight')}
				{#if job}
					<span class="{w.title} line-clamp-2">{job.title}</span>
					<span class={w.small}>{job.time || job.day}</span>
				{:else}
					<span class="{w.title} text-(--w-muted)">Nothing booked</span>
				{/if}
				<div class="flex-1"></div>
				{@render stat('Outstanding', m.outstanding, 18)}
			{:else if family === 'medium'}
				<div class={w.row}>
					<div class={w.col}>
						{@render label(job ? job.when : 'Next job', 'highlight')}
						{#if job}
							<span class="{w.title} line-clamp-2">{job.title}</span>
							<span class={w.small}>{jobWhen(job)}</span>
							{#if job.location}<span class={w.smallSubtle}>{job.location}</span>{/if}
						{:else}
							<span class="{w.title} text-(--w-muted)">Nothing booked</span>
						{/if}
					</div>
					<div class={w.side}>
						{@render stat(
							'Outstanding',
							m.outstanding,
							18,
							m.overdueCount ? `${m.overdue} overdue` : plural(m.unpaidCount, 'unpaid invoice')
						)}
						{@render stat('This week', `${a.views} views`, 14, plural(a.downloads, 'download'))}
					</div>
				</div>
			{:else}
				{@render label(data.site.title)}
				<div class="h-[calc(6*var(--u))]"></div>
				{@render label('Coming up', 'highlight')}
				<div class={w.list}>
					{#each data.jobs.slice(0, 3) as j (j.url)}{@render jobRow(j)}{:else}
						<span class="{w.title} text-(--w-muted)">Nothing booked</span>
					{/each}
				</div>
				{@render hairline()}
				<div class={w.spread}>
					{@render stat('Outstanding', m.outstanding, 18)}
					{@render stat('Overdue', m.overdue, 18, '', m.overdueCount ? 'danger' : 'text')}
					{@render stat('This month', m.paidThisMonth, 18)}
				</div>
				{@render hairline()}
				<div class={w.spread}>
					{@render stat('Views this week', String(a.views), 18, change(a.views, a.previousViews))}
					{@render stat('Downloads', String(a.downloads), 18)}
					{@render stat('To do', String(t.count), 18, '', t.count ? 'highlight' : 'text')}
				</div>
			{/if}
		{:else if kind === 'jobs'}
			{#if family === 'small'}
				{@render label(job ? job.when : 'Coming up', 'highlight')}
				{#if job}
					<span class="{w.title} line-clamp-3">{job.title}</span>
					<span class={w.small}>{jobWhen(job)}</span>
					{#if job.location}<span class={w.smallSubtle}>{job.location}</span>{/if}
					<div class="flex-1"></div>
					{#if data.jobs[1]}<span class={w.note}>Then {data.jobs[1].day}</span>{/if}
				{:else}
					<span class="{w.title} text-(--w-muted)">Nothing booked</span>
				{/if}
			{:else}
				{@render label('Coming up', 'highlight')}
				<div class={w.list}>
					{#each data.jobs.slice(0, family === 'medium' ? 3 : 7) as j (j.url)}{@render jobRow(
							j
						)}{:else}
						<span class="{w.title} text-(--w-muted)">Nothing booked</span>
					{/each}
				</div>
			{/if}
		{:else if kind === 'money'}
			{#if family === 'small'}
				{@render label('Outstanding')}
				<span class={w.serif} style="font-size: calc(26 * var(--u))">{m.outstanding}</span>
				<span class={w.small}>{plural(m.unpaidCount, 'unpaid invoice')}</span>
				<div class="flex-1"></div>
				{#if m.overdueCount}
					{@render stat('Overdue', m.overdue, 16, '', 'danger')}
				{:else}
					{@render stat('This month', m.paidThisMonth, 16)}
				{/if}
			{:else}
				<div class={w.spread}>
					{@render stat('Outstanding', m.outstanding, 22, plural(m.unpaidCount, 'invoice'))}
					{@render stat(
						'Overdue',
						m.overdue,
						22,
						plural(m.overdueCount, 'invoice'),
						m.overdueCount ? 'danger' : 'text'
					)}
				</div>
				<div class={w.spread}>
					{@render stat('Paid this month', m.paidThisMonth, 16)}
					{@render stat(`Paid ${m.taxYear}`, m.paidThisTaxYear, 16)}
				</div>
				{#if family === 'large'}
					{@render hairline()}
					{@render label(
						overdueTasks.length ? 'Overdue invoices' : 'Nothing overdue',
						overdueTasks.length ? 'danger' : 'muted'
					)}
					<div class={w.list}>
						{#each overdueTasks.slice(0, 6) as task (task.url)}{@render taskRow(task)}{/each}
					</div>
				{/if}
			{/if}
		{:else if kind === 'activity'}
			{#if family === 'small'}
				{@render label('This week')}
				<span class={w.serif} style="font-size: calc(30 * var(--u))">{a.views}</span>
				<span class={w.small}>{a.views === 1 ? 'view' : 'views'}</span>
				<div class="flex-1"></div>
				<span class={w.strong}>{plural(a.downloads, 'download')}</span>
				<span class={w.note}>{change(a.views, a.previousViews)}</span>
			{:else}
				<div class={w.row}>
					{@render stat('Views this week', String(a.views), 24, change(a.views, a.previousViews))}
					{@render stat(
						'Downloads',
						String(a.downloads),
						24,
						change(a.downloads, a.previousDownloads)
					)}
				</div>
				{@render chart(family === 'medium' ? 34 : 70)}
				{#if family === 'large'}
					{@render label('Last 14 days · downloads highlighted', 'subtle')}
					{@render hairline()}
					{@render label('Most visited this week')}
					<div class={w.listTight}>
						{#each a.top.slice(0, 5) as album (album.title)}
							<div class={w.task}>
								<span class={w.strong}>{album.title}</span>
								<span class="{w.small} ml-auto flex-none">
									{album.views} views · {album.downloads} dl
								</span>
							</div>
						{:else}
							<span class={w.small}>No visits yet</span>
						{/each}
					</div>
				{/if}
			{/if}
		{:else if family === 'small'}
			{@render label('To do', t.count ? 'highlight' : 'muted')}
			<span class={w.serif} style="font-size: calc({t.count ? 30 : 16} * var(--u))">
				{t.count || 'All caught up'}
			</span>
			<div class="flex-1"></div>
			{#each t.tasks.slice(0, 2) as task (task.url)}
				<span class={w.strong}>{task.label}</span>
				<span class={w.note}>{task.detail}</span>
			{/each}
		{:else}
			<div class={w.spread}>
				{@render label('To do', t.count ? 'highlight' : 'muted')}
				{#if t.count}{@render label(plural(t.count, 'thing'))}{/if}
			</div>
			{#if !t.count}<span class="{w.title} text-(--w-muted)">All caught up</span>{/if}
			<div class={w.list}>
				{#each t.tasks.slice(0, family === 'medium' ? 4 : 10) as task (task.url)}{@render taskRow(
						task
					)}{/each}
			</div>
		{/if}
	</div>
{/if}
