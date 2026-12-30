<script lang="ts">
	import { enhance } from '$app/forms';
	import BackLink from '#lib/components/admin/BackLink.svelte';
	import { feedback } from '#lib/components/admin/feedback.svelte.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { LEAD_PROFILE_FIELDS } from '#lib/leads.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	let saving = $state(false);
</script>

<svelte:head>
	<title>Lead profile — {data.settings.siteTitle}</title>
</svelte:head>

<div class="max-w-[760px]">
	<BackLink list="leads" label="Leads" />
	<header class="mt-6 mb-10">
		<p class="eyebrow">Leads</p>
		<h1 class="mt-2 mb-4 text-page-title">Your profile</h1>
		<p class="muted leading-[1.7]">
			Every search and draft works from this. Your AI app can write it from your portfolio, and
			won’t replace your changes without asking.
		</p>
	</header>

	<form
		method="POST"
		use:enhance={() => {
			saving = true;
			return async ({ result, update }) => {
				await update({ reset: false });
				saving = false;
				if (result.type === 'success') feedback.toast('Profile saved');
				else feedback.toast('Something went wrong', 'error');
			};
		}}
	>
		<Card.Root tag="section">
			{#each LEAD_PROFILE_FIELDS as field (field.id)}
				<Field.Field>
					<Field.Label for={field.id}>{field.label}</Field.Label>
					<Textarea
						id={field.id}
						name={field.id}
						rows={3}
						maxlength={2000}
						value={data.profile[field.id]}
						aria-describedby="{field.id}-hint"
					/>
					<Field.Description id="{field.id}-hint">{field.hint}</Field.Description>
				</Field.Field>
			{/each}
		</Card.Root>
		<div
			class="sticky bottom-0 flex justify-end bg-linear-to-t from-background from-70% to-transparent py-4"
		>
			<Button type="submit" disabled={saving} variant="default">
				{#if saving}<span class="spinner"></span>{/if} Save Profile
			</Button>
		</div>
	</form>
</div>
