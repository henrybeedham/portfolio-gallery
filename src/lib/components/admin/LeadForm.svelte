<!-- A lead's details and its draft email, for a new lead and for one already saved. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import Copy from '@lucide/svelte/icons/copy';
	import Mail from '@lucide/svelte/icons/mail';
	import { feedback } from '#lib/components/admin/feedback.svelte.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Segmented } from '#lib/components/ui/segmented/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { NativeSelect } from '#lib/components/ui/native-select/index.js';
	import { FIT_LABELS, type Lead } from '#lib/leads.js';

	interface Props {
		initial: Omit<
			Lead,
			| 'id'
			| 'status'
			| 'draftEdited'
			| 'contactedOn'
			| 'followUpOn'
			| 'bookingId'
			| 'createdAt'
			| 'updatedAt'
		>;
		submitLabel: string;
		action?: string;
		error?: string | null;
		errorField?: string | null;
	}
	let { initial, submitLabel, action, error = null, errorField = null }: Props = $props();

	const start = untrack(() => initial);
	let kind = $state(start.kind);
	let email = $state(start.email);
	let subject = $state(start.subject);
	let draft = $state(start.draft);
	let saving = $state(false);

	const mailto = $derived(
		`mailto:${email.trim()}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(draft.replace(/\r?\n/g, '\r\n'))}`
	);

	async function copy() {
		try {
			await navigator.clipboard.writeText(draft);
			feedback.toast('Draft copied');
		} catch {
			feedback.toast('Couldn’t copy the draft. Select it and copy it by hand.', 'error');
		}
	}
</script>

<form
	class="grid gap-6"
	method="POST"
	{action}
	use:enhance={() => {
		saving = true;
		return async ({ result, update }) => {
			await update({ reset: false });
			saving = false;
			if (result.type === 'success' || result.type === 'redirect') feedback.toast('Lead saved');
			else if (result.type === 'failure')
				feedback.toast(String(result.data?.error ?? 'Please check the form'), 'error');
			else feedback.toast('Something went wrong', 'error');
		};
	}}
>
	{#if error}<Alert.Root variant="destructive">{error}</Alert.Root>{/if}

	<Card.Root tag="section">
		<Card.Header>
			<h2>Draft email</h2>
		</Card.Header>
		<Field.Field>
			<Field.Label for="subject">Subject</Field.Label>
			<Input id="subject" name="subject" bind:value={subject} maxlength={200} />
		</Field.Field>
		<Field.Field>
			<Field.Label for="draft">Message</Field.Label>
			<Textarea
				id="draft"
				name="draft"
				rows={10}
				bind:value={draft}
				maxlength={6000}
				class="min-h-[220px]"
			/>
		</Field.Field>
		{#if draft.trim()}
			<div class="flex flex-wrap items-center gap-2">
				<Button href={mailto} variant="secondary" size="sm">
					<Mail size={14} strokeWidth={1.5} /> Open in Email
				</Button>
				<Button onclick={copy} variant="secondary" size="sm">
					<Copy size={14} strokeWidth={1.5} /> Copy Message
				</Button>
			</div>
		{/if}
	</Card.Root>

	<Card.Root tag="section">
		<Card.Header>
			<h2>Details</h2>
		</Card.Header>
		<Field.Field>
			<span class="label">Kind</span>
			<Segmented
				label="Kind"
				name="kind"
				options={[
					{ value: 'business', label: 'Business' },
					{ value: 'event', label: 'Event' }
				]}
				bind:value={kind}
			/>
		</Field.Field>
		<Field.Field>
			<Field.Label for="name">Name</Field.Label>
			<Input
				id="name"
				name="name"
				value={start.name}
				maxlength={200}
				required
				aria-invalid={errorField === 'name'}
			/>
		</Field.Field>
		<div class="grid gap-5 min-[720px]:grid-cols-2">
			<Field.Field>
				<Field.Label for="category">Type</Field.Label>
				<Input
					id="category"
					name="category"
					value={start.category}
					maxlength={100}
					placeholder={kind === 'event' ? 'Conference' : 'Restaurant'}
				/>
			</Field.Field>
			<Field.Field>
				<Field.Label for="location">Location</Field.Label>
				<Input id="location" name="location" value={start.location} maxlength={200} />
			</Field.Field>
			{#if kind === 'event'}
				<Field.Field>
					<Field.Label for="eventDate">Date</Field.Label>
					<Input
						id="eventDate"
						name="eventDate"
						type="date"
						value={start.eventDate ?? ''}
						aria-invalid={errorField === 'eventDate'}
					/>
				</Field.Field>
			{/if}
			<Field.Field>
				<Field.Label for="website">Website</Field.Label>
				<Input
					id="website"
					name="website"
					inputmode="url"
					value={start.website}
					aria-invalid={errorField === 'website'}
				/>
			</Field.Field>
			<Field.Field>
				<Field.Label for="contactName">Contact</Field.Label>
				<Input
					id="contactName"
					name="contactName"
					value={start.contactName}
					maxlength={120}
					autocomplete="off"
				/>
			</Field.Field>
			<Field.Field>
				<Field.Label for="email">Email</Field.Label>
				<Input
					id="email"
					name="email"
					type="email"
					bind:value={email}
					maxlength={200}
					autocomplete="off"
					aria-invalid={errorField === 'email'}
				/>
			</Field.Field>
			<Field.Field>
				<Field.Label for="phone">Phone</Field.Label>
				<Input
					id="phone"
					name="phone"
					type="tel"
					value={start.phone}
					maxlength={40}
					autocomplete="off"
				/>
			</Field.Field>
		</div>
		<Field.Field>
			<Field.Label for="notes">Notes</Field.Label>
			<Textarea id="notes" name="notes" rows={3} value={start.notes} maxlength={5000} />
		</Field.Field>
	</Card.Root>

	<Card.Root tag="section">
		<Card.Header>
			<h2>Research</h2>
		</Card.Header>
		<Field.Field>
			<Field.Label for="fit">Fit</Field.Label>
			<NativeSelect id="fit" name="fit" value={String(start.fit ?? '')}>
				<option value="">Not judged</option>
				{#each [5, 4, 3, 2, 1] as fit (fit)}<option value={String(fit)}>
						{FIT_LABELS[fit]}
					</option>{/each}
			</NativeSelect>
		</Field.Field>
		<Field.Field>
			<Field.Label for="fitReason">Why it fits</Field.Label>
			<Textarea id="fitReason" name="fitReason" rows={2} value={start.fitReason} maxlength={1000} />
		</Field.Field>
		<Field.Field>
			<Field.Label for="research">Findings</Field.Label>
			<Textarea id="research" name="research" rows={5} value={start.research} maxlength={6000} />
		</Field.Field>
		{#if start.sources.length}
			<div class="grid gap-2">
				<span class="label">Sources</span>
				<ul class="m-0 grid list-none gap-1 p-0 text-[0.88rem]">
					{#each start.sources as source (source)}
						<li class="wrap-anywhere">
							<a href={source} target="_blank" rel="noopener noreferrer">
								{source.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}
							</a>
						</li>
					{/each}
				</ul>
			</div>
		{/if}
	</Card.Root>

	<div
		class="sticky bottom-0 flex justify-end bg-linear-to-t from-background from-70% to-transparent py-4"
	>
		<Button type="submit" disabled={saving} variant="default">
			{#if saving}<span class="spinner"></span>{/if}
			{submitLabel}
		</Button>
	</div>
</form>
