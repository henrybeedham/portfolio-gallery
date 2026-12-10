<script lang="ts">
	import { goto, invalidate } from '$app/navigation';
	import { page } from '$app/state';
	import Archive from '@lucide/svelte/icons/archive';
	import ArchiveRestore from '@lucide/svelte/icons/archive-restore';
	import Briefcase from '@lucide/svelte/icons/briefcase';
	import Inbox from '@lucide/svelte/icons/inbox';
	import Mail from '@lucide/svelte/icons/mail';
	import MailCheck from '@lucide/svelte/icons/mail-check';
	import MailOpen from '@lucide/svelte/icons/mail-open';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import { api, feedback } from '#lib/components/admin/feedback.svelte.js';
	import { formatDateTime, formatDay } from '#lib/utils.js';
	import type { PageProps } from './$types';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Chip } from '#lib/components/ui/chip/index.js';

	let { data }: PageProps = $props();
	let busy = $state<string | null>(null);

	type Enquiry = (typeof data.enquiries)[number];

	const archived = $derived(page.url.searchParams.get('show') === 'archived');
	const shown = $derived(data.enquiries.filter((enquiry) => enquiry.archived === archived));
	const inboxCount = $derived(data.enquiries.filter((enquiry) => !enquiry.archived).length);
	const archivedCount = $derived(data.enquiries.length - inboxCount);

	async function send(enquiry: Enquiry, action: string, value?: boolean) {
		busy = `${action}:${enquiry.id}`;
		try {
			const result = await api<{ bookingId?: number }>('/admin/api/enquiries', {
				action,
				id: enquiry.id,
				value
			});
			await invalidate('admin:enquiries');
			return result;
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		} finally {
			busy = null;
		}
	}

	async function makeJob(enquiry: Enquiry) {
		const result = await send(enquiry, 'make-job');
		if (result?.bookingId) await goto(`/admin/jobs/${result.bookingId}`);
	}

	async function archive(enquiry: Enquiry, value: boolean) {
		if (await send(enquiry, 'set-archived', value)) {
			feedback.toast(value ? 'Enquiry archived' : 'Enquiry moved to the inbox');
		}
	}

	async function remove(enquiry: Enquiry) {
		const ok = await feedback.confirm({
			title: `Delete the enquiry from ${enquiry.name}?`,
			message: 'It’s deleted for good. A job made from it is kept.',
			confirmLabel: 'Delete Enquiry',
			danger: true
		});
		if (ok && (await send(enquiry, 'delete'))) feedback.toast('Enquiry deleted');
	}

	function replyHref(enquiry: Enquiry) {
		const subject = `Re: your enquiry${enquiry.eventDate ? ` for ${formatDay(enquiry.eventDate)}` : ''}`;
		return `mailto:${enquiry.email}?subject=${encodeURIComponent(subject)}`;
	}
</script>

<svelte:head>
	<title>Enquiries — {data.settings.siteTitle}</title>
</svelte:head>

<header class="mb-9 flex flex-wrap items-end justify-between gap-4">
	<div>
		<p class="eyebrow">From the homepage</p>
		<h1 class="mt-2 text-page-title">Enquiries</h1>
	</div>
</header>

