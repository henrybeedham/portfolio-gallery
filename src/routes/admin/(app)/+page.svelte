<script lang="ts">
	import { statClass } from '#lib/components/admin/stat-class.js';
	import Plus from '@lucide/svelte/icons/plus';
	import FilePlus from '@lucide/svelte/icons/file-plus';
	import ImagePlus from '@lucide/svelte/icons/image-plus';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import CircleCheckBig from '@lucide/svelte/icons/circle-check-big';
	import ImageIcon from '@lucide/svelte/icons/image';
	import StageIcon from '#lib/components/admin/StageIcon.svelte';
	import StateBadge from '#lib/components/admin/StateBadge.svelte';
	import type { Stage } from '#lib/job-stage.js';
	import { formatMoney } from '#lib/money.js';
	import {
		addDays,
		formatBytes,
		formatJobDate,
		formatShortDay,
		invoiceLabel,
		mediaUrl,
		plural,
		todayIso
	} from '#lib/utils.js';
	import type { PageProps } from './$types';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Button } from '#lib/components/ui/button/index.js';

	let { data }: PageProps = $props();
	const features = $derived(data.settings.features);
	/** Where “Not opened yet” leads: the gallery chart, or the albums when Analytics is off. */
	const unopenedHref = $derived(
		features.analytics ? '/admin/analytics?tab=galleries' : '/admin/albums'
	);
	const caughtUp = $derived(
		features.jobs && features.invoices
			? 'Nothing to deliver, invoice, chase or check on.'
			: features.jobs
				? 'Nothing to deliver or check on.'
				: features.invoices
					? 'Nothing to chase or check on.'
					: 'No galleries waiting to be opened.'
	);

	/** How many of each “needs attention” group to list before linking to the rest. */
	const LIMIT = 5;
	const today = todayIso();
	const monthName = new Date().toLocaleDateString('en-GB', { month: 'long' });

	const attentionCount = $derived(
		data.attention.overdue.length +
			data.attention.deliver.length +
			data.attention.invoice.length +
			data.attention.unopened.length +
			data.attention.followUps.length
	);

	/** “Today”, “Tomorrow”, “In 3 days”. */
	function relativeDay(startsAt: string) {
		const day = startsAt.slice(0, 10);
		if (day === today) return 'Today';
		if (day === addDays(today, 1)) return 'Tomorrow';
		const [y, m, d] = day.split('-').map(Number);
		const [ty, tm, td] = today.split('-').map(Number);
		const days = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(ty, tm - 1, td)) / 86_400_000);
		return `In ${days} days`;
	}

	/** Parts of a date for the little calendar tile in “Coming up”. */
	function tile(startsAt: string) {
		const [y, m, d] = startsAt.slice(0, 10).split('-').map(Number);
		const date = new Date(Date.UTC(y, m - 1, d));
		const part = (options: Intl.DateTimeFormatOptions) =>
			date.toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });
		return { weekday: part({ weekday: 'short' }), day: d, month: part({ month: 'short' }) };
	}

	/** “+12%” against last week, or nothing worth saying. */
	function change(now: number, before: number) {
		if (!before) return now ? 'New this week' : '';
		const percent = Math.round(((now - before) / before) * 100);
		if (!percent) return 'Same as last week';
		return `${percent > 0 ? '+' : '−'}${Math.abs(percent)}% on last week`;
	}

	const money = $derived([
		{
			label: 'Outstanding',
			value: formatMoney(data.money.outstanding),
			note: plural(data.money.unpaidCount, 'invoice'),
			href: '/admin/invoices?show=unpaid'
		},
		{
			label: 'Overdue',
			value: formatMoney(data.money.overdue),
			note: plural(data.money.overdueCount, 'invoice'),
			href: '/admin/invoices?show=overdue',
			danger: data.money.overdueCount > 0
		},
		{
			label: `Paid in ${monthName}`,
			value: formatMoney(data.money.paidThisMonth),
			note: plural(data.money.paidThisMonthCount, 'invoice'),
			href: '/admin/invoices?show=paid'
		},
		{
			label: `Paid in ${data.money.taxYear}`,
			value: formatMoney(data.money.paidThisTaxYear),
			note: 'This tax year',
			href: '/admin/invoices/tax-year'
		}
	]);

	const activity = $derived([
		{
			label: 'Views',
			now: data.activity.week.views,
			before: data.activity.previousWeek.views
		},
		{
			label: 'Photo downloads',
			now: data.activity.week.photoDownloads,
			before: data.activity.previousWeek.photoDownloads
		},
		{
			label: 'Album downloads',
			now: data.activity.week.albumDownloads,
			before: data.activity.previousWeek.albumDownloads
		}
	]);

	// One row of a “needs attention” list, ruled down the left in the stage's colour.
	const row =
		'ml-6 flex items-center gap-4 border-l-3 border-l-(--stage) py-[0.55rem] pr-6 pl-[calc(1.5rem-3px)] not-first:mt-[0.15rem] max-[520px]:ml-4 max-[520px]:flex-wrap max-[520px]:gap-x-4 max-[520px]:gap-y-[0.35rem] max-[520px]:pr-4';
	const heading = 'font-sans label-caps text-muted-foreground';
	const action =
		'flex-none border-b border-border-strong text-[0.6875rem] font-medium tracking-[0.14em] whitespace-nowrap text-muted-foreground uppercase no-underline hover:border-foreground hover:text-foreground';
