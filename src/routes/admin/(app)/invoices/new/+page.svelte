<script lang="ts">
	import BackLink from '#lib/components/admin/BackLink.svelte';
	import InvoiceEditor from '#lib/components/admin/InvoiceEditor.svelte';
	import type { PageProps } from './$types';
	import * as Alert from '#lib/components/ui/alert/index.js';

	let { data }: PageProps = $props();
	const missingDetails = $derived(!data.invoiceSettings.sender.name);
</script>

<svelte:head>
	<title>New invoice — {data.settings.siteTitle}</title>
</svelte:head>

<BackLink list="invoices" label="Invoices" />

<header class="mt-6 mb-9 flex flex-wrap items-end justify-between gap-4">
	<div>
		<p class="eyebrow">No. {data.initial.number}</p>
		<h1 class="mt-2 text-page-title">New invoice</h1>
	</div>
</header>

{#if missingDetails}
	<Alert.Root class="mb-6 max-w-[640px] border-current bg-warning-soft text-warning">
		Your name, address and bank details aren’t set yet. Add them once in
		<a href="/admin/invoices/settings">invoice settings</a> and every new invoice will include them.
	</Alert.Root>
{/if}

{#key data.initial.number}
	<InvoiceEditor
		mode="create"
		fillHours={!data.duplicate}
		initial={data.initial}
		addresses={data.addresses}
		jobs={data.jobs}
		clients={data.clients}
		themes={data.themes}
		settings={data.invoiceSettings}
		linkJobs={data.settings.features.jobs}
	/>
{/key}
