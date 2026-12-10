<script lang="ts">
	import { listUrl } from '#lib/components/admin/list-memory.js';
	import BackLink from '#lib/components/admin/BackLink.svelte';
	import { goto, invalidate } from '$app/navigation';
	import FilePlus from '@lucide/svelte/icons/file-plus';
	import Download from '@lucide/svelte/icons/download';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import X from '@lucide/svelte/icons/x';
	import Plus from '@lucide/svelte/icons/plus';
	import Images from '@lucide/svelte/icons/images';
	import BookingForm from '#lib/components/admin/BookingForm.svelte';
	import StateBadge from '#lib/components/admin/StateBadge.svelte';
	import SearchSelect from '#lib/components/admin/SearchSelect.svelte';
	import MoneyInput from '#lib/components/admin/MoneyInput.svelte';
	import { api, feedback } from '#lib/components/admin/feedback.svelte.js';
	import { formatMoney, moneyInput, parseMoney } from '#lib/money.js';
	import { formatJobDate, formatShortDay, invoiceLabel, todayIso } from '#lib/utils.js';
	import type { PageProps } from './$types';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';

	let { data, form }: PageProps = $props();

	const booking = $derived(data.booking);
	/** Fees and invoices, unless Invoices is off (Settings → Features). */
	const invoicing = $derived(data.settings.features.invoices);
	const when = $derived(formatJobDate(booking.startsAt, booking.endsAt));
	const unlinked = $derived(
		data.albums.filter((album) => !booking.albums.some((linked) => linked.id === album.id))
	);
	const unlinkedInvoices = $derived(
		data.invoices.filter((option) => !booking.invoices.some((linked) => linked.id === option.id))
	);
	let busy = $state(false);

	function album(action: 'link-album' | 'unlink-album', albumId: number) {
		return update({ action, albumId }, action === 'link-album' ? 'Album linked' : 'Album unlinked');
	}

	function linkedInvoice(action: 'link-invoice' | 'unlink-invoice', invoiceId: number) {
		return update(
			{ action, invoiceId },
			action === 'link-invoice' ? 'Invoice linked' : 'Invoice unlinked'
		);
	}

	async function update(body: Record<string, unknown>, message: string) {
		busy = true;
		try {
			await api(`/admin/api/bookings/${booking.id}`, body);
			await invalidate('admin:booking');
			feedback.toast(message);
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		} finally {
			busy = false;
		}
	}

	const draft = $derived(booking.invoices.find((invoice) => invoice.state === 'draft'));
	let external = $state<{ number: string; date: string; amount: string; paidAt: string } | null>(
		null
	);
	let recording = $state(false);

	function startExternal() {
		const today = todayIso();
		const shootDay = booking.startsAt?.slice(0, 10);
		external = {
			number: '',
			date: shootDay && shootDay < today ? shootDay : today,
			amount: draft ? moneyInput(draft.total) : '',
			paidAt: ''
		};
	}

	async function recordExternal(event: SubmitEvent) {
		event.preventDefault();
		if (!external) return;
		const given = external.amount.trim();
		const amount = given ? parseMoney(given) : null;
		if (given && amount === null) {
			feedback.toast('Check the amount.', 'error');
			return;
		}
		recording = true;
		try {
			await api(`/admin/api/bookings/${booking.id}`, {
				action: 'record-external-invoice',
				number: external.number,
				date: external.date,
				amount,
				paidAt: external.paidAt
			});
			await invalidate('admin:booking');
			external = null;
			feedback.toast('Invoice recorded');
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		} finally {
			recording = false;
		}
	}

	async function remove() {
		const ok = await feedback.confirm({
			title: `Delete “${booking.title}”?`,
			message:
				invoicing && booking.invoices.length
					? 'The job is deleted. Its invoices are kept, but they won’t be linked to a job any more.'
					: 'This permanently deletes the job.',
			confirmLabel: 'Delete job',
			danger: true
		});
		if (!ok) return;
		try {
			await api(`/admin/api/bookings/${booking.id}`, undefined, 'DELETE');
			feedback.toast(`Deleted “${booking.title}”`);
			await goto(listUrl('jobs'));
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		}
	}
</script>

<svelte:head>
	<title>{booking.title} — Jobs</title>
</svelte:head>

