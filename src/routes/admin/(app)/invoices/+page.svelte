<script lang="ts">
	import { statClass } from '#lib/components/admin/stat-class.js';
	import { chipHref, rememberList } from '#lib/components/admin/list-memory.js';
	import { firstRows } from '#lib/components/admin/first-rows.svelte.js';
	import SearchBox from '#lib/components/admin/SearchBox.svelte';
	import { invalidate } from '$app/navigation';
	import { page } from '$app/state';
	import Plus from '@lucide/svelte/icons/plus';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Download from '@lucide/svelte/icons/download';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Settings from '@lucide/svelte/icons/settings';
	import Receipt from '@lucide/svelte/icons/receipt';
	import FileSpreadsheet from '@lucide/svelte/icons/file-spreadsheet';
	import FlagCheck from '#lib/components/admin/FlagCheck.svelte';
	import StateBadge from '#lib/components/admin/StateBadge.svelte';
	import { api, feedback } from '#lib/components/admin/feedback.svelte.js';
	import { formatMoney } from '#lib/money.js';
	import type { InvoiceSummary } from '#lib/types.js';
	import { formatShortDay, invoiceLabel, matchesSearch, plural } from '#lib/utils.js';
	import type { PageProps } from './$types';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Chip } from '#lib/components/ui/chip/index.js';

	let { data }: PageProps = $props();
	const visible = firstRows();
	/** Jobs are on (Settings → Features), so invoices show the jobs they’re for. */
	const linkJobs = $derived(data.settings.features.jobs);

	// So the back links on an invoice's page return to this filter and search.
	$effect(() => rememberList('invoices', page.url.search));
	let pending = $state<number | null>(null);
	let query = $state(page.url.searchParams.get('q') ?? '');

	const matching = $derived(
		data.invoices.filter((i) =>
			matchesSearch(
				query,
				i.number,
				i.billToName,
				formatMoney(i.total),
				...(linkJobs ? i.jobs.map((job) => job.title) : [])
			)
		)
	);

	type Filter = 'all' | 'drafts' | 'unpaid' | 'overdue' | 'paid';
	const filters: { id: Filter; label: string; test: (i: InvoiceSummary) => boolean }[] = [
		{ id: 'all', label: 'All', test: () => true },
		{ id: 'drafts', label: 'Drafts', test: (i) => i.state === 'draft' },
		{
			id: 'unpaid',
			label: 'Unpaid',
			test: (i) => i.state === 'unpaid' || i.state === 'overdue' || i.state === 'part-paid'
		},
		{ id: 'overdue', label: 'Overdue', test: (i) => i.state === 'overdue' },
		{ id: 'paid', label: 'Paid', test: (i) => i.state === 'paid' }
	];
	const filter = $derived(
		filters.find((f) => f.id === page.url.searchParams.get('show')) ?? filters[0]
	);
	const shown = $derived(matching.filter(filter.test));
	const elsewhere = $derived(query.trim() ? matching.length - shown.length : 0);

	async function togglePaid(invoice: InvoiceSummary) {
		pending = invoice.id;
		try {
			await api(`/admin/api/invoices/${invoice.id}`, {
				action: 'set-paid',
				paid: invoice.state !== 'paid'
			});
			await invalidate('admin:invoices');
			const label = invoiceLabel(invoice.number);
			feedback.toast(invoice.state === 'paid' ? `${label} marked unpaid` : `${label} marked paid`);
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		} finally {
			pending = null;
		}
	}

	async function remove(invoice: InvoiceSummary) {
		const kind = invoice.state === 'draft' ? 'draft' : 'invoice';
		const label = invoiceLabel(invoice.number);
		const ok = await feedback.confirm({
			title: `Delete ${kind} ${label}?`,
			message: `This permanently deletes the ${kind}.`,
			confirmLabel: `Delete ${kind}`,
			danger: true
		});
		if (!ok) return;
		try {
			await api(`/admin/api/invoices/${invoice.id}`, undefined, 'DELETE');
			await invalidate('admin:invoices');
			feedback.toast(`Deleted ${kind} ${label}`);
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		}
	}
