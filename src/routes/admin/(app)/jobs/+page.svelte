<script lang="ts">
	import { statClass } from '#lib/components/admin/stat-class.js';
	import { chipHref, rememberList } from '#lib/components/admin/list-memory.js';
	import { firstRows } from '#lib/components/admin/first-rows.svelte.js';
	import SearchBox from '#lib/components/admin/SearchBox.svelte';
	import { invalidate } from '$app/navigation';
	import { page } from '$app/state';
	import Plus from '@lucide/svelte/icons/plus';
	import CalendarPlus from '@lucide/svelte/icons/calendar-plus';
	import Pencil from '@lucide/svelte/icons/pencil';
	import FilePlus from '@lucide/svelte/icons/file-plus';
	import Briefcase from '@lucide/svelte/icons/briefcase';
	import Images from '@lucide/svelte/icons/images';
	import FlagCheck from '#lib/components/admin/FlagCheck.svelte';
	import StateBadge from '#lib/components/admin/StateBadge.svelte';
	import StageIcon from '#lib/components/admin/StageIcon.svelte';
	import { stageLabels, stageOf, type Stage } from '#lib/job-stage.js';
	import { clashesFor } from '#lib/job-clash.js';
	import { api, feedback } from '#lib/components/admin/feedback.svelte.js';
	import { formatMoney } from '#lib/money.js';
	import type { Booking } from '#lib/types.js';
	import { formatJobDate, invoiceLabel, matchesSearch, plural } from '#lib/utils.js';
	import type { PageProps } from './$types';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Chip } from '#lib/components/ui/chip/index.js';

	let { data }: PageProps = $props();
	const visible = firstRows();
	/** Fees, invoices and payment, unless Invoices is off (Settings → Features). */
	const invoicing = $derived(data.settings.features.invoices);
	const stage = (b: Booking) => stageOf(b, invoicing);

	// So the back links on a job's page return to this filter and search.
	$effect(() => rememberList('jobs', page.url.search));
	let pending = $state<string | null>(null);
	let query = $state(page.url.searchParams.get('q') ?? '');

	const matching = $derived(
		data.bookings.filter((b) =>
			matchesSearch(
				query,
				b.title,
				b.client,
				b.location,
				b.billingLabel,
				b.notes,
				...(invoicing ? b.invoices.map((invoice) => invoice.number) : []),
				...b.albums.map((album) => album.title)
			)
		)
	);

	type Filter = 'active' | 'upcoming' | 'deliver' | 'invoice' | 'unpaid' | 'all';

	const allFilters: { id: Filter; label: string; test: (b: Booking) => boolean }[] = $derived([
		{
			id: 'active',
			label: 'Active',
			// Done once it's happened, been delivered and (with invoices) been paid.
			test: (b) =>
				b.status !== 'cancelled' &&
				!((!invoicing || b.payment === 'paid') && b.delivered && !b.upcoming)
		},
		{ id: 'upcoming', label: 'Upcoming', test: (b) => b.status !== 'cancelled' && b.upcoming },
		{
			id: 'deliver',
			label: 'To deliver',
			test: (b) => b.status === 'confirmed' && !b.delivered && !b.upcoming
		},
		{
			id: 'invoice',
			label: 'To invoice',
			// Nothing sent yet: no invoices, or only drafts.
			test: (b) =>
				b.status === 'confirmed' && (b.payment === 'not-invoiced' || b.payment === 'draft')
		},
		{
			id: 'unpaid',
			label: 'Unpaid',
			test: (b) => b.status === 'confirmed' && b.payment !== 'paid'
		},
		{ id: 'all', label: 'All', test: () => true }
	]);
	const filters = $derived(
		invoicing ? allFilters : allFilters.filter((f) => f.id !== 'invoice' && f.id !== 'unpaid')
	);

	const filter = $derived(
		filters.find((f) => f.id === page.url.searchParams.get('show')) ?? filters[0]
	);
	// Date order, earliest first. “All” runs newest first so years of history don’t bury this term.
	const shown = $derived.by(() => {
		const list = matching.filter(filter.test);
		if (filter.id !== 'all') return list;
		const dated = list.filter((b) => b.startsAt).reverse();
		return [...list.filter((b) => !b.startsAt), ...dated];
	});
	const counts = $derived(
		Object.fromEntries(filters.map((f) => [f.id, matching.filter(f.test).length]))
	);

	/** Jobs whose times overlap another job's, with the titles of the others. */
	const clashing = $derived(
		new Map(
			data.bookings
				.map((b) => [b.id, clashesFor(b, data.bookings).filter((c) => c.overlap)] as const)
				.filter(([, clashes]) => clashes.length)
				.map(([id, clashes]) => [id, clashes.map((c) => c.job.title).join(', ')])
		)
	);

	// Matches the current chip hides, so a search on “Active” can still find an old job.
	const elsewhere = $derived(query.trim() ? matching.length - shown.length : 0);

	const shownStages = $derived(
		(Object.keys(stageLabels) as Stage[]).filter((each) => shown.some((b) => stage(b) === each))
	);

	const stats = $derived([
		{ label: 'Upcoming', value: String(data.stats.upcoming), href: '?show=upcoming' },
		{ label: 'To deliver', value: String(data.stats.toDeliver), href: '?show=deliver' },
		...(invoicing
			? [
					{ label: 'To invoice', value: String(data.stats.toInvoice), href: '?show=invoice' },
					{
						label: 'Outstanding',
						value: formatMoney(data.stats.outstanding),
						href: '?show=unpaid'
					},
					{ label: 'Paid', value: formatMoney(data.stats.paid), href: null }
				]
			: [])
	]);

	async function setFlag(booking: Booking, flag: 'delivered', value: boolean) {
		pending = `${booking.id}:${flag}`;
		try {
			await api(`/admin/api/bookings/${booking.id}`, { action: 'set-flag', flag, value });
			await invalidate('admin:bookings');
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		} finally {
			pending = null;
		}
	}