{#if !data.formOn}
	<p class="muted mb-6 max-w-[62ch] leading-[1.6]">
		The enquiry form is turned off. Turn it on under
		<Button href="/admin/settings#contact" variant="link">Settings → Contact</Button> to show it in the
		homepage’s About section.
	</p>
{/if}

<nav class="mb-6 flex flex-wrap gap-[0.4rem]" aria-label="Filter enquiries">
	<Chip href="/admin/enquiries" data-sveltekit-noscroll active={!archived}>
		Inbox <span class="ml-[0.35rem] text-subtle">{inboxCount}</span>
	</Chip>
	<Chip href="/admin/enquiries?show=archived" data-sveltekit-noscroll active={archived}>
		Archived <span class="ml-[0.35rem] text-subtle">{archivedCount}</span>
	</Chip>
</nav>

{#if shown.length}
	<ol class="m-0 grid list-none gap-4 p-0">
		{#each shown as enquiry (enquiry.id)}
			<li
				class={[
					'grid scroll-mt-6 gap-[1.1rem] rounded-md border bg-card p-[clamp(1rem,3vw,1.5rem)] text-card-foreground not-first:mt-6',
					!enquiry.read && 'border-l-2 border-l-highlight'
				]}
				id="enquiry-{enquiry.id}"
			>
				<div class="flex items-start justify-between gap-4">
					<div class="grid min-w-0 gap-[0.3rem]">
						<h2 class="text-[1.5rem] wrap-anywhere">{enquiry.name}</h2>
						<p class="block text-[0.78rem] leading-normal text-subtle">
							{formatDateTime(enquiry.createdAt)}
							{#if !enquiry.read}<Badge class="ml-2">New</Badge>{/if}
						</p>
					</div>
					<div class="flex justify-end gap-1">
						<Button
							onclick={() => send(enquiry, 'set-read', !enquiry.read)}
							disabled={!!busy}
							title={enquiry.read ? 'Mark as unread' : 'Mark as read'}
							aria-label={enquiry.read ? 'Mark as unread' : 'Mark as read'}
							variant="ghost"
							size="icon"
						>
							{#if enquiry.read}<Mail size={15} strokeWidth={1.5} />{:else}<MailOpen
									size={15}
									strokeWidth={1.5}
								/>{/if}
						</Button>
						<Button
							onclick={() => archive(enquiry, !enquiry.archived)}
							disabled={!!busy}
							title={enquiry.archived ? 'Move to inbox' : 'Archive'}
							aria-label={enquiry.archived ? 'Move to inbox' : 'Archive'}
							variant="ghost"
							size="icon"
						>
							{#if enquiry.archived}<ArchiveRestore size={15} strokeWidth={1.5} />{:else}<Archive
									size={15}
									strokeWidth={1.5}
								/>{/if}
						</Button>
						<Button
							onclick={() => remove(enquiry)}
							disabled={!!busy}
							title="Delete"
							aria-label="Delete the enquiry from {enquiry.name}"
							variant="ghostDestructive"
							size="icon"
						>
							<Trash2 size={15} strokeWidth={1.5} />
						</Button>
					</div>
				</div>

				<dl
					class="m-0 grid grid-cols-[repeat(auto-fill,minmax(min(100%,12rem),1fr))] gap-x-6 gap-y-[0.9rem] [&_dd]:m-0 [&_dd]:wrap-anywhere [&_dt]:mb-[0.2rem] [&_dt]:label-caps [&_dt]:text-muted-foreground"
				>
					<div>
						<dt>Email</dt>
						<dd><Button href="mailto:{enquiry.email}" variant="link">{enquiry.email}</Button></dd>
					</div>
					{#if enquiry.phone}
						<div>
							<dt>Phone</dt>
							<dd>
								<Button href="tel:{enquiry.phone.replace(/[^\d+]/g, '')}" variant="link">
									{enquiry.phone}
								</Button>
							</dd>
						</div>
					{/if}
					{#if enquiry.eventDate}
						<div>
							<dt>Date</dt>
							<dd>{formatDay(enquiry.eventDate)}</dd>
						</div>
					{/if}
					{#if enquiry.location}
						<div>
							<dt>Location</dt>
							<dd>{enquiry.location}</dd>
						</div>
					{/if}
				</dl>

				<p class="max-w-[70ch] border-t pt-4 leading-[1.65] wrap-anywhere whitespace-pre-line">
					{enquiry.message}
				</p>

				<div class="flex flex-wrap gap-[0.6rem]">
					<Button
						href={replyHref(enquiry)}
						onclick={() => {
							if (!enquiry.read) send(enquiry, 'set-read', true);
						}}
						size="sm"
					>
						<MailCheck size={14} /> Reply by Email
					</Button>
					{#if enquiry.bookingId}
						<Button href="/admin/jobs/{enquiry.bookingId}" variant="secondary" size="sm">
							<Briefcase size={14} /> View Job
						</Button>
					{:else}
						<Button onclick={() => makeJob(enquiry)} disabled={!!busy} variant="default" size="sm">
							{#if busy === `make-job:${enquiry.id}`}<span class="spinner"></span>{:else}<Briefcase
									size={14}
								/>{/if}
							Make Job
						</Button>
					{/if}
				</div>
			</li>
		{/each}
	</ol>
{:else}
	<div
		class="grid justify-items-center gap-[0.85rem] px-4 py-16 text-center text-muted-foreground [&_[data-slot=button]]:mt-3"
	>
		<Inbox size={28} strokeWidth={1} />
		<p>{archived ? 'No archived enquiries.' : 'No enquiries yet.'}</p>
	</div>
{/if}
