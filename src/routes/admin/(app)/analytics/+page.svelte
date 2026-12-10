<script lang="ts">
	import { untrack } from 'svelte';
	import { statClass } from '#lib/components/admin/stat-class.js';
	import { navigating, page } from '$app/state';
	import TrendingUp from '@lucide/svelte/icons/trending-up';
	import TrendingDown from '@lucide/svelte/icons/trending-down';
	import ColumnChart, { type Column } from '#lib/components/charts/ColumnChart.svelte';
	import LineChart from '#lib/components/charts/LineChart.svelte';
	import BarList from '#lib/components/charts/BarList.svelte';
	import { formatMoney } from '#lib/money.js';
	import { formatShortDay, plural } from '#lib/utils.js';
	import type { PageProps } from './$types';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Chip } from '#lib/components/ui/chip/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import { mediaUrl } from '#lib/utils.js';

	let { data }: PageProps = $props();

	const MONTHS = [
		'Jan',
		'Feb',
		'Mar',
		'Apr',
		'May',
		'Jun',
		'Jul',
		'Aug',
		'Sep',
		'Oct',
		'Nov',
		'Dec'
	];

	/** Income needs Invoices, and Jobs & Clients needs Jobs (Settings → Features). */
	const features = $derived(data.settings.features);
	const TABS = $derived(
		[
			{ id: 'income', label: 'Income', on: features.invoices },
			{ id: 'clients', label: features.invoices ? 'Jobs & Clients' : 'Jobs', on: features.jobs },
			{ id: 'galleries', label: 'Galleries', on: true },
			{ id: 'portfolio', label: 'Portfolio', on: true }
		].filter((item) => item.on)
	);
	// ?tab=galleries opens a tab directly, as from the dashboard.
	let tab = $state(
		untrack(() =>
			TABS.some((item) => item.id === page.url.searchParams.get('tab'))
				? page.url.searchParams.get('tab')!
				: TABS[0].id
		)
	);

	const audience = $derived(data.audience);
	const business = $derived(data.business);

	/** “Under an hour”, “5 hours”, “3 days”. */
	function duration(hours: number | null) {
		if (hours === null) return '—';
		if (hours < 1) return 'Under an hour';
		if (hours < 48) return plural(Math.round(hours), 'hour');
		return plural(Math.round(hours / 24), 'day');
	}

	const percent = (value: number | null) => (value === null ? '—' : `${value}%`);
	const count = (n: number) => n.toLocaleString('en-GB');

	/** Each stage against the enquiries received, which is what the share means here. */
	const funnel = $derived.by(() => {
		const e = business.enquiries;
		const of = (n: number) => (e.received ? `${Math.round((n / e.received) * 100)}%` : undefined);
		return [
			{ key: 'received', label: 'Enquiries received', value: e.received },
			{ key: 'read', label: 'Opened', value: e.read, note: of(e.read) },
			{ key: 'jobs', label: 'Made into jobs', value: e.jobs, note: of(e.jobs) },
			{ key: 'confirmed', label: 'Went ahead', value: e.confirmed, note: of(e.confirmed) },
			{ key: 'paid', label: 'Paid', value: e.paid, note: of(e.paid) }
		];
	});
	const conversion = $derived(
		business.enquiries.received
			? Math.round((business.enquiries.confirmed / business.enquiries.received) * 100)
			: null
	);

	const monthColumns: Column[] = $derived(
		business.seasonality.months.map((month) => ({
			key: month.key,
			short: month.label,
			long: month.label,
			values: { jobs: month.jobs },
			note: month.money ? `${pounds(month.money)} booked` : undefined
		}))
	);
	const weekdayColumns: Column[] = $derived(
		business.seasonality.weekdays.map((day) => ({
			key: day.key,
			short: day.label,
			long: day.label,
			values: { jobs: day.jobs }
		}))
	);
	const clientColumns: Column[] = $derived(
		business.clients.byYear.map((year) => ({
			key: year.key,
			short: year.label,
			long: `Academic year ${year.label}`,
			values: { new: year.new, returning: year.returning }
		}))
	);
	const homeColumns: Column[] = $derived(
		audience.portfolio.months.map((month, index) => {
			const [y, m] = month.month.split('-').map(Number);
			const short = MONTHS[m - 1];
			return {
				key: month.month,
				short,
				long: `${short} ${y}`,
				sub: m === 1 || index === 0 ? String(y) : '',
				values: { views: month.views },
				note:
					features.enquiries && month.enquiries
						? plural(month.enquiries, 'enquiry', 'enquiries')
						: undefined
			};
		})
	);

	const info = $derived(data.insights);
	let customOpen = $state(false);
	const stats = $derived(info.stats);

	/** Whole pounds for axes and big figures; pence only matter on invoices. */
	const pounds = (pence: number) =>
		'£' + Math.round(pence / 100).toLocaleString('en-GB', { maximumFractionDigits: 0 });

	const series = [
		{ key: 'paid', label: 'Paid', color: 'var(--viz-1)' },
		{ key: 'invoiced', label: 'Invoiced, awaiting payment', color: 'var(--viz-2)' },
		{ key: 'booked', label: 'Draft invoices, not sent', color: 'var(--viz-3)' },
		{ key: 'tentative', label: 'Tentative', color: 'var(--viz-4)' }
	];

	const columns: Column[] = $derived(
		info.monthly.map((month) => ({
			key: month.key,
			short: month.short,
			long: month.long,
			sub: month.year,
			values: month.values,
			muted: month.future,
			note: features.jobs && month.jobs ? plural(month.jobs, 'job') : undefined
		}))
	);

	const delta = $derived.by(() => {
		if (!info.previous) return null;
		const change = stats.paid - info.previous.paid;
		return { change, label: info.previous.label };
	});

	const weeks = $derived(info.gallery.weeks);
	const views = $derived(
		weeks.map((week) => ({ key: week.key, label: week.label, value: week.views }))
	);
	const downloads = $derived(
		weeks.map((week) => ({
			key: week.key,
			label: week.label,
			value: week.photos,
			note: week.albums ? `${plural(week.albums, 'full album')} downloaded` : undefined
		}))
	);