</script>

<svelte:head>
	<title>Jobs — {data.settings.siteTitle}</title>
</svelte:head>

<header class="mb-9 flex flex-wrap items-end justify-between gap-4">
	<div>
		<p class="eyebrow">Work</p>
		<h1 class="mt-2 text-page-title">Jobs</h1>
	</div>
	<div class="flex flex-wrap gap-2">
		<Button href="/admin/jobs/calendar" variant="secondary">
			<CalendarPlus size={14} /> Calendar
		</Button>
		<Button href="/admin/jobs/new" variant="default"><Plus size={14} /> New Job</Button>
	</div>
</header>

<section class="{statClass.strip} mb-8">
	{#each stats as stat (stat.label)}
		<svelte:element
			this={stat.href ? 'a' : 'div'}
			href={stat.href}
			class={[statClass.stat, stat.href && 'hover:bg-surface']}
		>
			<span class="eyebrow">{stat.label}</span>
			<strong class={statClass.value}>{stat.value}</strong>
		</svelte:element>
	{/each}
</section>

<Card.Root tag="section" variant="panel">
	<Card.Header>
		<SearchBox
			bind:value={query}
			label="Search jobs"
			placeholder={invoicing ? 'Search jobs, clients, invoices' : 'Search jobs and clients'}
		/>
		<nav class="flex flex-wrap gap-[0.4rem]" aria-label="Filter jobs">
			{#each filters as item (item.id)}
				<Chip
					href={chipHref('/admin/jobs', item.id === 'active' ? null : item.id, query)}
					data-sveltekit-noscroll
					data-sveltekit-replacestate
					active={filter.id === item.id}
				>
					{item.label} <span class="tabular-nums opacity-70">{counts[item.id]}</span>
				</Chip>
			{/each}
		</nav>
	</Card.Header>

	{#if shown.length}
		{#if shownStages.length > 1}
			<ul
				class="m-0 flex list-none flex-wrap gap-x-5 gap-y-[0.4rem] border-b px-6 py-3 text-[0.6875rem] font-medium tracking-[0.14em] text-muted-foreground uppercase"
				aria-label="Stages"
			>
				{#each shownStages as stage (stage)}
					<li class="stage-{stage} inline-flex items-center gap-2">
						<span class="inline-flex flex-none text-(--stage)">
							<StageIcon {stage} />
						</span>{stageLabels[stage]}
					</li>
				{/each}
			</ul>
		{/if}
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head>Date</Table.Head>
					<Table.Head>Job</Table.Head>
					{#if invoicing}
						<Table.Head class="text-right whitespace-nowrap tabular-nums">Fee</Table.Head>
						<Table.Head>Invoice</Table.Head>
						<Table.Head>Paid</Table.Head>
					{/if}
					<Table.Head>Delivered</Table.Head>
					<Table.Head class="w-px whitespace-nowrap">
						<span class="visually-hidden">Actions</span>
					</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each visible(shown) as booking (booking.id)}
					{@const when = formatJobDate(booking.startsAt, booking.endsAt)}
					{@const current = stage(booking)}
					<Table.Row
						class={[current && `stage-${current}`, booking.status === 'cancelled' && 'opacity-55']}
					>
						<Table.Cell
							title={current ? stageLabels[current] : undefined}
							class={[
								'w-[1%] whitespace-nowrap',
								// The stage stripe down the date cell, dashed for tentative jobs: not settled yet.
								current === 'tentative'
									? 'bg-[repeating-linear-gradient(to_bottom,var(--stage)_0_5px,transparent_5px_9px)] bg-size-[4px_100%] bg-left bg-no-repeat'
									: current && 'shadow-[inset_4px_0_0_var(--stage)]'
							]}
						>
							<div class="flex items-start gap-[0.6rem]">
								{#if current}
									<span class="mt-[0.1rem] inline-flex flex-none text-(--stage)" aria-hidden="true">
										<StageIcon stage={current} />
									</span>
									<span class="visually-hidden">{stageLabels[current]}:</span>
								{/if}
								<div>
									{#if when.day}
										<span class="block tabular-nums">{when.day}</span>
										{#if when.time}<span class="block text-[0.78rem] leading-normal text-subtle">
												{when.time}
											</span>{/if}
										{#if clashing.has(booking.id)}
											<Badge
												title="Overlaps {clashing.get(booking.id)}"
												variant="warning"
												class="mt-[0.3rem]"
											>
												Clash
											</Badge>
										{/if}
									{:else}
										<span class="block text-[0.78rem] leading-normal text-subtle">Date TBC</span>
									{/if}
								</div>
							</div>
						</Table.Cell>
						<Table.Cell class="min-w-[220px]">
							<a
								class="block font-serif text-[1.08rem] leading-[1.3] no-underline hover:underline hover:underline-offset-3"
								href="/admin/jobs/{booking.id}"
							>
								{booking.title}
							</a>
							<span class="block text-[0.78rem] leading-normal text-subtle">
								{[booking.client, booking.billingLabel, booking.location]
									.filter(Boolean)
									.join(' · ')}
							</span>
							{#if booking.status !== 'confirmed'}
								<div class="mt-[0.35rem]"><StateBadge state={booking.status} /></div>
							{/if}
						</Table.Cell>
						{#if invoicing}
							<Table.Cell class="text-right whitespace-nowrap tabular-nums">
								{#if booking.invoices.length}
									{formatMoney(booking.total)}
									{#if booking.payment === 'draft'}<span
											class="block text-[0.78rem] leading-normal text-subtle"
										>
											Draft
										</span>{/if}
									{#if booking.invoices.some((invoice) => invoice.sharedWith.length)}
										<span class="block text-[0.78rem] leading-normal text-subtle">
											Shared invoice
										</span>
									{/if}
								{:else}
									<span class="text-subtle">—</span>
								{/if}
							</Table.Cell>
							<Table.Cell>
								<div class="flex flex-wrap gap-[0.35rem]">
									{#each booking.invoices as invoice (invoice.id)}
										<Badge
											title={invoice.state === 'draft'
												? 'Draft, not sent yet'
												: invoice.imported
													? 'Imported record'
													: undefined}
											href="/admin/invoices/{invoice.id}"
											variant={invoice.state === 'paid'
												? 'success'
												: invoice.state === 'part-paid'
													? 'warning'
													: invoice.state === 'overdue'
														? 'destructive'
														: 'outline'}
											class={[invoice.state === 'draft' && 'border-dashed text-muted-foreground']}
										>
											{invoiceLabel(invoice.number)}
										</Badge>
									{/each}
									{#if !booking.invoices.length && booking.status !== 'cancelled'}
										<a
											class="border-b border-border-strong text-[0.6875rem] font-medium tracking-[0.14em] text-muted-foreground uppercase no-underline hover:border-foreground hover:text-foreground"
											href="/admin/invoices/new?job={booking.id}"
										>
											Create
										</a>
									{/if}
								</div>
							</Table.Cell>
							<Table.Cell>
								{#if booking.payment === 'not-invoiced' || booking.payment === 'draft'}
									<span class="text-subtle">—</span>
								{:else}
									<StateBadge state={booking.payment} />
								{/if}
							</Table.Cell>
						{/if}
						<Table.Cell>
							<div class="flex min-w-[120px] flex-wrap items-center gap-2">
								<FlagCheck
									on={booking.delivered}
									label={booking.delivered ? 'Mark as not delivered' : 'Mark as delivered'}
									busy={pending === `${booking.id}:delivered`}
									onclick={() => setFlag(booking, 'delivered', !booking.delivered)}
								/>
								{#each booking.albums as album (album.id)}
									<a
										class="inline-flex max-w-[180px] items-center gap-[0.35rem] text-[0.8rem] text-muted-foreground no-underline hover:text-foreground hover:underline hover:underline-offset-3"
										href="/admin/albums/{album.id}"
										title="Open album"
									>
										<Images size={13} strokeWidth={1.5} />
										<span class="truncate">{album.title}</span>
									</a>
								{/each}
							</div>
						</Table.Cell>
						<Table.Cell class="w-px whitespace-nowrap">
							<div class="flex justify-end gap-1">
								{#if invoicing}
									<Button
										href="/admin/invoices/new?job={booking.id}"
										title="New invoice"
										aria-label="New invoice for {booking.title}"
										variant="ghost"
										size="icon"
									>
										<FilePlus size={15} strokeWidth={1.5} />
									</Button>
								{/if}
								<Button
									href="/admin/jobs/{booking.id}"
									title="Edit"
									aria-label="Edit {booking.title}"
									variant="ghost"
									size="icon"
								>
									<Pencil size={15} strokeWidth={1.5} />
								</Button>
							</div>
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	{:else if data.bookings.length}
		<div
			class="grid justify-items-center gap-[0.85rem] px-4 py-16 text-center text-muted-foreground [&_[data-slot=button]]:mt-3"
		>
			<h3 class="text-[1.6rem] text-foreground">Nothing here</h3>
			{#if query.trim()}
				<p>No {filter.id === 'all' ? '' : `“${filter.label}” `}jobs match “{query.trim()}”.</p>
			{:else}
				<p>No jobs match “{filter.label}”.</p>
			{/if}
		</div>
	{:else}
		<div
			class="grid justify-items-center gap-[0.85rem] px-4 py-16 text-center text-muted-foreground [&_[data-slot=button]]:mt-3"
		>
			<Briefcase size={28} strokeWidth={1} />
			<h3 class="text-[1.6rem] text-foreground">No jobs yet</h3>
			<div class="flex flex-wrap items-center gap-2">
				<Button href="/admin/jobs/new" variant="default"><Plus size={14} /> New Job</Button>
			</div>
		</div>
	{/if}
	{#if elsewhere > 0}
		<p
			class="m-0 border-t px-6 py-[0.85rem] text-[0.85rem] text-muted-foreground [&_a]:text-foreground [&_a]:underline-offset-3"
		>
			{plural(elsewhere, 'more match', 'more matches')} in other filters.
			<a href={chipHref('/admin/jobs', 'all', query)} data-sveltekit-noscroll>Search all jobs</a>
		</p>
	{/if}
</Card.Root>