{#key booking.id}
	<BackLink list="jobs" label="Jobs" />

	<header class="mt-6 mb-9 flex flex-wrap items-end justify-between gap-4">
		<div>
			<p class="eyebrow">
				{[when.day, when.time].filter(Boolean).join(' · ') || 'Date TBC'}
			</p>
			<h1 class="mt-2 text-page-title">{booking.title}</h1>
			<div class="mt-[0.85rem] flex flex-wrap items-center gap-[0.35rem]">
				{#if booking.status !== 'confirmed'}<StateBadge state={booking.status} />{/if}
				{#if invoicing}<StateBadge state={booking.payment} />{/if}
				{#if booking.delivered}<Badge variant="success">Delivered</Badge>{/if}
				{#if invoicing && booking.invoices.length}
					<span class="subtle">{formatMoney(booking.total)}</span>
				{/if}
			</div>
		</div>
		<div class="flex flex-wrap gap-2">
			{#if invoicing}
				<Button href="/admin/invoices/new?job={booking.id}" variant="secondary" size="sm">
					<FilePlus size={13} /> New invoice
				</Button>
			{/if}
			<Button onclick={remove} variant="destructive" size="sm">
				<Trash2 size={13} /> Delete
			</Button>
		</div>
	</header>

	<div class="grid items-start gap-6 min-[1200px]:grid-cols-[minmax(0,760px)_minmax(300px,1fr)]">
		<div>
			<BookingForm
				action="?/save"
				initial={data.initial}
				addresses={data.addresses}
				clients={data.clients}
				others={data.others}
				jobId={data.booking.id}
				error={form?.error ?? null}
				errorField={form?.field ?? null}
				{invoicing}
			/>
		</div>

		<aside
			class="grid gap-6 min-[1200px]:sticky min-[1200px]:top-6 [&_[data-slot=card]+[data-slot=card]]:mt-0"
		>
			{#if invoicing}
				<Card.Root tag="section" variant="panel">
					<Card.Header>
						<h2>Invoices</h2>
						<Button href="/admin/invoices/new?job={booking.id}" variant="secondary" size="sm">
							<Plus size={13} /> New
						</Button>
					</Card.Header>
					{#if booking.invoices.length}
						<ul class="m-0 list-none p-0">
							{#each booking.invoices as invoice (invoice.id)}
								<li
									class="flex items-center justify-between gap-4 border-b px-6 py-[0.85rem] last:border-b-0"
								>
									<div>
										<a
											class="block font-serif text-[1.08rem] leading-[1.3] no-underline hover:underline hover:underline-offset-3"
											href="/admin/invoices/{invoice.id}"
										>
											{invoiceLabel(invoice.number)}
										</a>
										<span class="block text-[0.78rem] leading-normal text-subtle">
											{formatMoney(invoice.total)}
											{#if invoice.state === 'draft'}
												· not sent yet
											{:else if invoice.paidAt}
												· paid {formatShortDay(invoice.paidAt)}
											{:else if invoice.dueDate}
												· due {formatShortDay(invoice.dueDate)}
											{/if}
											{#if invoice.imported}· imported{/if}
										</span>
										{#if invoice.sharedWith.length}
											<span class="block text-[0.78rem] leading-normal text-subtle">
												{formatMoney(invoice.share)} counts here · shared with
												{#each invoice.sharedWith as other, i (other.id)}{i ? ', ' : ''}<a
														class="text-inherit underline-offset-3"
														href="/admin/jobs/{other.id}"
													>
														{other.title}
													</a>{/each}
											</span>
										{/if}
									</div>
									<div class="flex items-center justify-end gap-1">
										<StateBadge state={invoice.state} />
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
											onclick={() => linkedInvoice('unlink-invoice', invoice.id)}
											disabled={busy}
											title="Unlink invoice"
											aria-label="Unlink invoice {invoiceLabel(invoice.number)}"
											variant="ghostDestructive"
											size="icon"
										>
											<X size={15} strokeWidth={1.5} />
										</Button>
									</div>
								</li>
							{/each}
						</ul>
					{:else}
						<p class="muted flex items-center gap-2 px-6 py-5 text-[0.88rem]">
							No invoices yet. The fee lives on an invoice: start one and save it as a draft until
							you send it.
						</p>
					{/if}
					{#if unlinkedInvoices.length}
						<div
							class="flex gap-2 border-t px-6 pt-4 pb-5 [&_input]:min-h-9 [&_input]:py-[0.4rem] [&_input]:text-[0.88rem]"
						>
							<SearchSelect
								label="Link an existing invoice"
								placeholder="Link an existing invoice…"
								disabled={busy}
								options={unlinkedInvoices.map((option) => ({
									value: String(option.id),
									label: `${invoiceLabel(option.number)} — ${option.billToName || 'No client'}`,
									detail: formatMoney(option.total)
								}))}
								onselect={(id) => linkedInvoice('link-invoice', Number(id))}
							/>
						</div>
					{/if}
					<div class="border-t px-6 pt-4 pb-5">
						{#if external}
							<form class="grid gap-4" onsubmit={recordExternal}>
								<p class="hint">
									For an invoice you sent from another platform.
									{#if draft}This replaces draft {invoiceLabel(draft.number)}.{/if}
								</p>
								<Field.Field>
									<Field.Label for="external-number">
										Invoice number <span
											class="ml-[0.3rem] tracking-normal text-subtle normal-case"
										>
											optional
										</span>
									</Field.Label>
									<Input id="external-number" maxlength={40} bind:value={external.number} />
								</Field.Field>
								<Field.Field>
									<Field.Label for="external-date">Date invoiced</Field.Label>
									<Input id="external-date" type="date" required bind:value={external.date} />
								</Field.Field>
								<Field.Field>
									<Field.Label for="external-amount">
										Amount <span class="ml-[0.3rem] tracking-normal text-subtle normal-case">
											optional
										</span>
									</Field.Label>
									<MoneyInput
										id="external-amount"
										inputmode="decimal"
										bind:value={external.amount}
									/>
								</Field.Field>
								<Field.Field>
									<Field.Label for="external-paid">
										Paid on <span class="ml-[0.3rem] tracking-normal text-subtle normal-case">
											optional
										</span>
									</Field.Label>
									<Input id="external-paid" type="date" bind:value={external.paidAt} />
									<Field.Description>Leave this blank if it’s still unpaid.</Field.Description>
								</Field.Field>
								<div class="flex flex-wrap items-center gap-2">
									<Button type="submit" disabled={recording} variant="default" size="sm">
										{#if recording}<span class="spinner"></span>{/if} Record Invoice
									</Button>
									<Button type="button" onclick={() => (external = null)} variant="link">
										Cancel
									</Button>
								</div>
							</form>
						{:else}
							<Button onclick={startExternal} variant="link">Invoiced Elsewhere</Button>
						{/if}
					</div>
				</Card.Root>
			{/if}

			<Card.Root tag="section" variant="panel">
				<Card.Header>
					<h2>Albums</h2>
					<Button href="/admin/albums/new?job={booking.id}" variant="secondary" size="sm">
						<Plus size={13} /> New
					</Button>
				</Card.Header>
				{#if booking.albums.length}
					<ul class="m-0 list-none p-0">
						{#each booking.albums as linked (linked.id)}
							<li
								class="flex items-center justify-between gap-4 border-b px-6 py-[0.85rem] last:border-b-0"
							>
								<div>
									<a
										class="block font-serif text-[1.08rem] leading-[1.3] no-underline hover:underline hover:underline-offset-3"
										href="/admin/albums/{linked.id}"
									>
										{linked.title}
									</a>
									<span class="block text-[0.78rem] leading-normal text-subtle">
										/{linked.slug}
									</span>
								</div>
								<Button
									onclick={() => album('unlink-album', linked.id)}
									disabled={busy}
									title="Unlink album"
									aria-label="Unlink {linked.title}"
									variant="ghostDestructive"
									size="icon"
								>
									<X size={15} strokeWidth={1.5} />
								</Button>
							</li>
						{/each}
					</ul>
				{:else}
					<p class="muted flex items-center gap-2 px-6 py-5 text-[0.88rem]">
						<Images size={16} strokeWidth={1.25} /> No album linked. Delivering without one is fine.
					</p>
				{/if}
				{#if unlinked.length}
					<div
						class="flex gap-2 border-t px-6 pt-4 pb-5 [&_input]:min-h-9 [&_input]:py-[0.4rem] [&_input]:text-[0.88rem]"
					>
						<SearchSelect
							label="Link an existing album"
							placeholder="Link an existing album…"
							disabled={busy}
							options={unlinked.map((option) => ({
								value: String(option.id),
								label: option.title,
								detail: `/${option.slug}`
							}))}
							onselect={(id) => album('link-album', Number(id))}
						/>
					</div>
				{/if}
			</Card.Root>
		</aside>
	</div>
{/key}