</script>

<svelte:head>
	<title>Invoices — {data.settings.siteTitle}</title>
</svelte:head>

<header class="mb-9 flex flex-wrap items-end justify-between gap-4">
	<div>
		<p class="eyebrow">Billing</p>
		<h1 class="mt-2 text-page-title">Invoices</h1>
	</div>
	<div class="flex flex-wrap gap-2">
		<Button href="/admin/invoices/tax-year" variant="secondary">
			<FileSpreadsheet size={14} /> Tax Year
		</Button>
		<Button href="/admin/invoices/settings" variant="secondary">
			<Settings size={14} /> Settings
		</Button>
		<Button href="/admin/invoices/new" variant="default"><Plus size={14} /> New Invoice</Button>
	</div>
</header>

<section class="{statClass.strip} mb-8">
	<a class={statClass.link} href="?show=unpaid">
		<span class="eyebrow">Outstanding</span>
		<strong class={statClass.value}>{formatMoney(data.stats.outstanding)}</strong>
		<span class={statClass.note}>{plural(data.stats.unpaidCount, 'invoice')}</span>
	</a>
	<a class={statClass.link} href="?show=overdue">
		<span class="eyebrow">Overdue</span>
		<strong class={statClass.value}>{formatMoney(data.stats.overdue)}</strong>
		<span class={statClass.note}>{plural(data.stats.overdueCount, 'invoice')}</span>
	</a>
	<a class={statClass.link} href="?show=paid">
		<span class="eyebrow">Paid in {data.stats.year}</span>
		<strong class={statClass.value}>{formatMoney(data.stats.paidThisYear)}</strong>
		<span class={statClass.note}>{plural(data.stats.paidThisYearCount, 'invoice')}</span>
	</a>
	<a class={statClass.link} href="?show=drafts">
		<span class="eyebrow">Drafts</span>
		<strong class={statClass.value}>{formatMoney(data.stats.drafted)}</strong>
		<span class={statClass.note}>{plural(data.stats.draftCount, 'draft')}, not sent yet</span>
	</a>
</section>

