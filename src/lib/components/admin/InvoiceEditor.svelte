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
	import { formatJobDate, jobHours, lastShootDay, todayIso } from '#lib/utils.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Chip } from '#lib/components/ui/chip/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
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
		items: items.map((item) => ({
			description: item.description,
			quantity: Number(item.quantity) || 0,
			rate: parseMoney(item.rate) ?? 0
		})),
		discount:
			discountKind === 'none'
				? null
				: {
						kind: discountKind,
						value:
							discountKind === 'amount'
								? (parseMoney(discountValue) ?? 0)
								: Number(discountValue.replace('%', '').trim()) || 0
					},
		style,
		paidAt: paid ? paidAt || todayIso() : null
	});
	const json = $derived(JSON.stringify(payload));
	let savedJson = $state(untrack(() => (mode === 'edit' ? json : '')));
	const dirty = $derived(json !== savedJson);
	const subtotal = $derived(itemsTotal(payload.items));
	const discount = $derived(discountAmount(subtotal, payload.discount));
	const total = $derived(subtotal - discount);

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
		const shootDay = lastShootDay(linkedJobs);
		if (settings.dueOnShootDate && shootDay && shootDay >= issueDate) dueDate = shootDay;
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
</script>

<div class="editor" class:single={imported}>
	<div class="form">
		<Card.Root tag="section">
			<Card.Header>
				<h2>Bill to</h2>
			</Card.Header>
			<Field.Field>
				<Field.Label for="job">Jobs <span class="ui-optional">optional</span></Field.Label>
				{#if linkedJobs.length}
					<ul class="linked">
						{#each linkedJobs as job (job.id)}
							{@const when = formatJobDate(job.startsAt)}
							<li>
								<span>{job.title}{when.day ? ` — ${when.day}` : ''}</span>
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
				<Field.Description>
					{#if mode === 'create'}Choosing a job fills in the client, address, due date and hours.{/if}
					With more than one job, the amount is split evenly between them.
				</Field.Description>
			</Field.Field>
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
				<div class="ui-chips" role="radiogroup" aria-label="Saved address">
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
			<div class="ui-grid-2">
				<Field.Field>
					<Field.Label for="issue">Date</Field.Label>
					<Input id="issue" type="date" bind:value={issueDate} required />
				</Field.Field>
				<Field.Field>
					<Field.Label for="due">Due date <span class="ui-optional">optional</span></Field.Label>
					<Input id="due" type="date" bind:value={dueDate} />
				</Field.Field>
			</div>
			{#if draft}
				<p class="hint dates-hint">
					When you issue this draft, it’s dated that day and these dates are worked out again.
				</p>
			{/if}

			<Field.Field>
				<span class="label">Items</span>
				<div class="items">
					<div class="item item-head" aria-hidden="true">
						<span>Description</span><span>Qty</span><span>Rate</span><span class="amount">
							Amount
						</span><span></span>
					</div>
					{#each items as item, i (item.key)}
						<div class="item">
							<Input
								bind:value={item.description}
								aria-label="Item {i + 1} description"
								class="desc"
							/>
							<Input
								bind:value={item.quantity}
								oninput={() => (hoursTouched = true)}
								inputmode="decimal"
								aria-label="Item {i + 1} quantity"
							/>
							<div class="ui-money-input">
								<Input bind:value={item.rate} inputmode="decimal" aria-label="Item {i + 1} rate" />
							</div>
							<span class="amount">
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
				{#if hoursFromJobs}
					<Field.Description>
						Hours are worked out from the start and end times of the jobs.
					</Field.Description>
				{/if}
				<div class="items-foot">
					<Button type="button" onclick={addItem} variant="link">
						<Plus size={13} /> Add item
					</Button>
				</div>
			</Field.Field>

			<Field.Field>
				<span class="label">Discount <span class="ui-optional">optional</span></span>
				<div class="discount">
					<div class="ui-chips" role="radiogroup" aria-label="Discount">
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
						<div class="percent-input">
							<Input
								bind:value={discountValue}
								inputmode="decimal"
								placeholder="10"
								aria-label="Discount percentage"
							/>
						</div>
					{:else if discountKind === 'amount'}
						<div class="ui-money-input discount-amount">
							<Input
								bind:value={discountValue}
								inputmode="decimal"
								placeholder="0.00"
								aria-label="Discount amount"
							/>
						</div>
					{/if}
				</div>
			</Field.Field>

			<div class="totals">
				{#if discount}
					<p class="subline">
						<span class="label">Subtotal</span>
						<span>{formatMoney(subtotal)}</span>
					</p>
					<p class="subline">
						<span class="label">
							Discount{payload.discount?.kind === 'percent'
								? ` (${formatPercent(payload.discount.value)})`
								: ''}
						</span>
						<span>−{formatMoney(discount)}</span>
					</p>
				{/if}
				<p class="total"><span class="label">Total</span> {formatMoney(total)}</p>
			</div>

			<Field.Field>
				<Field.Label for="notes">Notes <span class="ui-optional">optional</span></Field.Label>
				<Textarea id="notes" rows={2} bind:value={notes} class="min-h-[84px]" />
			</Field.Field>
		</Card.Root>

		{#if !imported}
			<Card.Root tag="section">
				<Card.Header class="head-row">
					<div>
						<h2>Your details</h2>
						<p class="hint">
							Saved on this invoice, so changing your defaults later won’t alter it.
						</p>
					</div>
					<Button type="button" onclick={resetSender} variant="link">
						<RotateCcw size={13} /> Use defaults
					</Button>
				</Card.Header>
				<div class="ui-grid-2">
					<Field.Field>
						<Field.Label for="s-name">Name</Field.Label>
						<Input id="s-name" bind:value={sender.name} />
					</Field.Field>
					<Field.Field>
						<Field.Label for="s-email">Email</Field.Label>
						<Input id="s-email" type="email" bind:value={sender.email} />
					</Field.Field>
				</div>
				<div class="ui-grid-2">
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
				<div class="paid">
					<Toggle
						label="Paid"
						description={imported
							? 'When it was paid, if you know.'
							: 'Shows a paid stamp and a balance of £0.00.'}
						bind:checked={paid}
					/>
					{#if paid}
						<Input type="date" bind:value={paidAt} aria-label="Date paid" class="paid-date" />
					{/if}
				</div>
			{/if}
		</Card.Root>

		<div class="submit">
			{#if dirty && mode === 'edit'}<span class="unsaved">Unsaved changes</span>{/if}
			{#if mode === 'create'}
				<Button type="submit" disabled={!!saving} onclick={() => save(true)} variant="secondary">
					{#if saving === 'draft'}<span class="spinner"></span>{/if}
					Save Draft
				</Button>
			{/if}
			<Button
				type="submit"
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
		<aside class="preview" aria-label="Preview">
			<div class="preview-head">
				<span class="eyebrow">Preview</span>
				{#if previewing}<span class="spinner subtle"></span>{/if}
			</div>
			<div class="sheet">
				{#each frames as src, index (index)}
					{#if src}
						<iframe
							title="Invoice preview"
							{src}
							class:shown={index === active}
							onload={() => onframeload(index)}
							inert={index !== active}
						></iframe>
					{/if}
				{/each}
				{#if previewError}<p class="preview-error">{previewError}</p>{/if}
			</div>
		</aside>
	{/if}
</div>

<style>
	.editor {
		display: grid;
		gap: 1.5rem;
		align-items: start;
	}

	@media (min-width: 1240px) {
		.editor {
			grid-template-columns: minmax(0, 640px) minmax(380px, 1fr);
		}

		.editor.single {
			grid-template-columns: minmax(0, 640px);
		}

		.preview {
			position: sticky;
			top: 1.5rem;
		}
	}

	.form {
		display: grid;
		gap: 1.5rem;
		min-width: 0;
	}

	.linked {
		list-style: none;
		margin: 0;
		padding: 0;
		border: 1px solid var(--border);
		border-radius: var(--radius);
	}

	.linked li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		padding: 0.35rem 0.35rem 0.35rem 0.85rem;
		font-size: 0.95rem;
	}

	.linked li + li {
		border-top: 1px solid var(--border);
	}

	.linked span {
		min-width: 0;
		overflow-wrap: anywhere;
	}

	.head-row {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1rem;
	}

	.items {
		display: grid;
		gap: 0.5rem;
	}

	.item {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 64px 104px 84px 34px;
		gap: 0.5rem;
		align-items: center;
	}

	.item-head span {
		font-size: 0.6875rem;
		font-weight: 500;
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: var(--text-subtle);
	}

	.amount {
		text-align: right;
		font-variant-numeric: tabular-nums;
		font-size: 0.9rem;
	}

	@media (max-width: 560px) {
		.item {
			grid-template-columns: 64px minmax(0, 1fr) 84px 34px;
		}

		.item .desc {
			grid-column: 1 / -1;
		}

		.item-head {
			display: none;
		}
	}

	.items-foot {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		margin-top: 0.5rem;
	}

	.discount {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem;
	}

	.percent-input,
	.discount-amount {
		width: 112px;
	}

	.percent-input {
		position: relative;
	}

	.percent-input::after {
		content: '%';
		position: absolute;
		right: 0.85rem;
		top: 50%;
		transform: translateY(-50%);
		color: var(--text-subtle);
		font-size: 0.95rem;
		pointer-events: none;
	}

	.percent-input .input {
		padding-right: 1.9rem;
	}

	.totals {
		display: grid;
		justify-items: end;
		gap: 0.35rem;
		margin-bottom: 1rem;
	}

	.subline {
		display: flex;
		align-items: baseline;
		gap: 0.75rem;
		margin: 0;
		font-size: 0.9rem;
		font-variant-numeric: tabular-nums;
		color: var(--text-muted);
	}

	.total {
		display: flex;
		align-items: baseline;
		gap: 0.75rem;
		font-family: var(--font-serif);
		font-size: 1.5rem;
		font-variant-numeric: lining-nums;
	}

	.paid {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
	}

	.paid-date {
		width: auto;
	}

	.dates-hint {
		margin-top: -0.5rem;
	}

	.submit {
		position: sticky;
		bottom: 0;
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 1rem;
		padding-block: 1rem;
		background: linear-gradient(to top, var(--bg) 70%, transparent);
	}

	.unsaved {
		font-size: 0.8rem;
		color: var(--warning);
	}

	.preview-head {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		margin-bottom: 0.75rem;
	}

	.sheet {
		position: relative;
		aspect-ratio: 210 / 297;
		width: 100%;
		max-height: calc(100svh - 6rem);
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--placeholder);
	}

	@media (min-width: 1240px) {
		.sheet {
			max-width: calc((100svh - 6rem) * 210 / 297);
		}
	}

	iframe {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		border: 0;
		opacity: 0;
		pointer-events: none;
		transition: opacity 0.2s var(--ease);
	}

	iframe.shown {
		opacity: 1;
		pointer-events: auto;
	}

	.preview-error {
		position: absolute;
		inset: auto 1rem 1rem;
		padding: 0.75rem 1rem;
		background: var(--danger-soft);
		border: 1px solid var(--danger);
		color: var(--danger);
		font-size: 0.85rem;
	}
</style>
