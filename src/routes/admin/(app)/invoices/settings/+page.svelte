<script lang="ts">
	import BackLink from '#lib/components/admin/BackLink.svelte';
	import { untrack } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import Plus from '@lucide/svelte/icons/plus';
	import ThemePicker from '#lib/components/admin/ThemePicker.svelte';
	import Toggle from '#lib/components/admin/Toggle.svelte';
	import { feedback } from '#lib/components/admin/feedback.svelte.js';
	import type { PageProps } from './$types';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';

	let { data }: PageProps = $props();

	const initial = untrack(() => data.current);
	let style = $state(initial.style);
	let dueOnShootDate = $state(initial.dueOnShootDate);
	let saving = $state(false);
	let adding = $state(false);

	const messages: Record<string, string> = {
		settings: 'Invoice settings saved',
		address: 'Address saved',
		'address-added': 'Address added',
		'address-deleted': 'Address deleted'
	};

	const submit: SubmitFunction = ({ formElement, action }) => {
		const isSettings = action.search.includes('save');
		if (isSettings) saving = true;
		return async ({ result, update }) => {
			await update({ reset: action.search.includes('addAddress') });
			saving = false;
			if (result.type === 'success') {
				feedback.toast(messages[String(result.data?.saved)] ?? 'Saved');
				if (action.search.includes('addAddress')) {
					adding = false;
					formElement.reset();
				}
			} else if (result.type === 'failure') {
				feedback.toast(String(result.data?.error ?? 'Please check the form'), 'error');
			} else if (result.type === 'error') {
				feedback.toast('Something went wrong', 'error');
			}
		};
	};

	/** Address forms: “Delete” asks first. */
	const addressSubmit: SubmitFunction = async (input) => {
		if (input.action.search.includes('deleteAddress')) {
			const label = String(input.formData.get('label') || 'this address');
			const ok = await feedback.confirm({
				title: `Delete “${label}”?`,
				message:
					'Existing invoices keep their copy of the address. Jobs using it will switch to “Other”.',
				confirmLabel: 'Delete address',
				danger: true
			});
			if (!ok) {
				input.cancel();
				return;
			}
		}
		return submit(input);
	};
</script>

<svelte:head>
	<title>Invoice settings — {data.settings.siteTitle}</title>
</svelte:head>

<BackLink list="invoices" label="Invoices" />

<header class="head">
	<p class="eyebrow">Invoices</p>
	<h1>Invoice settings</h1>
	<p class="muted">
		Defaults for new invoices. Each invoice keeps its own copy, so changes here never alter invoices
		you’ve already made.
	</p>
</header>