<Card.Root tag="section" variant="panel">
	<Card.Header>
		<SearchBox
			bind:value={query}
			label="Search invoices"
			placeholder={linkJobs ? 'Search number, client, job' : 'Search number or client'}
		/>
		<nav class="flex flex-wrap gap-[0.4rem]" aria-label="Filter invoices">
			{#each filters as item (item.id)}
				<Chip
					href={chipHref('/admin/invoices', item.id === 'all' ? null : item.id, query)}
					data-sveltekit-noscroll
					data-sveltekit-replacestate
					active={filter.id === item.id}
				>
					{item.label}
					<span class="tabular-nums opacity-70">{matching.filter(item.test).length}</span>
				</Chip>
			{/each}
		</nav>
	</Card.Header>

	{#if shown.length}
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head>Number</Table.Head>
					<Table.Head>Bill to</Table.Head>
					<Table.Head>Issued</Table.Head>
					<Table.Head>Due</Table.Head>
					<Table.Head class="text-right whitespace-nowrap tabular-nums">Amount</Table.Head>
					<Table.Head>Status</Table.Head>
					<Table.Head class="text-center">Paid</Table.Head>
					<Table.Head class="w-px whitespace-nowrap">
						<span class="visually-hidden">Actions</span>
					</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each visible(shown) as invoice (invoice.id)}
					<Table.Row>
						<Table.Cell>
							<a
								class="block font-serif text-[1.08rem] leading-[1.3] lining-nums tabular-nums no-underline hover:underline hover:underline-offset-3"
								href="/admin/invoices/{invoice.id}"
							>
								{invoiceLabel(invoice.number)}
							</a>
							{#if invoice.imported}<span class="block text-[0.78rem] leading-normal text-subtle">
									Imported
								</span>{/if}
						</Table.Cell>
						<Table.Cell>
							{invoice.billToName || '—'}
							{#each linkJobs ? invoice.jobs : [] as job (job.id)}
								<a
									class="block text-[0.78rem] leading-normal text-subtle no-underline hover:text-foreground hover:underline hover:underline-offset-3"
									href="/admin/jobs/{job.id}"
								>
									{job.title}
								</a>
							{/each}
						</Table.Cell>
						<Table.Cell class="whitespace-nowrap">
							{invoice.state === 'draft' ? '—' : formatShortDay(invoice.issueDate)}
						</Table.Cell>
						<Table.Cell class="whitespace-nowrap">
							{invoice.state !== 'draft' && invoice.dueDate ? formatShortDay(invoice.dueDate) : '—'}
						</Table.Cell>
						<Table.Cell class="text-right whitespace-nowrap tabular-nums">
							{formatMoney(invoice.total)}
							{#if invoice.state === 'part-paid'}
								<span class="block text-[0.78rem] leading-normal text-subtle">
									{formatMoney(invoice.paidAmount)} paid
								</span>
							{/if}
						</Table.Cell>
						<Table.Cell><StateBadge state={invoice.state} /></Table.Cell>
						<Table.Cell class="text-center">
							{#if invoice.state !== 'draft'}
								<FlagCheck
									on={invoice.state === 'paid'}
									label={invoice.state === 'paid' ? 'Mark as unpaid' : 'Mark as paid today'}
									busy={pending === invoice.id}
									onclick={() => togglePaid(invoice)}
								/>
							{/if}
						</Table.Cell>
						<Table.Cell class="w-px whitespace-nowrap">
							<div class="flex justify-end gap-1">
								{#if invoice.state !== 'draft' && !invoice.imported}
									<Button
										href="/admin/api/invoices/{invoice.id}/pdf"
										download
										title="Download PDF"
										aria-label="Download invoice {invoice.number}"
										variant="ghost"
										size="icon"
									>
										<Download size={15} strokeWidth={1.5} />
									</Button>
								{/if}
								<Button
									href="/admin/invoices/{invoice.id}"
									title="Edit"
									aria-label="Edit invoice {invoiceLabel(invoice.number)}"
									variant="ghost"
									size="icon"
								>
									<Pencil size={15} strokeWidth={1.5} />
								</Button>
								<Button
									onclick={() => remove(invoice)}
									title="Delete"
									aria-label="Delete invoice {invoiceLabel(invoice.number)}"
									variant="ghostDestructive"
									size="icon"
								>
									<Trash2 size={15} strokeWidth={1.5} />
								</Button>
							</div>
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	{:else if data.invoices.length}
		<div
			class="grid justify-items-center gap-[0.85rem] px-4 py-16 text-center text-muted-foreground [&_[data-slot=button]]:mt-3"
		>
			<h3 class="text-[1.6rem] text-foreground">Nothing here</h3>
			{#if query.trim()}
				<p>No {filter.id === 'all' ? '' : `“${filter.label}” `}invoices match “{query.trim()}”.</p>
			{:else}
				<p>No invoices match “{filter.label}”.</p>
			{/if}
		</div>
	{:else}
		<div
			class="grid justify-items-center gap-[0.85rem] px-4 py-16 text-center text-muted-foreground [&_[data-slot=button]]:mt-3"
		>
			<Receipt size={28} strokeWidth={1} />
			<h3 class="text-[1.6rem] text-foreground">No invoices yet</h3>
			<div class="flex flex-wrap items-center gap-2">
				{#if linkJobs}<Button href="/admin/jobs" variant="secondary">Go to Jobs</Button>{/if}
				<Button href="/admin/invoices/new" variant="default"><Plus size={14} /> New Invoice</Button>
			</div>
		</div>
	{/if}
	{#if elsewhere > 0}
		<p
			class="m-0 border-t px-6 py-[0.85rem] text-[0.85rem] text-muted-foreground [&_a]:text-foreground [&_a]:underline-offset-3"
		>
			{plural(elsewhere, 'more match', 'more matches')} in other filters.
			<a href={chipHref('/admin/invoices', null, query)} data-sveltekit-noscroll>
				Search all invoices
			</a>
		</p>
	{/if}
</Card.Root>
