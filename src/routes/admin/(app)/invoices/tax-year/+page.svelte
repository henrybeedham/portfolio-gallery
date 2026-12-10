<script lang="ts">
	import { statClass } from '#lib/components/admin/stat-class.js';
	import { goto } from '$app/navigation';
	import Download from '@lucide/svelte/icons/download';
	import BackLink from '#lib/components/admin/BackLink.svelte';
	import { formatMoney } from '#lib/money.js';
	import { formatShortDay, invoiceLabel } from '#lib/utils.js';
	import type { PageProps } from './$types';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Chip } from '#lib/components/ui/chip/index.js';
	import { NativeSelect } from '#lib/components/ui/native-select/index.js';

	let { data }: PageProps = $props();

	const bases = [
		{ id: 'paid', label: 'Paid in the year' },
		{ id: 'issued', label: 'Issued in the year' }
	];

	const query = (year: number, basis: string) => `?year=${year}&basis=${basis}`;
	const csvHref = $derived(`/admin/api/invoices/tax-year${query(data.year, data.basis)}`);
</script>

<svelte:head>
	<title>Tax year {data.label} — {data.settings.siteTitle}</title>
</svelte:head>

<BackLink list="invoices" label="Invoices" />

<header class="mt-6 mb-9 flex flex-wrap items-end justify-between gap-4">
	<div>
		<p class="eyebrow">Invoices</p>
		<h1 class="mt-2 text-page-title">Tax year {data.label}</h1>
		<p class="muted mt-3 max-w-[62ch] leading-[1.7]">
			6 April {data.year} to 5 April {data.year + 1}. “Paid in the year” is the cash basis, which
			most sole traders use for Self Assessment; “Issued in the year” goes by invoice date instead.
			Drafts are left out.
		</p>
	</div>
	<div class="flex flex-wrap gap-2">
		<Button href={csvHref} download variant="default"><Download size={14} /> Download CSV</Button>
	</div>
</header>

<section class="{statClass.strip} mb-8">
	<div class="grid content-start gap-[0.6rem] bg-card px-6 py-[1.3rem]">
		<span class="eyebrow">Invoices</span>
		<strong class={statClass.value}>{data.invoices.length}</strong>
	</div>
	<div class="grid content-start gap-[0.6rem] bg-card px-6 py-[1.3rem]">
		<span class="eyebrow">{data.basis === 'paid' ? 'Received' : 'Invoiced'}</span>
		<strong class={statClass.value}>{formatMoney(data.total)}</strong>
	</div>
	{#if data.basis === 'issued'}
		<div class="grid content-start gap-[0.6rem] bg-card px-6 py-[1.3rem]">
			<span class="eyebrow">Still unpaid</span>
			<strong class={statClass.value}>{formatMoney(data.unpaid)}</strong>
		</div>
	{/if}
</section>

<Card.Root tag="section" variant="panel">
	<Card.Header>
		<nav class="flex flex-wrap gap-[0.4rem]" aria-label="Count invoices by">
			{#each bases as basis (basis.id)}
				<Chip
					href={query(data.year, basis.id)}
					data-sveltekit-noscroll
					data-sveltekit-replacestate
					active={data.basis === basis.id}
				>
					{basis.label}
				</Chip>
			{/each}
		</nav>
		<NativeSelect
			aria-label="Tax year"
			value={String(data.year)}
			onchange={(event) =>
				goto(query(Number(event.currentTarget.value), data.basis), {
					replace: true,
					reset: false
				})}
			size="sm"
			class="w-auto"
		>
			{#each data.years as year (year.value)}
				<option value={String(year.value)}>{year.label}</option>
			{/each}
		</NativeSelect>
	</Card.Header>

	{#if data.invoices.length}
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head>Invoice</Table.Head>
					<Table.Head>Client</Table.Head>
					<Table.Head>Issued</Table.Head>
					<Table.Head>Paid</Table.Head>
					<Table.Head class="text-right whitespace-nowrap tabular-nums">Amount</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each data.invoices as invoice (invoice.id)}
					<Table.Row>
						<Table.Cell>
							<a
								class="block font-serif text-[1.08rem] leading-[1.3] no-underline hover:underline hover:underline-offset-3"
								href="/admin/invoices/{invoice.id}"
							>
								{invoiceLabel(invoice.number)}
							</a>
							{#if invoice.jobs}<span class="block text-[0.78rem] leading-normal text-subtle">
									{invoice.jobs}
								</span>{/if}
						</Table.Cell>
						<Table.Cell>{invoice.client || '—'}</Table.Cell>
						<Table.Cell class="whitespace-nowrap">{formatShortDay(invoice.issueDate)}</Table.Cell>
						<Table.Cell class="whitespace-nowrap">
							{invoice.paidAt ? formatShortDay(invoice.paidAt) : '—'}
						</Table.Cell>
						<Table.Cell class="text-right whitespace-nowrap tabular-nums">
							{formatMoney(invoice.total)}
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	{:else}
		<div
			class="grid justify-items-center gap-[0.85rem] px-4 py-16 text-center text-muted-foreground [&_[data-slot=button]]:mt-3"
		>
			<h3 class="text-[1.6rem] text-foreground">Nothing in {data.label}</h3>
			<p>No invoices were {data.basis === 'paid' ? 'paid' : 'issued'} in this tax year.</p>
		</div>
	{/if}
</Card.Root>
