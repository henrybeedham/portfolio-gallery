<script lang="ts">
	import { goto, invalidate } from '$app/navigation';
	import Briefcase from '@lucide/svelte/icons/briefcase';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import BackLink from '#lib/components/admin/BackLink.svelte';
	import LeadForm from '#lib/components/admin/LeadForm.svelte';
	import { api, feedback } from '#lib/components/admin/feedback.svelte.js';
	import { listUrl } from '#lib/components/admin/list-memory.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Segmented } from '#lib/components/ui/segmented/index.js';
	import {
		FIT_LABELS,
		followUpDue,
		LEAD_STATUS_LABELS,
		LEAD_STATUSES,
		type LeadStatus
	} from '#lib/leads.js';
	import { formatShortDay, todayIso } from '#lib/utils.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const lead = $derived(data.lead);
	let busy = $state(false);

	async function send(body: Record<string, unknown>, message?: string) {
		busy = true;
		try {
			const result = await api<{ bookingId?: number }>('/admin/api/leads', {
				id: lead.id,
				...body
			});
			if (body.action !== 'delete') await invalidate('admin:leads');
			if (message) feedback.toast(message);
			return result;
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		} finally {
			busy = false;
		}
	}

	const setStatus = (status: LeadStatus) =>
		send({ action: 'set-status', status }, `Marked as ${LEAD_STATUS_LABELS[status].toLowerCase()}`);

	async function makeJob() {
		const result = await send({ action: 'make-job' });
		if (result?.bookingId) await goto(`/admin/jobs/${result.bookingId}`);
	}

	async function remove() {
		const { name } = lead;
		const ok = await feedback.confirm({
			title: `Delete “${name}”?`,
			message:
				'It could be found again by a later search. Mark it as passed instead to keep it from coming back.',
			confirmLabel: 'Delete Lead',
			danger: true
		});
		if (ok && (await send({ action: 'delete' }, `Deleted “${name}”`))) await goto(listUrl('leads'));
	}
</script>

<svelte:head>
	<title>{lead.name} — Leads</title>
</svelte:head>

{#key lead.id}
	<div class="max-w-[760px]">
		<BackLink list="leads" label="Leads" />
		<header class="mt-6 mb-9 flex flex-wrap items-end justify-between gap-4">
			<div class="min-w-0">
				<p class="eyebrow">
					{[
						lead.category || (lead.kind === 'event' ? 'Event' : 'Business'),
						lead.location,
						lead.eventDate && formatShortDay(lead.eventDate)
					]
						.filter(Boolean)
						.join(' · ')}
				</p>
				<h1 class="mt-2 text-page-title wrap-anywhere">{lead.name}</h1>
				{#if lead.fit}
					<Badge class="mt-[0.85rem]" variant={lead.fit >= 4 ? 'success' : 'outline'}>
						{FIT_LABELS[lead.fit]}
					</Badge>
				{/if}
			</div>
			<div class="flex flex-wrap items-center gap-2">
				{#if lead.website}
					<Button href={lead.website} target="_blank" rel="noopener noreferrer" variant="secondary">
						<ExternalLink size={14} strokeWidth={1.5} /> Website
					</Button>
				{/if}
				<Button
					onclick={remove}
					disabled={busy}
					variant="ghostDestructive"
					size="icon"
					title="Delete"
					aria-label="Delete this lead"
				>
					<Trash2 size={15} strokeWidth={1.5} />
				</Button>
			</div>
		</header>

		<Card.Root tag="section" class="mb-6">
			<Card.Header>
				<h2>Progress</h2>
			</Card.Header>
			<Segmented
				label="Progress"
				wrap
				options={LEAD_STATUSES.map((value) => ({ value, label: LEAD_STATUS_LABELS[value] }))}
				bind:value={() => lead.status, (status) => void setStatus(status)}
			/>
			{#if lead.status === 'contacted'}
				<Field.Field>
					<Field.Label for="follow-up">Follow up on</Field.Label>
					<Input
						id="follow-up"
						type="date"
						class="max-w-[14rem]"
						value={lead.followUpOn ?? ''}
						disabled={busy}
						onchange={(event) =>
							send(
								{ action: 'set-follow-up', day: event.currentTarget.value },
								'Follow-up date saved'
							)}
					/>
					<Field.Description>
						Contacted {formatShortDay(lead.contactedOn)}.
						{followUpDue(lead, todayIso()) ? 'It’s time to write again.' : ''}
					</Field.Description>
				</Field.Field>
			{/if}
			{#if data.settings.features.jobs && (lead.bookingId || lead.status === 'replied' || lead.status === 'won')}
				<div>
					{#if lead.bookingId}
						<Button href="/admin/jobs/{lead.bookingId}" variant="secondary" size="sm">
							<Briefcase size={14} strokeWidth={1.5} /> View Job
						</Button>
					{:else}
						<Button onclick={makeJob} disabled={busy} variant="default" size="sm">
							<Briefcase size={14} strokeWidth={1.5} /> Make Job
						</Button>
					{/if}
				</div>
			{/if}
		</Card.Root>

		<LeadForm
			initial={lead}
			submitLabel="Save Lead"
			action="?/save"
			error={form?.error ?? null}
			errorField={form?.field ?? null}
		/>
	</div>
{/key}
