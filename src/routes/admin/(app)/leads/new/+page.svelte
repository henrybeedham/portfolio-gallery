<script lang="ts">
	import BackLink from '#lib/components/admin/BackLink.svelte';
	import LeadForm from '#lib/components/admin/LeadForm.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head>
	<title>New lead — {data.settings.siteTitle}</title>
</svelte:head>

<div class="max-w-[760px]">
	<BackLink list="leads" label="Leads" />
	<header class="mt-6 mb-10">
		<p class="eyebrow">Leads</p>
		<h1 class="mt-2 text-page-title">New lead</h1>
	</header>
	<LeadForm
		initial={data.initial}
		submitLabel="Create Lead"
		error={form?.error ?? null}
		errorField={form?.field ?? null}
	/>
</div>
