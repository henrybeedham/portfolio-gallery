<script lang="ts">
	import BackLink from '#lib/components/admin/BackLink.svelte';
	import BookingForm from '#lib/components/admin/BookingForm.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head>
	<title>New job — {data.settings.siteTitle}</title>
</svelte:head>

<div class="max-w-[760px]">
	<BackLink list="jobs" label="Jobs" />
	<header class="mt-6 mb-10">
		<p class="eyebrow">Jobs</p>
		<h1 class="mt-2 text-page-title">New job</h1>
	</header>
	<BookingForm
		initial={data.initial}
		addresses={data.addresses}
		clients={data.clients}
		others={data.others}
		submitLabel="Create Job"
		error={form?.error ?? null}
		errorField={form?.field ?? null}
		invoicing={data.settings.features.invoices}
	/>
</div>