<div class="page">
	<form method="POST" action="?/save" class="stack" use:enhance={submit}>
		<Card.Root id="details" tag="section">
			<Card.Header>
				<h2>Your details</h2>
				<p class="hint">Printed at the top of every invoice.</p>
			</Card.Header>
			<div class="ui-grid-2">
				<Field.Field>
					<Field.Label for="senderName">Name</Field.Label>
					<Input id="senderName" name="senderName" value={initial.sender.name} />
				</Field.Field>
				<Field.Field>
					<Field.Label for="senderEmail">Email</Field.Label>
					<Input id="senderEmail" type="email" name="senderEmail" value={initial.sender.email} />
				</Field.Field>
			</div>
			<div class="ui-grid-2">
				<Field.Field>
					<Field.Label for="senderAddress">Address</Field.Label>
					<Textarea
						id="senderAddress"
						name="senderAddress"
						rows={3}
						value={initial.sender.address}
						class="min-h-[84px]"
					/>
				</Field.Field>
				<Field.Field>
					<Field.Label for="senderPhone">Phone</Field.Label>
					<Input id="senderPhone" type="tel" name="senderPhone" value={initial.sender.phone} />
				</Field.Field>
			</div>
			<Field.Field>
				<Field.Label for="paymentDetails">Payment information</Field.Label>
				<Textarea
					id="paymentDetails"
					name="paymentDetails"
					rows={3}
					placeholder="Name: …&#10;Account number: …&#10;Sort code: …"
					value={initial.paymentDetails}
					class="min-h-[84px]"
				/>
			</Field.Field>
		</Card.Root>

		<Card.Root id="defaults" tag="section">
			<Card.Header>
				<h2>Defaults</h2>
			</Card.Header>
			<div class="ui-grid-2">
				<Field.Field>
					<Field.Label for="itemDescription">Line item</Field.Label>
					<Input id="itemDescription" name="itemDescription" value={initial.itemDescription} />
				</Field.Field>
				<Field.Field>
					<Field.Label for="hourlyRate">Hourly rate</Field.Label>
					<div class="ui-money-input">
						<Input id="hourlyRate" name="hourlyRate" value={data.rate} inputmode="decimal" />
					</div>
					<Field.Description>Also the starting rate for new jobs.</Field.Description>
				</Field.Field>
			</div>
			<Field.Field>
				<Field.Label for="notes">Notes</Field.Label>
				<Textarea id="notes" name="notes" rows={2} value={initial.notes} class="min-h-[84px]" />
			</Field.Field>
			<div class="ui-grid-2 terms">
				<Field.Field>
					<Field.Label for="paymentTermsDays">Payment terms</Field.Label>
					<div class="ui-inline">
						<Input
							id="paymentTermsDays"
							name="paymentTermsDays"
							type="number"
							min="0"
							max="365"
							value={initial.paymentTermsDays}
							class="days"
						/>
						<span class="muted">days after the invoice date</span>
					</div>
				</Field.Field>
				<Toggle
					name="dueOnShootDate"
					label="Due on the shoot date"
					description="When the job is still ahead, make the invoice due on the day you shoot it."
					bind:checked={dueOnShootDate}
				/>
			</div>
			<Field.Field>
				<span class="label">Style</span>
				<ThemePicker themes={data.themes} name="style" bind:value={style} scheme="light" compact />
				<Field.Description>
					Independent of the site theme, and can be changed on each invoice. Invoices use the
					theme’s light side, in the site’s fonts; themes are made under Appearance.
				</Field.Description>
			</Field.Field>
		</Card.Root>

		<div class="submit">
			<Button type="submit" disabled={saving} variant="default">
				{#if saving}<span class="spinner"></span>{/if} Save Settings
			</Button>
		</div>
	</form>

	<Card.Root id="addresses" tag="section">
		<Card.Header>
			<h2>Saved addresses</h2>
			<p class="hint">
				Save the addresses of clients you bill often, then pick one when you bill them. The short
				name is what you click; the organisation and address are printed under the client’s name.
			</p>
		</Card.Header>

		{#each data.addresses as address (address.id)}
			<form method="POST" action="?/updateAddress" class="address" use:enhance={addressSubmit}>
				<input type="hidden" name="id" value={address.id} />
				<div class="address-grid">
					<Field.Field>
						<Field.Label for="label-{address.id}">Short name</Field.Label>
						<Input id="label-{address.id}" name="label" value={address.label} required />
					</Field.Field>
					<Field.Field>
						<Field.Label for="org-{address.id}">Organisation</Field.Label>
						<Input
							id="org-{address.id}"
							name="organisation"
							value={address.organisation}
							required
						/>
					</Field.Field>
				</div>
				<Field.Field>
					<Field.Label for="addr-{address.id}">Address</Field.Label>
					<Textarea
						id="addr-{address.id}"
						name="address"
						rows={4}
						value={address.address}
						class="min-h-[84px]"
					/>
				</Field.Field>
				<div class="address-actions">
					<Button
						type="submit"
						formaction="?/deleteAddress"
						formnovalidate
						variant="destructive"
						size="sm"
					>
						Delete
					</Button>
					<Button type="submit" variant="secondary" size="sm">Save address</Button>
				</div>
			</form>
		{/each}

		{#if adding}
			<form method="POST" action="?/addAddress" class="address" use:enhance={submit}>
				<div class="address-grid">
					<Field.Field>
						<Field.Label for="label-new">Short name</Field.Label>
						<Input id="label-new" name="label" placeholder="Acme" required />
					</Field.Field>
					<Field.Field>
						<Field.Label for="org-new">Organisation</Field.Label>
						<Input id="org-new" name="organisation" required />
					</Field.Field>
				</div>
				<Field.Field>
					<Field.Label for="addr-new">Address</Field.Label>
					<Textarea id="addr-new" name="address" rows={4} class="min-h-[84px]" />
				</Field.Field>
				<div class="address-actions">
					<Button type="button" onclick={() => (adding = false)} variant="secondary" size="sm">
						Cancel
					</Button>
					<Button type="submit" variant="default" size="sm">Add address</Button>
				</div>
			</form>
		{:else}
			<div>
				<Button type="submit" onclick={() => (adding = true)} variant="secondary" size="sm">
					<Plus size={13} /> Add address
				</Button>
			</div>
		{/if}
	</Card.Root>
</div>

<style>
	.head {
		margin: 1.5rem 0 2rem;
		max-width: 760px;
	}

	h1 {
		font-size: clamp(2.2rem, 4vw, 3rem);
		margin: 0.5rem 0 0.75rem;
	}

	.page {
		display: grid;
		gap: 1.5rem;
		max-width: 860px;
	}

	.stack {
		display: grid;
		gap: 1.5rem;
	}

	.terms {
		align-items: end;
	}

	.days {
		width: 90px;
	}

	.submit {
		position: sticky;
		bottom: 0;
		display: flex;
		justify-content: flex-end;
		padding-block: 1rem;
		background: linear-gradient(to top, var(--bg) 70%, transparent);
	}

	.address {
		display: grid;
		gap: 1rem;
		padding-bottom: 1.4rem;
		border-bottom: 1px solid var(--border);
	}

	.address-grid {
		display: grid;
		gap: 1rem;
	}

	@media (min-width: 640px) {
		.address-grid {
			grid-template-columns: 160px minmax(0, 1fr);
		}
	}

	.address-actions {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
	}
</style>
