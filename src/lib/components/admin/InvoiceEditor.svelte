<script lang="ts" module>
	import type { BookingStatus, InvoiceDocument } from '#lib/types.js';

	export interface EditorJob {
		id: number;
		title: string;
		client: string;
		billingAddressId: number | null;
		startsAt: string | null;
		endsAt: string | null;
		status: BookingStatus;
	}

	export interface EditorInvoice extends InvoiceDocument {
		bookingIds: number[];
		billingAddressId: number | null;
		/** Not sent yet; the page issues it. */
		draft: boolean;
		/** A record converted from a job's old fields: no PDF, so no preview, details or style. */
		imported: boolean;
	}
</script>

<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import Plus from '@lucide/svelte/icons/plus';
	import X from '@lucide/svelte/icons/x';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import ThemePicker from './ThemePicker.svelte';
	import SearchSelect from './SearchSelect.svelte';
	import Toggle from './Toggle.svelte';
	import { api, feedback } from './feedback.svelte.js';
	import {
		discountAmount,
		formatMoney,
		formatPercent,
		itemsTotal,
		lineAmount,
		moneyInput,
		parseMoney
	} from '#lib/money.js';
	import type {
		BillingAddress,
		InvoiceDiscount,
		InvoiceSettings,
		ThemeSummary
	} from '#lib/types.js';
	import { formatJobDate, jobHours, todayIso } from '#lib/utils.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Chip } from '#lib/components/ui/chip/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import MoneyInput from './MoneyInput.svelte';
	import { Textarea } from '#lib/components/ui/textarea/index.js';

	interface Props {
		mode: 'create' | 'edit';
		/** Keep the first line's quantity in step with the hours of the invoice's jobs. */
		fillHours?: boolean;
		invoiceId?: number;
		initial: EditorInvoice;
		addresses: BillingAddress[];
		jobs: EditorJob[];
		clients: { client: string; billingAddressId: number | null }[];
		themes: ThemeSummary[];
		settings: InvoiceSettings;
		/** Jobs are on (Settings → Features), so invoices can be linked to them. */
		linkJobs?: boolean;
		/** Called after a successful save in edit mode. */
		onsaved?: () => void;
	}

	let {
		mode,
		fillHours = false,
		invoiceId,
		initial,
		addresses,
		jobs,
		clients,
		themes,
		settings,
		linkJobs = true,
		onsaved
	}: Props = $props();

	const start = untrack(() => initial);
	const imported = start.imported;
	const draft = start.draft;
	let key = 0;

	let bookingIds = $state([...start.bookingIds]);
	let hoursTouched = $state(false);
	let billingAddressId = $state<number | null>(start.billingAddressId);
	let addressTouched = $state(untrack(() => mode === 'edit'));
	let issueDate = $state(start.issueDate);
	let dueDate = $state(start.dueDate ?? '');
	let billToName = $state(start.billToName);
	let billToAddress = $state(start.billToAddress);
	let sender = $state({ ...start.sender });
	let paymentDetails = $state(start.paymentDetails);
	let notes = $state(start.notes);
	let style = $state(start.style);
	let paid = $state(!!start.paidAt);
	let paidAt = $state(start.paidAt ?? todayIso());
	// The amount follows the total until it's edited, so a part payment is kept as it was saved.
	const startTotal =
		itemsTotal(start.items) - discountAmount(itemsTotal(start.items), start.discount);
	let paidAmountText = $state(start.paidAmount > 0 ? moneyInput(start.paidAmount) : '');
	let amountTouched = $state(start.paidAmount > 0 && start.paidAmount < startTotal);
	let items = $state(
		start.items.map((item) => ({
			key: key++,
			description: item.description,
			quantity: String(item.quantity),
			rate: moneyInput(item.rate)
		}))
	);
	let discountKind = $state<'none' | InvoiceDiscount['kind']>(start.discount?.kind ?? 'none');
	let discountValue = $state(
		!start.discount
			? ''
			: start.discount.kind === 'amount'
				? moneyInput(start.discount.value)
				: String(start.discount.value)
	);
	let saving = $state<'draft' | 'invoice' | null>(null);

	const lineItems = $derived(
		items.map((item) => ({
			description: item.description,
			quantity: Number(item.quantity) || 0,
			rate: parseMoney(item.rate) ?? 0
		}))
	);
	const lineDiscount = $derived(
		discountKind === 'none'
			? null
			: {
					kind: discountKind,
					value:
						discountKind === 'amount'
							? (parseMoney(discountValue) ?? 0)
							: Number(discountValue.replace('%', '').trim()) || 0
				}
	);
	const subtotal = $derived(itemsTotal(lineItems));
	const discount = $derived(discountAmount(subtotal, lineDiscount));
	const total = $derived(subtotal - discount);

	const payload = $derived({
		number: start.number,
		bookingIds: [...bookingIds].sort((a, b) => a - b),
		billingAddressId,
		issueDate,
		dueDate: dueDate || null,
		billToName,
		billToAddress,
		sender,
		paymentDetails,
		notes,
		items: lineItems,
		discount: lineDiscount,
		style,
		paidAt: paid ? paidAt || todayIso() : null,
		paidAmount: paid ? (parseMoney(paidAmountText) ?? total) : 0
	});
	const json = $derived(JSON.stringify(payload));
	let savedJson = $state(untrack(() => (mode === 'edit' ? json : '')));
	const dirty = $derived(json !== savedJson);

	// While the amount hasn't been edited, it's the whole total: marking paid means paid in full.
	$effect(() => {
		if (paid && !amountTouched) paidAmountText = moneyInput(total);
	});
	const paidSoFar = $derived(
		paid ? Math.min(Math.max(parseMoney(paidAmountText) ?? total, 0), total) : 0
	);
	const stillOwed = $derived(total - paidSoFar);

	// ---- billing address -------------------------------------------------

	function addressText(address: BillingAddress) {
		return [address.organisation, address.address].filter((part) => part.trim()).join('\n');
	}

	function applyAddress(id: number | null) {
		billingAddressId = id;
		const address = addresses.find((a) => a.id === id);
		if (address) billToAddress = addressText(address);
	}

	function onclient() {
		if (addressTouched) return;
		const known = clients.find((c) => c.client.toLowerCase() === billToName.trim().toLowerCase());
		if (known?.billingAddressId) applyAddress(known.billingAddressId);
	}

	// ---- jobs --------------------------------------------------------------

	const linkedJobs = $derived(
		bookingIds.map((id) => jobs.find((job) => job.id === id)).filter((job) => !!job)
	);
	const availableJobs = $derived(
		jobs.filter((job) => job.status !== 'cancelled' && !bookingIds.includes(job.id))
	);
	const totalHours = $derived(
		Math.round(
			linkedJobs.reduce((sum, job) => sum + (jobHours(job.startsAt, job.endsAt) ?? 0), 0) * 100
		) / 100
	);
	const hoursFromJobs = $derived(
		fillHours && !hoursTouched && items.length === 1 && totalHours > 0
	);

	/** Filling a new invoice from its jobs; existing invoices are only re-linked. */
	function fillFromJobs() {
		if (mode === 'edit') return;
		const [first] = linkedJobs;
		if (first && linkedJobs.length === 1) {
			billToName = first.client || first.title;
			if (first.billingAddressId) applyAddress(first.billingAddressId);
		}
		if (hoursFromJobs) items[0].quantity = String(totalHours);
	}

	function addJob(value: string) {
		const id = Number(value);
		if (!id) return;
		bookingIds.push(id);
		fillFromJobs();
	}

	function removeJob(id: number) {
		bookingIds = bookingIds.filter((other) => other !== id);
		fillFromJobs();
	}

	// ---- items -------------------------------------------------------------

	function addItem() {
		items.push({
			key: key++,
			description: settings.itemDescription,
			quantity: '1',
			rate: moneyInput(settings.hourlyRate)
		});
	}

	function removeItem(itemKey: number) {
		items = items.filter((item) => item.key !== itemKey);
	}

	function setDiscountKind(kind: typeof discountKind) {
		if (kind === discountKind) return;
		discountKind = kind;
		discountValue = '';
	}

	function resetSender() {
		sender = { ...settings.sender };
		paymentDetails = settings.paymentDetails;
		feedback.toast('Filled in from your invoice settings', 'info');
	}

	// ---- live preview ------------------------------------------------------
	// Two frames: the next preview loads in the hidden one and is swapped in when ready, so the
	// visible PDF never flashes blank while you type.

	let frames = $state<[string | null, string | null]>([null, null]);
	let active = $state(0);
	let previewing = $state(false);
	let previewError = $state<string | null>(null);
	let sequence = 0;

	async function refresh(body: string) {
		const n = ++sequence;
		previewing = true;
		try {
			const response = await fetch('/admin/api/invoices/preview', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body
			});
			const data = await response.json().catch(() => ({}));
			if (n !== sequence) return;
			if (!response.ok) {
				previewError = data?.message ?? 'The preview could not be drawn.';
				previewing = false;
				return;
			}
			previewError = null;
			const next = active === 0 ? 1 : 0;
			frames[next] = `${data.url}#toolbar=0&navpanes=0&view=FitH`;
		} catch {
			if (n === sequence) {
				previewError = 'The preview could not be drawn.';
				previewing = false;
			}
		}
	}

	function onframeload(index: number) {
		if (index !== active && frames[index]) {
			active = index;
			previewing = false;
		}
	}

	let timer: ReturnType<typeof setTimeout> | undefined;
	$effect(() => {
		const body = json;
		if (imported) return;
		const first = untrack(() => !frames[0] && !frames[1]);
		clearTimeout(timer);
		timer = setTimeout(() => refresh(body), first ? 0 : 450);
	});
	onDestroy(() => clearTimeout(timer));

	// ---- saving --------------------------------------------------------------

	/** In create mode, `asDraft` saves it without sending; the invoice's page issues it later. */
	export async function save(asDraft = false): Promise<boolean> {
		saving = asDraft ? 'draft' : 'invoice';
		try {
			if (mode === 'create') {
				const result = await api<{ id: number; number: string }>('/admin/api/invoices', {
					...payload,
					draft: asDraft
				});
				savedJson = json;
				feedback.toast(
					asDraft ? `Draft ${result.number} saved` : `Invoice ${result.number} created`
				);
				await goto(`/admin/invoices/${result.id}`);
			} else {
				await api(`/admin/api/invoices/${invoiceId}`, { action: 'save', invoice: payload });
				savedJson = json;
				feedback.toast('Invoice saved');
				onsaved?.();
			}
			return true;
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
			return false;
		} finally {
			saving = null;
		}
	}

	export function isDirty() {
		return dirty;
	}

	// A line item: description, quantity, rate, amount and remove; the description gets its own row
	// on phones.
	const itemRow =
		'grid grid-cols-[minmax(0,1fr)_64px_104px_84px_34px] items-center gap-2 max-[560px]:grid-cols-[64px_minmax(0,1fr)_84px_34px]';