</script>

<svelte:head>
	<title>Dashboard — {data.settings.siteTitle}</title>
</svelte:head>

<header class="mb-9 flex flex-wrap items-end justify-between gap-4">
	<div>
		<p class="eyebrow">Overview</p>
		<h1 class="mt-2 text-page-title">Dashboard</h1>
	</div>
	<div class="flex flex-wrap gap-2">
		<Button href="/admin/albums/new" variant={features.jobs ? 'secondary' : 'default'}>
			<ImagePlus size={14} /> New Album
		</Button>
		{#if features.invoices}
			<Button href="/admin/invoices/new" variant="secondary">
				<FilePlus size={14} /> New Invoice
			</Button>
		{/if}
		{#if features.jobs}
			<Button href="/admin/jobs/new" variant="default"><Plus size={14} /> New Job</Button>
		{/if}
	</div>
</header>

{#if features.invoices}
	<section class="{statClass.strip} mb-8" aria-label="Money">
		{#each money as stat (stat.label)}
			<a class={statClass.link} href={stat.href}>
				<span class="eyebrow">{stat.label}</span>
				<strong class={[statClass.value, stat.danger && 'text-destructive']}>{stat.value}</strong>
				<span class={statClass.note}>{stat.note}</span>
			</a>
		{/each}
	</section>
{/if}

{#snippet group(stage: Stage, title: string, count: number, href: string)}
	<div class="stage-{stage} flex items-center gap-[0.6rem] px-6 pt-4 pb-[0.4rem] max-[520px]:px-4">
		<span class="inline-flex flex-none text-(--stage)" aria-hidden="true">
			<StageIcon {stage} />
		</span>
		<h3 class={heading}>{title}</h3>
		<span class="text-[0.72rem] text-subtle tabular-nums">{count}</span>
		<a
			class="ml-auto inline-flex items-center gap-[0.3rem] text-[0.6875rem] font-medium tracking-[0.14em] text-muted-foreground uppercase no-underline hover:text-foreground"
			{href}
		>
			View all <ArrowRight size={12} />
		</a>
	</div>
{/snippet}

{#snippet more(count: number, href: string)}
	{#if count > LIMIT}
		<li class="{row} border-dashed">
			<a class="text-[0.82rem] text-muted-foreground underline-offset-3" {href}>
				and {count - LIMIT} more
			</a>
		</li>
	{/if}
{/snippet}

<div class="grid items-start gap-6 min-[1100px]:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
	<div class="grid min-w-0 gap-6">
		<Card.Root tag="section" variant="panel">
			<Card.Header class="items-baseline">
				<h2>Needs attention</h2>
				{#if attentionCount}<span class="block text-[0.78rem] leading-normal text-subtle">
						{plural(attentionCount, 'thing')}
					</span>{/if}
			</Card.Header>
			{#if attentionCount}
				<div>
					{#if data.attention.overdue.length}
						<div class="not-first:border-t">
							{@render group(
								'overdue',
								'Overdue invoices',
								data.attention.overdue.length,
								'/admin/invoices?show=overdue'
							)}
							<ul class="m-0 list-none p-0 pb-3 stage-overdue">
								{#each data.attention.overdue.slice(0, LIMIT) as invoice (invoice.id)}
									<li class={row}>
										<a
											class="group min-w-0 flex-1 no-underline"
											href="/admin/invoices/{invoice.id}"
										>
											<span
												class="block font-serif text-[1.02rem] leading-[1.3] group-hover:underline group-hover:underline-offset-3"
											>
												{invoice.billToName || invoice.jobs[0]?.title || 'No client'}
											</span>
											<span class="block text-[0.78rem] leading-normal text-subtle">
												{invoiceLabel(invoice.number)} · due {formatShortDay(invoice.dueDate)}
											</span>
										</a>
										<span class="whitespace-nowrap lining-nums tabular-nums">
											{formatMoney(invoice.total)}
										</span>
									</li>
								{/each}
								{@render more(data.attention.overdue.length, '/admin/invoices?show=overdue')}
							</ul>
						</div>
					{/if}

					{#if data.attention.deliver.length}
						<div class="not-first:border-t">
							{@render group(
								'deliver',
								'To deliver',
								data.attention.deliver.length,
								'/admin/jobs?show=deliver'
							)}
							<ul class="m-0 list-none p-0 pb-3 stage-deliver">
								{#each data.attention.deliver.slice(0, LIMIT) as job (job.id)}
									<li class={row}>
										<a class="group min-w-0 flex-1 no-underline" href="/admin/jobs/{job.id}">
											<span
												class="block font-serif text-[1.02rem] leading-[1.3] group-hover:underline group-hover:underline-offset-3"
											>
												{job.title}
											</span>
											<span class="block text-[0.78rem] leading-normal text-subtle">
												{[formatJobDate(job.startsAt).day, job.client].filter(Boolean).join(' · ')}
											</span>
										</a>
										<span class="block text-[0.78rem] leading-normal text-subtle">
											{job.albums.length ? 'Gallery linked' : 'No gallery yet'}
										</span>
									</li>
								{/each}
								{@render more(data.attention.deliver.length, '/admin/jobs?show=deliver')}
							</ul>
						</div>
					{/if}

					{#if data.attention.invoice.length}
						<div class="not-first:border-t">
							{@render group(
								'invoice',
								'To invoice',
								data.attention.invoice.length,
								'/admin/jobs?show=invoice'
							)}
							<ul class="m-0 list-none p-0 pb-3 stage-invoice">
								{#each data.attention.invoice.slice(0, LIMIT) as job (job.id)}
									{@const draft = job.invoices.find((invoice) => invoice.state === 'draft')}
									<li class={row}>
										<a class="group min-w-0 flex-1 no-underline" href="/admin/jobs/{job.id}">
											<span
												class="block font-serif text-[1.02rem] leading-[1.3] group-hover:underline group-hover:underline-offset-3"
											>
												{job.title}
											</span>
											<span class="block text-[0.78rem] leading-normal text-subtle">
												{[formatJobDate(job.startsAt).day, job.client].filter(Boolean).join(' · ')}
											</span>
										</a>
										{#if draft}
											<a class={action} href="/admin/invoices/{draft.id}">
												Send draft {formatMoney(job.total)}
											</a>
										{:else}
											<a class={action} href="/admin/invoices/new?job={job.id}">Create invoice</a>
										{/if}
									</li>
								{/each}
								{@render more(data.attention.invoice.length, '/admin/jobs?show=invoice')}
							</ul>
						</div>
					{/if}

					{#if data.attention.followUps.length}
						<div class="not-first:border-t">
							{@render group(
								'awaiting',
								'To follow up',
								data.attention.followUps.length,
								'/admin/leads?show=follow-up'
							)}
							<ul class="m-0 list-none p-0 pb-3 stage-awaiting">
								{#each data.attention.followUps.slice(0, LIMIT) as lead (lead.id)}
									<li class={row}>
										<a class="group min-w-0 flex-1 no-underline" href="/admin/leads/{lead.id}">
											<span
												class="block font-serif text-[1.02rem] leading-[1.3] group-hover:underline group-hover:underline-offset-3"
											>
												{lead.name}
											</span>
											<span class="block text-[0.78rem] leading-normal text-subtle">
												Contacted {formatShortDay(lead.contactedOn)}, no reply yet
											</span>
										</a>
									</li>
								{/each}
								{@render more(data.attention.followUps.length, '/admin/leads?show=follow-up')}
							</ul>
						</div>
					{/if}

					{#if data.attention.unopened.length}
						<div class="not-first:border-t">
							{@render group(
								'deliver',
								'Not opened yet',
								data.attention.unopened.length,
								unopenedHref
							)}
							<ul class="m-0 list-none p-0 pb-3 stage-deliver">
								{#each data.attention.unopened.slice(0, LIMIT) as album (album.id)}
									<li class={row}>
										<a class="group min-w-0 flex-1 no-underline" href="/admin/albums/{album.id}">
											<span
												class="block font-serif text-[1.02rem] leading-[1.3] group-hover:underline group-hover:underline-offset-3"
											>
												{album.title}
											</span>
											<span class="block text-[0.78rem] leading-normal text-subtle">
												Published {formatShortDay(album.publishedAt.slice(0, 10))}, no visits yet
											</span>
										</a>
										<a class={action} href="/{album.slug}" target="_blank" rel="noopener">
											Check Link
										</a>
									</li>
								{/each}
								{@render more(data.attention.unopened.length, unopenedHref)}
							</ul>
						</div>
					{/if}
				</div>
			{:else}
				<div
					class="grid justify-items-center gap-[0.85rem] px-6 py-10 text-center text-muted-foreground [&_a]:text-foreground [&_a]:underline-offset-3"
				>
					<CircleCheckBig size={26} strokeWidth={1} />
					<h3 class={heading}>All caught up</h3>
					<p>{caughtUp}</p>
				</div>
			{/if}
		</Card.Root>

		{#if features.jobs}
			<Card.Root tag="section" variant="panel">
				<Card.Header class="items-baseline">
					<h2>Coming up</h2>
					<span class="block text-[0.78rem] leading-normal text-subtle">
						Next {data.aheadDays} days
					</span>
				</Card.Header>
				{#if data.comingUp.length}
					<ul class="m-0 list-none p-0">
						{#each data.comingUp as job (job.id)}
							{@const when = tile(job.startsAt!)}
							{@const time = formatJobDate(job.startsAt, job.endsAt).time}
							<li class="flex items-center gap-4 border-b px-6 py-[0.85rem] last:border-b-0">
								<div
									class={[
										'grid w-[52px] flex-none justify-items-center border border-border-strong py-[0.35rem] text-[0.6rem] tracking-[0.14em] text-muted-foreground uppercase',
										job.status === 'tentative' && 'border-dashed'
									]}
									aria-hidden="true"
								>
									<span>{when.weekday}</span>
									<strong
										class="font-serif text-[1.35rem] leading-[1.1] font-normal tracking-normal text-foreground lining-nums"
									>
										{when.day}
									</strong>
									<span>{when.month}</span>
								</div>
								<div class="min-w-0 flex-1">
									<a
										class="block font-serif text-[1.08rem] leading-[1.3] no-underline hover:underline hover:underline-offset-3"
										href="/admin/jobs/{job.id}"
									>
										{job.title}
									</a>
									<span class="block text-[0.78rem] leading-normal text-subtle">
										{[relativeDay(job.startsAt!), time, job.client, job.location]
											.filter(Boolean)
											.join(' · ')}
									</span>
								</div>
								{#if job.status === 'tentative'}<StateBadge state="tentative" />{/if}
							</li>
						{/each}
					</ul>
				{:else}
					<div
						class="grid justify-items-center gap-[0.85rem] px-6 py-10 text-center text-muted-foreground [&_a]:text-foreground [&_a]:underline-offset-3"
					>
						<h3 class={heading}>A quiet fortnight</h3>
						{#if data.nextAfter}
							<p>
								Nothing booked in the next {data.aheadDays} days. Next up:
								<a href="/admin/jobs/{data.nextAfter.id}">{data.nextAfter.title}</a>,
								{formatJobDate(data.nextAfter.startsAt).day}.
							</p>
						{:else}
							<p>No upcoming jobs.</p>
						{/if}
					</div>
				{/if}
			</Card.Root>
		{/if}
	</div>

	<div class="grid min-w-0 gap-6">
		<Card.Root tag="section" variant="panel">
			<Card.Header class="items-baseline">
				<h2>Gallery activity</h2>
				<span class="block text-[0.78rem] leading-normal text-subtle">Last 7 days</span>
			</Card.Header>
			<div class="grid grid-cols-3 gap-px border-b bg-border max-[520px]:grid-cols-1">
				{#each activity as stat (stat.label)}
					<div class="grid content-start gap-[0.45rem] bg-card px-5 py-[1.1rem]">
						<span class="eyebrow">{stat.label}</span>
						<strong class="font-serif text-[1.7rem] leading-none font-normal lining-nums">
							{stat.now.toLocaleString('en-GB')}
						</strong>
						<span class="block text-[0.78rem] leading-normal text-subtle">
							{change(stat.now, stat.before)}
						</span>
					</div>
				{/each}
			</div>

			<div class="grid gap-3 border-b px-6 py-5">
				<h3 class={heading}>Most visited</h3>
				{#if data.activity.top.length}
					<ol class="m-0 grid list-none gap-[0.6rem] p-0 [counter-reset:top]">
						{#each data.activity.top as album (album.id)}
							<li
								class="grid grid-cols-[1.4rem_minmax(0,1fr)] [counter-increment:top] before:row-span-2 before:font-serif before:text-subtle before:content-[counter(top)]"
							>
								<a
									class="font-serif no-underline hover:underline hover:underline-offset-3"
									href="/admin/albums/{album.id}"
								>
									{album.title}
								</a>
								<span class="block text-[0.78rem] leading-normal text-subtle">
									{plural(album.views, 'view')} · {plural(
										album.photoDownloads + album.albumDownloads,
										'download'
									)}
								</span>
							</li>
						{/each}
					</ol>
				{:else}
					<p class="block text-[0.78rem] leading-normal text-subtle">No visits this week.</p>
				{/if}
			</div>

			{#if data.activity.recent.length}
				<div class="grid gap-3 border-b px-6 py-5">
					<div class="flex items-center">
						<h3 class={heading}>Recently added</h3>
						<a
							class="ml-auto inline-flex items-center gap-[0.3rem] text-[0.6875rem] font-medium tracking-[0.14em] text-muted-foreground uppercase no-underline hover:text-foreground"
							href="/admin/albums"
						>
							All galleries <ArrowRight size={12} />
						</a>
					</div>
					<ul class="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(110px,1fr))] gap-3 p-0">
						{#each data.activity.recent as album (album.id)}
							<li>
								<a class="group grid gap-[0.2rem] no-underline" href="/admin/albums/{album.id}">
									<span
										class="photo-edge relative mb-[0.3rem] grid aspect-[4/3] place-items-center overflow-hidden rounded-(--photo-radius) bg-placeholder text-subtle"
									>
										{#if album.cover}
											<img
												class="size-full object-cover transition-transform duration-600 ease-editorial group-hover:scale-[1.04]"
												src={mediaUrl(album.cover, 'thumb')}
												alt=""
												loading="lazy"
											/>
										{:else}
											<ImageIcon size={18} strokeWidth={1.25} />
										{/if}
									</span>
									<span class="truncate font-serif text-[0.95rem]">{album.title}</span>
									<span class="block text-[0.78rem] leading-normal text-subtle">
										{plural(album.count, 'photo')}
									</span>
								</a>
							</li>
						{/each}
					</ul>
				</div>
			{/if}

			<p
				class="m-0 px-6 py-4 text-[0.8rem] leading-[1.6] text-subtle [&_a]:text-muted-foreground [&_a]:underline-offset-3"
			>
				All time: {plural(data.activity.totals.albums, 'album')} ·
				{plural(data.activity.totals.photos, 'photo')} ({formatBytes(data.activity.totals.bytes)}) ·
				{plural(data.activity.totals.views, 'view')} ·
				{plural(
					data.activity.totals.photoDownloads + data.activity.totals.albumDownloads,
					'download'
				)}.
				{#if features.analytics}<a href="/admin/analytics">Analytics</a>{/if}
			</p>
		</Card.Root>
	</div>
</div>