</script>

<svelte:head>
	<title>Analytics — {data.settings.siteTitle}</title>
</svelte:head>

<header class="mb-9 flex flex-wrap items-end justify-between gap-4">
	<div>
		<p class="eyebrow">Insights</p>
		<h1 class="mt-2 text-page-title">Analytics</h1>
	</div>
</header>

<div class="mb-7 flex flex-wrap items-center gap-x-4 gap-y-3">
	<nav class="flex flex-wrap gap-[0.4rem]" aria-label="Period">
		{#each data.presets as preset (preset.id)}
			<Chip
				href="?period={preset.id}"
				data-sveltekit-noscroll
				data-sveltekit-replacestate
				onclick={() => (customOpen = false)}
				active={info.range.period === preset.id}
			>
				{preset.id.startsWith('academic') ? `Academic year ${preset.label}` : preset.label}
			</Chip>
		{/each}
		<Chip
			type="button"
			aria-expanded={customOpen}
			onclick={() => (customOpen = !customOpen)}
			active={info.range.period === 'custom' || customOpen}
		>
			Custom
		</Chip>
	</nav>

	{#if customOpen}
		<form
			class="flex flex-wrap items-end gap-3"
			method="GET"
			data-sveltekit-noscroll
			data-sveltekit-replacestate
		>
			<label class="grid gap-[0.45rem]">
				<span class="label">From</span>
				<Input
					type="date"
					name="from"
					value={info.range.from}
					required
					class="min-h-9 w-auto py-[0.35rem] text-[0.88rem]"
				/>
			</label>
			<label class="grid gap-[0.45rem]">
				<span class="label">To</span>
				<Input
					type="date"
					name="to"
					value={info.range.to}
					required
					class="min-h-9 w-auto py-[0.35rem] text-[0.88rem]"
				/>
			</label>
			<Button type="submit" variant="default" size="sm">Show</Button>
		</form>
	{:else}
		<span class="subtle text-[0.8rem]">
			{formatShortDay(info.range.from)} – {formatShortDay(info.range.to)}
		</span>
	{/if}
</div>

<!-- Refetch keeps the frame: the previous numbers stay, dimmed, until the new ones arrive. -->
<div
	class={[
		'grid grid-cols-1 gap-6 transition-opacity duration-200 ease-editorial [&_[data-slot=card]+[data-slot=card]]:mt-0',
		navigating.to && 'opacity-55'
	]}
>
	<Tabs.Root bind:value={tab}>
		<Tabs.List variant="line" class="mb-6">
			{#each TABS as item (item.id)}
				<Tabs.Trigger value={item.id}>{item.label}</Tabs.Trigger>
			{/each}
		</Tabs.List>

		{#if features.invoices}
			<Tabs.Content value="income" class="grid gap-6">
				<section class={statClass.strip}>
					<div class={statClass.stat}>
						<span class="eyebrow">Earned</span>
						<strong class={statClass.value}>{pounds(stats.paid)}</strong>
						{#if delta}
							<span
								class={[
									'inline-flex items-center gap-[0.3rem] text-[0.78rem]',
									delta.change > 0
										? 'text-success'
										: delta.change < 0
											? 'text-destructive'
											: 'text-subtle'
								]}
							>
								{#if delta.change > 0}<TrendingUp
										size={13}
									/>{:else if delta.change < 0}<TrendingDown size={13} />{/if}
								{delta.change === 0
									? 'Same as'
									: `${delta.change > 0 ? '+' : '−'}${pounds(Math.abs(delta.change))} vs`}
								{delta.label}
							</span>
						{/if}
					</div>
					<div class={statClass.stat}>
						<span class="eyebrow">Awaiting payment</span>
						<strong class={statClass.value}>{pounds(stats.invoiced)}</strong>
						<span class={statClass.note}>Invoiced, not yet paid</span>
					</div>
					<div class={statClass.stat}>
						<span class="eyebrow">Booked</span>
						<strong class={statClass.value}>{pounds(stats.booked)}</strong>
						<span class={statClass.note}>
							{features.jobs
								? [
										plural(stats.jobs, 'job'),
										stats.tentative && `${pounds(stats.tentative)} tentative`
									]
										.filter(Boolean)
										.join(' · ')
								: 'Draft invoices, not sent'}
						</span>
					</div>
					{#if features.jobs}
						<div class={statClass.stat}>
							<span class="eyebrow">Average job</span>
							<strong class={statClass.value}>{stats.jobs ? pounds(stats.averageJob) : '—'}</strong>
							<span class={statClass.note}>Confirmed jobs</span>
						</div>
					{/if}
					<div class={statClass.stat}>
						<span class="eyebrow">Time to get paid</span>
						<strong class={statClass.value}>
							{stats.daysToPayment === null ? '—' : plural(stats.daysToPayment, 'day')}
						</strong>
						<span class={statClass.note}>Average, invoice to payment</span>
					</div>
				</section>

				<Card.Root tag="section" variant="panel">
					<Card.Header>
						<div>
							<h2>Income by month</h2>
							<p class="hint">
								{features.jobs
									? 'By shoot date. Invoices without a job count from their invoice date.'
									: 'By invoice date.'}
							</p>
						</div>
					</Card.Header>
					<Card.Content>
						<ColumnChart
							label="Income by month"
							{series}
							{columns}
							format={formatMoney}
							axisFormat={pounds}
							empty={features.jobs
								? 'No jobs or invoices in this period yet.'
								: 'No invoices in this period yet.'}
						/>
					</Card.Content>
				</Card.Root>

				<div class="grid gap-6 min-[1000px]:grid-cols-[1fr_1fr]">
					<Card.Root tag="section" variant="panel">
						<Card.Header>
							<h2>Top clients</h2>
						</Card.Header>
						<Card.Content>
							<BarList
								label="Income by client"
								items={info.byClient}
								format={pounds}
								empty="No income in this period yet."
							/>
						</Card.Content>
					</Card.Root>
					<Card.Root tag="section" variant="panel">
						<Card.Header>
							<h2>Billed to</h2>
						</Card.Header>
						<Card.Content>
							<BarList
								label="Income by billing address"
								items={info.byBilling}
								format={pounds}
								empty="No income in this period yet."
							/>
						</Card.Content>
					</Card.Root>
				</div>
			</Tabs.Content>
		{/if}

		{#if features.jobs}
			<Tabs.Content value="clients" class="grid gap-6">
				<section class={statClass.strip}>
					{#if features.invoices}
						<div class={statClass.stat}>
							<span class="eyebrow">Per hour</span>
							<strong class={statClass.value}>
								{business.hourly.rate === null ? '—' : pounds(business.hourly.rate)}
							</strong>
							<span class={statClass.note}>
								{business.hourly.jobs
									? `Over ${plural(business.hourly.jobs, 'job')} with times and a fee`
									: 'Jobs need an end time and a fee'}
							</span>
						</div>
						<div class={statClass.stat}>
							<span class="eyebrow">Returning clients</span>
							<strong class={statClass.value}>{percent(business.clients.returningShare)}</strong>
							<span class={statClass.note}>
								Of income · {business.clients.returning} of {plural(
									business.clients.clients,
									'client'
								)}
							</span>
						</div>
					{:else}
						<div class={statClass.stat}>
							<span class="eyebrow">Returning clients</span>
							<strong class={statClass.value}>{count(business.clients.returning)}</strong>
							<span class={statClass.note}>
								Of {plural(business.clients.clients, 'client')} in this period
							</span>
						</div>
					{/if}
					<div class={statClass.stat}>
						<span class="eyebrow">Booked ahead</span>
						<strong class={statClass.value}>
							{business.leadTime.medianDays === null
								? '—'
								: plural(business.leadTime.medianDays, 'day')}
						</strong>
						<span class={statClass.note}>Typical time from adding a job to the shoot</span>
					</div>
					{#if features.enquiries}
						<div class={statClass.stat}>
							<span class="eyebrow">Enquiries that go ahead</span>
							<strong class={statClass.value}>
								{conversion === null ? '—' : `${conversion}%`}
							</strong>
							<span class={statClass.note}>
								{business.enquiries.received
									? `${business.enquiries.confirmed} of ${plural(business.enquiries.received, 'enquiry', 'enquiries')}`
									: 'No enquiries in this period'}
							</span>
						</div>
					{/if}
				</section>

				<div class="grid gap-6 min-[1000px]:grid-cols-[1fr_1fr]">
					{#if features.enquiries}
						<Card.Root tag="section" variant="panel">
							<Card.Header>
								<div>
									<h2>Enquiries</h2>
									<p class="hint">
										Enquiries received in this period, and how far each got.
										{#if business.enquiries.hoursToRead !== null}
											Typically opened {duration(business.enquiries.hoursToRead).toLowerCase()} after
											arriving.
										{/if}
										{#if features.invoices && business.enquiries.value}
											The jobs they became are worth {pounds(business.enquiries.value)}.
										{/if}
									</p>
								</div>
							</Card.Header>
							<Card.Content>
								<BarList
									label="Enquiries and what came of them"
									items={funnel}
									format={count}
									shares={false}
									empty="No enquiries in this period."
								/>
							</Card.Content>
						</Card.Root>
					{/if}
					<Card.Root tag="section" variant="panel">
						<Card.Header>
							<div>
								<h2>How far ahead</h2>
								<p class="hint">
									From the day a job was added to its date. Jobs added afterwards are left out.
								</p>
							</div>
						</Card.Header>
						<Card.Content>
							<BarList
								label="How far ahead jobs are booked"
								items={business.leadTime.buckets}
								format={(n) => plural(n, 'job')}
								empty="No jobs booked ahead in this period."
							/>
						</Card.Content>
					</Card.Root>
				</div>

				<Card.Root tag="section" variant="panel">
					<Card.Header>
						<div>
							<h2>Busiest times</h2>
							<p class="hint">Confirmed jobs in this period, by month and by day of the week.</p>
						</div>
					</Card.Header>
					<Card.Content>
						<div class="grid gap-8 min-[1000px]:grid-cols-[1fr_1fr]">
							<div>
								<h3 class="mb-3 font-sans label-caps text-subtle">By month</h3>
								<ColumnChart
									label="Jobs by month of the year"
									series={[{ key: 'jobs', label: 'Jobs', color: 'var(--viz-1)' }]}
									columns={monthColumns}
									format={(n) => plural(n, 'job')}
									axisFormat={count}
									height={220}
									empty="No jobs in this period."
								/>
							</div>
							<div>
								<h3 class="mb-3 font-sans label-caps text-subtle">By day of the week</h3>
								<ColumnChart
									label="Jobs by day of the week"
									series={[{ key: 'jobs', label: 'Jobs', color: 'var(--viz-2)' }]}
									columns={weekdayColumns}
									format={(n) => plural(n, 'job')}
									axisFormat={count}
									height={220}
									empty="No jobs in this period."
								/>
							</div>
						</div>
					</Card.Content>
				</Card.Root>

				<div class="grid gap-6 min-[1000px]:grid-cols-[1fr_1fr]">
					{#if features.invoices}
						<Card.Root tag="section" variant="panel">
							<Card.Header>
								<div>
									<h2>Per hour, by client</h2>
									<p class="hint">
										{business.hourly.hours
											? `${business.hourly.hours} hours of work with a fee in this period.`
											: 'Give jobs an end time to see what they earn per hour.'}
									</p>
								</div>
							</Card.Header>
							<Card.Content>
								<BarList
									label="Earnings per hour by client"
									items={business.hourly.byClient}
									format={(n) => `${pounds(n)}/h`}
									shares={false}
									empty="No jobs with both times and a fee in this period."
								/>
							</Card.Content>
						</Card.Root>
					{/if}
					<Card.Root tag="section" variant="panel">
						<Card.Header>
							<div>
								<h2>New and returning clients</h2>
								<p class="hint">Clients each academic year, all time. Matched by client name.</p>
							</div>
						</Card.Header>
						<Card.Content>
							<ColumnChart
								label="New and returning clients by academic year"
								series={[
									{ key: 'new', label: 'New', color: 'var(--viz-2)' },
									{ key: 'returning', label: 'Returning', color: 'var(--viz-1)' }
								]}
								columns={clientColumns}
								format={(n) => plural(n, 'client')}
								axisFormat={count}
								height={220}
								empty="No confirmed jobs yet."
							/>
						</Card.Content>
					</Card.Root>
				</div>
			</Tabs.Content>
		{/if}

		<Tabs.Content value="galleries" class="grid gap-6">
			<section class={statClass.strip}>
				<div class={statClass.stat}>
					<span class="eyebrow">Opened</span>
					<strong class={statClass.value}>
						{audience.delivery.published
							? `${audience.delivery.opened} of ${audience.delivery.published}`
							: '—'}
					</strong>
					<span class={statClass.note}>Galleries published in this period</span>
				</div>
				<div class={statClass.stat}>
					<span class="eyebrow">First view</span>
					<strong class={statClass.value}>{duration(audience.delivery.hoursToView)}</strong>
					<span class={statClass.note}>Typically, after publishing</span>
				</div>
				<div class={statClass.stat}>
					<span class="eyebrow">First download</span>
					<strong class={statClass.value}>{duration(audience.delivery.hoursToDownload)}</strong>
					<span class={statClass.note}>Typically, after publishing</span>
				</div>
				<div class={statClass.stat}>
					<span class="eyebrow">Visits that download</span>
					<strong class={statClass.value}>{percent(audience.delivery.downloadRate)}</strong>
					<span class={statClass.note}>
						{audience.delivery.downloadRateSince
							? `Recorded since ${formatShortDay(audience.delivery.downloadRateSince)}`
							: 'Recorded from now on'}
					</span>
				</div>
			</section>

			{#if audience.delivery.unopened.length}
				<Card.Root tag="section" variant="panel">
					<Card.Header>
						<div>
							<h2>Not opened yet</h2>
							<p class="hint">Published at least three days ago, and nobody has looked.</p>
						</div>
					</Card.Header>
					<Card.Content>
						<ul
							class="m-0 grid list-none gap-[0.6rem] p-0 [&>li]:flex [&>li]:flex-wrap [&>li]:justify-between [&>li]:gap-x-4 [&>li]:gap-y-1 [&>li]:text-[0.9rem]"
						>
							{#each audience.delivery.unopened as album (album.id)}
								<li>
									<a href="/admin/albums/{album.id}">{album.title}</a>
									<span class="subtle">
										Published {formatShortDay(album.publishedAt.slice(0, 10))}
									</span>
								</li>
							{/each}
						</ul>
					</Card.Content>
				</Card.Root>
			{/if}

			<Card.Root tag="section" variant="panel">
				<Card.Header>
					<div>
						<h2>Galleries</h2>
						<p class="hint [&_a]:text-inherit [&_a]:underline-offset-3">
							{#if info.gallery.trackingSince}
								Weekly views and photo downloads, recorded since {formatShortDay(
									info.gallery.trackingSince
								)}. All-time totals are on the <a href="/admin">dashboard</a>.
							{:else}
								Views and downloads are recorded from now on. All-time totals are on the
								<a href="/admin">dashboard</a>.
							{/if}
						</p>
					</div>
					<div
						class="flex flex-wrap gap-x-5 gap-y-[0.4rem] text-[0.82rem] text-muted-foreground [&_strong]:font-semibold [&_strong]:text-foreground"
					>
						<span><strong>{info.gallery.totals.views.toLocaleString('en-GB')}</strong> views</span>
						<span>
							<strong>{info.gallery.totals.photos.toLocaleString('en-GB')}</strong> photos downloaded
						</span>
						<span>
							<strong>{info.gallery.totals.albums.toLocaleString('en-GB')}</strong> full albums
						</span>
					</div>
				</Card.Header>
				<Card.Content>
					<div class="grid gap-8 min-[1000px]:grid-cols-[1fr_1fr]">
						<div>
							<h3 class="mb-3 font-sans label-caps text-subtle">Views</h3>
							<LineChart
								label="Gallery views per week"
								unit="views"
								points={views}
								empty="A chart appears after the first two weeks of visits."
							/>
						</div>
						<div>
							<h3 class="mb-3 font-sans label-caps text-subtle">Photo downloads</h3>
							<LineChart
								label="Photos downloaded per week"
								unit="photos downloaded"
								points={downloads}
								empty="A chart appears after the first two weeks of downloads."
							/>
						</div>
					</div>
					<div>
						<h3 class="mb-3 font-sans label-caps text-subtle">Most viewed albums</h3>
						<BarList
							label="Most viewed albums"
							items={info.gallery.top.map((album) => ({
								key: String(album.id),
								label: album.title,
								value: album.views,
								href: `/admin/albums/${album.id}`,
								note: `${plural(album.photos, 'photo')} downloaded${album.albums ? ` · ${plural(album.albums, 'full download')}` : ''}`
							}))}
							format={(n) => plural(n, 'view')}
							empty="No gallery visits in this period yet."
						/>
					</div>
				</Card.Content>
			</Card.Root>

			<div class="grid gap-6 min-[1000px]:grid-cols-[1fr_1fr]">
				<Card.Root tag="section" variant="panel">
					<Card.Header>
						<div>
							<h2>Where visits come from</h2>
							<p class="hint">
								Links opened in Instagram, WhatsApp and other apps often arrive without saying where
								from, so they count as direct. Add <code>?ref=instagram</code> to a link you share to
								name it.
							</p>
						</div>
					</Card.Header>
					<Card.Content>
						<BarList
							label="Gallery visits by source"
							items={audience.galleries.sources}
							format={(n) => plural(n, 'visit')}
							empty={audience.trafficSince
								? 'No gallery visits in this period.'
								: 'Sources are recorded from now on.'}
						/>
					</Card.Content>
				</Card.Root>
				<Card.Root tag="section" variant="panel">
					<Card.Header>
						<h2>Devices</h2>
					</Card.Header>
					<Card.Content>
						<BarList
							label="Gallery visits by device"
							items={audience.galleries.devices}
							format={(n) => plural(n, 'visit')}
							color="var(--viz-2)"
							empty={audience.trafficSince
								? 'No gallery visits in this period.'
								: 'Devices are recorded from now on.'}
						/>
					</Card.Content>
				</Card.Root>
			</div>

			<Card.Root tag="section" variant="panel">
				<Card.Header>
					<div>
						<h2>Favourite photos</h2>
						<p class="hint">
							Opened in the viewer most, then downloaded most. All time, across every gallery.
						</p>
					</div>
				</Card.Header>
				<Card.Content>
					{#if audience.favourites.length}
						<ol
							class="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-4 p-0"
						>
							{#each audience.favourites as photo (photo.id)}
								<li class="grid min-w-0 gap-[0.45rem]">
									<a
										class="block aspect-square overflow-hidden rounded-(--photo-radius) bg-placeholder"
										href="/admin/albums/{photo.albumId}"
										title="{photo.name} · {photo.albumTitle}"
									>
										<img
											class="size-full object-cover"
											src={mediaUrl({ ...photo, w: 0, h: 0 }, 'thumb')}
											alt=""
											loading="lazy"
											decoding="async"
										/>
									</a>
									<span class="grid min-w-0 text-[0.78rem]">
										<span class="truncate">{photo.albumTitle}</span>
										<span class="subtle">
											{plural(photo.opens, 'open')} · {plural(photo.downloads, 'download')}
										</span>
									</span>
								</li>
							{/each}
						</ol>
					{:else}
						<p class="subtle">Photos opened in the viewer are counted from now on.</p>
					{/if}
				</Card.Content>
			</Card.Root>
		</Tabs.Content>

		<Tabs.Content value="portfolio" class="grid gap-6">
			<section class={statClass.strip}>
				<div class={statClass.stat}>
					<span class="eyebrow">Homepage views</span>
					<strong class={statClass.value}>{count(audience.portfolio.views)}</strong>
					<span class={statClass.note}>
						{audience.trafficSince
							? `Recorded since ${formatShortDay(audience.trafficSince)}`
							: 'Recorded from now on'}
					</span>
				</div>
				{#if features.enquiries}
					<div class={statClass.stat}>
						<span class="eyebrow">Enquiries</span>
						<strong class={statClass.value}>{count(audience.portfolio.enquiries)}</strong>
						<span class={statClass.note}>From the homepage form</span>
					</div>
					<div class={statClass.stat}>
						<span class="eyebrow">Enquiry rate</span>
						<strong class={statClass.value}>{percent(audience.portfolio.conversion)}</strong>
						<span class={statClass.note}>Enquiries per homepage view</span>
					</div>
				{/if}
			</section>

			<Card.Root tag="section" variant="panel">
				<Card.Header>
					<div>
						<h2>Homepage views</h2>
						<p class="hint">
							{features.enquiries ? 'By month, with the enquiries that came in.' : 'By month.'}
						</p>
					</div>
				</Card.Header>
				<Card.Content>
					<ColumnChart
						label="Homepage views by month"
						series={[{ key: 'views', label: 'Views', color: 'var(--viz-1)' }]}
						columns={homeColumns}
						format={(n) => plural(n, 'view')}
						axisFormat={count}
						height={240}
						empty="Homepage views are recorded from now on."
					/>
				</Card.Content>
			</Card.Root>

			<div class="grid gap-6 min-[1000px]:grid-cols-[1fr_1fr]">
				<Card.Root tag="section" variant="panel">
					<Card.Header>
						<h2>Where visits come from</h2>
					</Card.Header>
					<Card.Content>
						<BarList
							label="Homepage visits by source"
							items={audience.portfolio.sources}
							format={(n) => plural(n, 'visit')}
							empty="No homepage visits recorded in this period."
						/>
					</Card.Content>
				</Card.Root>
				<Card.Root tag="section" variant="panel">
					<Card.Header>
						<h2>Devices</h2>
					</Card.Header>
					<Card.Content>
						<BarList
							label="Homepage visits by device"
							items={audience.portfolio.devices}
							format={(n) => plural(n, 'visit')}
							color="var(--viz-2)"
							empty="No homepage visits recorded in this period."
						/>
					</Card.Content>
				</Card.Root>
			</div>
		</Tabs.Content>
	</Tabs.Root>
</div>