</script>

<div
	class={[
		'grid items-start gap-6',
		imported
			? 'min-[1240px]:grid-cols-[minmax(0,640px)]'
			: 'min-[1240px]:grid-cols-[minmax(0,640px)_minmax(380px,1fr)]'
	]}
>
	<div class="grid min-w-0 gap-6">
		<Card.Root tag="section">
			<Card.Header>
				<h2>Bill to</h2>
			</Card.Header>
			<!-- With Jobs off, any links the invoice has are kept as they are, unseen. -->
			{#if linkJobs}
				<Field.Field>
					<Field.Label for="job">
						Jobs <span class="ml-[0.3rem] tracking-normal text-subtle normal-case">optional</span>
					</Field.Label>
					{#if linkedJobs.length}
						<ul class="m-0 list-none rounded-md border p-0">
							{#each linkedJobs as job (job.id)}
								{@const when = formatJobDate(job.startsAt)}
								<li
									class="flex items-center justify-between gap-3 py-[0.35rem] pr-[0.35rem] pl-[0.85rem] text-[0.95rem] not-first:border-t"
								>
									<span class="min-w-0 wrap-anywhere">
										{job.title}{when.day ? ` — ${when.day}` : ''}
									</span>
									<Button
										type="button"
										onclick={() => removeJob(job.id)}
										aria-label="Remove {job.title}"
										title="Remove"
										variant="ghostDestructive"
										size="icon"
									>
										<X size={15} strokeWidth={1.5} />
									</Button>
								</li>
							{/each}
						</ul>
					{/if}
					<SearchSelect
						id="job"
						label="Link a job"
						placeholder={linkedJobs.length ? 'Add another job…' : 'Search jobs to link…'}
						options={availableJobs.map((job) => ({
							value: String(job.id),
							label: job.title,
							detail: [formatJobDate(job.startsAt).day, job.client].filter(Boolean).join(' · ')
						}))}
						onselect={addJob}
					/>
					{#if linkedJobs.length > 1}
						<Field.Description>Split evenly between these jobs.</Field.Description>
					{/if}
				</Field.Field>
			{/if}
			<Field.Field>
				<Field.Label for="bill-name">Client</Field.Label>
				<Input
					id="bill-name"
					bind:value={billToName}
					oninput={onclient}
					list="invoice-clients"
					autocomplete="off"
					placeholder="Contemporary Choir"
				/>
				<datalist id="invoice-clients">
					{#each clients as item (item.client)}<option value={item.client}></option>{/each}
				</datalist>
			</Field.Field>
			<Field.Field>
				<span class="label">Address</span>
				<div class="flex flex-wrap gap-[0.4rem]" role="radiogroup" aria-label="Saved address">
					{#each addresses as address (address.id)}
						<Chip
							type="button"
							role="radio"
							aria-checked={billingAddressId === address.id}
							title={address.organisation}
							onclick={() => {
								addressTouched = true;
								applyAddress(address.id);
							}}
							active={billingAddressId === address.id}
						>
							{address.label}
						</Chip>
					{/each}
					<Chip
						type="button"
						role="radio"
						aria-checked={billingAddressId === null}
						onclick={() => {
							addressTouched = true;
							billingAddressId = null;
						}}
						active={billingAddressId === null}
					>
						Other
					</Chip>
				</div>
				<Textarea
					rows={5}
					bind:value={billToAddress}
					oninput={() => (addressTouched = true)}
					aria-label="Bill-to address"
					placeholder="Organisation&#10;Street&#10;Town&#10;Postcode"
					class="min-h-[84px]"
				/>
			</Field.Field>
		</Card.Root>

		<Card.Root tag="section">
			<Card.Header>
				<h2>Details</h2>
			</Card.Header>
			<div class="grid gap-5 min-[720px]:grid-cols-[1fr_1fr]">
				<Field.Field>
					<Field.Label for="issue">Date</Field.Label>
					<Input id="issue" type="date" bind:value={issueDate} required />
				</Field.Field>
				<Field.Field>
					<Field.Label for="due">
						Due date <span class="ml-[0.3rem] tracking-normal text-subtle normal-case">
							optional
						</span>
					</Field.Label>
					<Input id="due" type="date" bind:value={dueDate} />
				</Field.Field>
			</div>

			<Field.Field>
				<span class="label">Items</span>
				<div class="grid gap-2">
					<div
						class="{itemRow} max-[560px]:hidden [&>span]:text-[0.6875rem] [&>span]:font-medium [&>span]:tracking-[0.14em] [&>span]:text-subtle [&>span]:uppercase"
						aria-hidden="true"
					>
						<span>Description</span><span>Qty</span><span>Rate</span><span class="text-right">
							Amount
						</span><span></span>
					</div>
					{#each items as item, i (item.key)}
						<div class={itemRow}>
							<Input
								bind:value={item.description}
								aria-label="Item {i + 1} description"
								class="max-[560px]:col-span-full"
							/>
							<Input
								bind:value={item.quantity}
								oninput={() => (hoursTouched = true)}
								inputmode="decimal"
								aria-label="Item {i + 1} quantity"
							/>
							<MoneyInput
								bind:value={item.rate}
								inputmode="decimal"
								aria-label="Item {i + 1} rate"
							/>
							<span class="text-right text-[0.9rem] tabular-nums">
								{formatMoney(
									lineAmount({
										quantity: Number(item.quantity) || 0,
										rate: parseMoney(item.rate) ?? 0
									})
								)}
							</span>
							<Button
								type="button"
								onclick={() => removeItem(item.key)}
								disabled={items.length === 1}
								aria-label="Remove item {i + 1}"
								title="Remove"
								variant="ghostDestructive"
								size="icon"
							>
								<X size={15} strokeWidth={1.5} />
							</Button>
						</div>
					{/each}
				</div>
				<div class="mt-2 flex items-center justify-between gap-4">
					<Button type="button" onclick={addItem} variant="link">
						<Plus size={13} /> Add item
					</Button>
				</div>
			</Field.Field>

			<Field.Field>
				<span class="label">
					Discount <span class="ml-[0.3rem] tracking-normal text-subtle normal-case">optional</span>
				</span>
				<div class="flex flex-wrap items-center gap-3">
					<div class="flex flex-wrap gap-[0.4rem]" role="radiogroup" aria-label="Discount">
						{#each [['none', 'None'], ['percent', 'Percentage'], ['amount', 'Fixed Amount']] as const as [kind, label] (kind)}
							<Chip
								type="button"
								role="radio"
								aria-checked={discountKind === kind}
								onclick={() => setDiscountKind(kind)}
								active={discountKind === kind}
							>
								{label}
							</Chip>
						{/each}
					</div>
					{#if discountKind === 'percent'}
						<div
							class="relative w-28 after:pointer-events-none after:absolute after:top-1/2 after:right-[0.85rem] after:-translate-y-1/2 after:text-[0.95rem] after:text-subtle after:content-['%'] [&_input]:pr-[1.9rem]"
						>
							<Input
								bind:value={discountValue}
								inputmode="decimal"
								placeholder="10"
								aria-label="Discount percentage"
							/>
						</div>
					{:else if discountKind === 'amount'}
						<MoneyInput
							class="w-28"
							bind:value={discountValue}
							inputmode="decimal"
							placeholder="0.00"
							aria-label="Discount amount"
						/>
					{/if}
				</div>
			</Field.Field>

			<div class="mb-4 grid justify-items-end gap-[0.35rem]">
				{#if discount}
					<p class="m-0 flex items-baseline gap-3 text-[0.9rem] text-muted-foreground tabular-nums">
						<span class="label">Subtotal</span>
						<span>{formatMoney(subtotal)}</span>
					</p>
					<p class="m-0 flex items-baseline gap-3 text-[0.9rem] text-muted-foreground tabular-nums">
						<span class="label">
							Discount{payload.discount?.kind === 'percent'
								? ` (${formatPercent(payload.discount.value)})`
								: ''}
						</span>
						<span>−{formatMoney(discount)}</span>
					</p>
				{/if}
				<p class="flex items-baseline gap-3 font-serif text-[1.5rem] lining-nums">
					<span class="label">Total</span>
					{formatMoney(total)}
				</p>
			</div>

			<Field.Field>
				<Field.Label for="notes">
					Notes <span class="ml-[0.3rem] tracking-normal text-subtle normal-case">optional</span>
				</Field.Label>
				<Textarea id="notes" rows={2} bind:value={notes} class="min-h-[84px]" />
			</Field.Field>
		</Card.Root>

		{#if !imported}
			<Card.Root tag="section">
				<Card.Header class="flex items-start justify-between gap-4">
					<h2>Your details</h2>
					<Button type="button" onclick={resetSender} variant="link">
						<RotateCcw size={13} /> Use defaults
					</Button>
				</Card.Header>
				<div class="grid gap-5 min-[720px]:grid-cols-[1fr_1fr]">
					<Field.Field>
						<Field.Label for="s-name">Name</Field.Label>
						<Input id="s-name" bind:value={sender.name} />
					</Field.Field>
					<Field.Field>
						<Field.Label for="s-email">Email</Field.Label>
						<Input id="s-email" type="email" bind:value={sender.email} />
					</Field.Field>
				</div>
				<div class="grid gap-5 min-[720px]:grid-cols-[1fr_1fr]">
					<Field.Field>
						<Field.Label for="s-address">Address</Field.Label>
						<Textarea id="s-address" rows={3} bind:value={sender.address} class="min-h-[84px]" />
					</Field.Field>
					<Field.Field>
						<Field.Label for="s-phone">Phone</Field.Label>
						<Input id="s-phone" type="tel" bind:value={sender.phone} />
					</Field.Field>
				</div>
				<Field.Field>
					<Field.Label for="payment">Payment information</Field.Label>
					<Textarea
						id="payment"
						rows={3}
						bind:value={paymentDetails}
						placeholder="Name: …&#10;Account number: …&#10;Sort code: …"
						class="min-h-[84px]"
					/>
				</Field.Field>
			</Card.Root>
		{/if}

		<Card.Root tag="section">
			<Card.Header>
				<h2>{imported ? 'Payment' : 'Style & payment'}</h2>
			</Card.Header>
			{#if !imported}
				<Field.Field>
					<span class="label">Style</span>
					<ThemePicker {themes} name="invoice-style" bind:value={style} scheme="light" compact />
				</Field.Field>
			{/if}
			{#if draft}
				<p class="hint">Issue the invoice before marking it paid.</p>
			{:else}
				<div class="grid gap-4">
					<div class="flex flex-wrap items-center justify-between gap-4">
						<Toggle label="Paid" bind:checked={paid} />
						{#if paid}
							<Input type="date" bind:value={paidAt} aria-label="Date paid" class="w-auto" />
						{/if}
					</div>
					{#if paid}
						<Field.Field>
							<Field.Label for="paid-amount">Amount paid</Field.Label>
							<MoneyInput
								id="paid-amount"
								bind:value={paidAmountText}
								oninput={() => (amountTouched = true)}
								inputmode="decimal"
								class="max-w-[220px]"
							/>
							<Field.Description>
								The whole {formatMoney(total)} if it’s paid in full, or part of it.
								{#if stillOwed > 0}
									{formatMoney(stillOwed)} will stay outstanding.
								{/if}
							</Field.Description>
						</Field.Field>
					{/if}
				</div>
			{/if}
		</Card.Root>

		<div
			class="sticky bottom-0 flex items-center justify-end gap-4 bg-linear-to-t from-background from-70% to-transparent py-4"
		>
			{#if dirty && mode === 'edit'}<span class="text-[0.8rem] text-warning">
					Unsaved changes
				</span>{/if}
			{#if mode === 'create'}
				<Button disabled={!!saving} onclick={() => save(true)} variant="secondary">
					{#if saving === 'draft'}<span class="spinner"></span>{/if}
					Save Draft
				</Button>
			{/if}
			<Button
				disabled={!!saving || (mode === 'edit' && !dirty)}
				onclick={() => save()}
				variant="default"
			>
				{#if saving === 'invoice'}<span class="spinner"></span>{/if}
				{mode === 'create' ? 'Create Invoice' : 'Save Changes'}
			</Button>
		</div>
	</div>

	{#if !imported}
		<aside class="min-[1240px]:sticky min-[1240px]:top-6" aria-label="Preview">
			<div class="mb-3 flex items-center gap-[0.6rem]">
				<span class="eyebrow">Preview</span>
				{#if previewing}<span class="spinner subtle"></span>{/if}
			</div>
			<div
				class="relative aspect-[210/297] max-h-[calc(100svh-6rem)] w-full rounded-md border bg-placeholder min-[1240px]:max-w-[calc((100svh-6rem)*210/297)]"
			>
				{#each frames as src, index (index)}
					{#if src}
						<iframe
							title="Invoice preview"
							{src}
							class={[
								'absolute inset-0 size-full border-0 transition-opacity duration-200 ease-editorial',
								index === active ? 'opacity-100' : 'pointer-events-none opacity-0'
							]}
							onload={() => onframeload(index)}
							inert={index !== active}
						></iframe>
					{/if}
				{/each}
				{#if previewError}<p
						class="absolute inset-x-4 bottom-4 border border-destructive bg-destructive-soft px-4 py-3 text-[0.85rem] text-destructive"
					>
						{previewError}
					</p>{/if}
			</div>
		</aside>
	{/if}
</div>
