<script lang="ts">
	import { page } from '$app/state';
	import Copy from '@lucide/svelte/icons/copy';
	import Plus from '@lucide/svelte/icons/plus';
	import Telescope from '@lucide/svelte/icons/telescope';
	import UserRound from '@lucide/svelte/icons/user-round';
	import SearchBox from '#lib/components/admin/SearchBox.svelte';
	import { feedback } from '#lib/components/admin/feedback.svelte.js';
	import { chipHref, rememberList } from '#lib/components/admin/list-memory.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Chip } from '#lib/components/ui/chip/index.js';
	import { FIT_LABELS, followUpDue, LEAD_STATUS_LABELS, type Lead } from '#lib/leads.js';
	import { formatShortDay, matchesSearch, todayIso } from '#lib/utils.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const today = todayIso();
	let query = $state(page.url.searchParams.get('q') ?? '');

	// So the back link on a lead's page returns to this filter.
	$effect(() => rememberList('leads', page.url.search));

	const FILTERS: { id: string; label: string; test: (lead: Lead) => boolean }[] = [
		{ id: '', label: 'New', test: (lead) => lead.status === 'new' },
		{ id: 'follow-up', label: 'To follow up', test: (lead) => followUpDue(lead, today) },
		{ id: 'contacted', label: 'Contacted', test: (lead) => lead.status === 'contacted' },
		{ id: 'replied', label: 'Replied', test: (lead) => lead.status === 'replied' },
		{ id: 'won', label: 'Won', test: (lead) => lead.status === 'won' },
		{ id: 'passed', label: 'Passed', test: (lead) => lead.status === 'passed' }
	];
	const filter = $derived(
		FILTERS.find((item) => item.id === page.url.searchParams.get('show')) ?? FILTERS[0]
	);
	const searching = $derived(!!query.trim());
	// A search looks through every lead, whatever has become of it.
	const shown = $derived(
		searching
			? data.leads.filter((lead) =>
					matchesSearch(query, lead.name, lead.category, lead.location, lead.contactName)
				)
			: data.leads.filter(filter.test)
	);

	const prompt = $derived(
		data.hasProfile
			? 'Using my gallery’s tools, read the lead brief, then find ten local businesses and upcoming events that suit my photography. Save the good ones with a draft email for each.'
			: 'Using my gallery’s tools, read the lead brief, look through my portfolio and write my lead profile. Show it to me before you look for any leads.'
	);

	async function copyPrompt() {
		try {
			await navigator.clipboard.writeText(prompt);
			feedback.toast('Prompt copied');
		} catch {
			feedback.toast('Couldn’t copy the prompt. Select it and copy it by hand.', 'error');
		}
	}
</script>

<svelte:head>
	<title>Leads — {data.settings.siteTitle}</title>
</svelte:head>

<header class="mb-9 flex flex-wrap items-end justify-between gap-4">
	<div>
		<p class="eyebrow">Businesses and events</p>
		<h1 class="mt-2 text-page-title">Leads</h1>
	</div>
	<div class="flex flex-wrap gap-2">
		<Button href="/admin/leads/profile" variant="secondary">
			<UserRound size={14} strokeWidth={1.5} /> Your Profile
		</Button>
		<Button href="/admin/leads/new" variant="default"><Plus size={14} /> New Lead</Button>
	</div>
</header>

<Card.Root tag="section" class="mb-8">
	<Card.Header>
		<h2>{data.hasProfile ? 'Find more leads' : 'Start with your profile'}</h2>
	</Card.Header>
	{#if data.settings.features.mcp}
		<p class="muted">
			Ask this in an AI app that can search the web and is
			<a href="/admin/mcp">connected to your site</a>.
		</p>
		<p class="max-w-[70ch] border-l-2 border-l-border-strong pl-4 leading-[1.65]">{prompt}</p>
		<div>
			<Button onclick={copyPrompt} variant="secondary" size="sm">
				<Copy size={14} strokeWidth={1.5} /> Copy Prompt
			</Button>
		</div>
	{:else}
		<p class="muted">
			Your own AI app does the searching, through MCP. Turn MCP on under
			<a href="/admin/settings/features">Features</a> to connect one.
		</p>
	{/if}
</Card.Root>

{#if data.leads.length}
	<div class="mb-6 flex flex-wrap items-center justify-between gap-4">
		<nav class="flex flex-wrap gap-[0.4rem]" aria-label="Filter leads">
			{#each FILTERS as item (item.id)}
				<Chip
					href={chipHref('/admin/leads', item.id || null, '')}
					onclick={() => (query = '')}
					data-sveltekit-noscroll
					active={!searching && item.id === filter.id}
					count={data.leads.filter(item.test).length}
				>
					{item.label}
				</Chip>
			{/each}
		</nav>
		<SearchBox bind:value={query} label="Search leads" placeholder="Search leads" />
	</div>
{/if}

{#if shown.length}
	<ul class="m-0 grid list-none gap-3 p-0">
		{#each shown as lead (lead.id)}
			<li>
				<a
					href="/admin/leads/{lead.id}"
					class="group grid gap-[0.6rem] rounded-md border bg-card p-[clamp(1rem,3vw,1.5rem)] text-card-foreground no-underline transition-colors duration-200 ease-editorial hover:border-border-strong"
				>
					<span class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
						<span
							class="min-w-0 font-serif text-[1.3rem] leading-tight wrap-anywhere group-hover:underline group-hover:underline-offset-3"
						>
							{lead.name}
						</span>
						<span class="flex flex-wrap gap-[0.35rem]">
							{#if searching}<Badge>{LEAD_STATUS_LABELS[lead.status]}</Badge>{/if}
							{#if followUpDue(lead, today)}<Badge variant="warning">Follow up</Badge>{/if}
							{#if lead.fit}
								<Badge variant={lead.fit >= 4 ? 'success' : 'outline'}>
									{FIT_LABELS[lead.fit]}
								</Badge>
							{/if}
						</span>
					</span>
					<span class="text-[0.82rem] text-subtle">
						{[
							lead.category || (lead.kind === 'event' ? 'Event' : 'Business'),
							lead.location,
							lead.eventDate && formatShortDay(lead.eventDate),
							lead.status === 'contacted' && `Contacted ${formatShortDay(lead.contactedOn)}`,
							lead.status === 'new' && (lead.draft ? 'Draft ready' : 'No draft yet')
						]
							.filter(Boolean)
							.join(' · ')}
					</span>
					{#if lead.fitReason}
						<span
							class="line-clamp-3 max-w-[75ch] text-[0.92rem] leading-[1.6] text-muted-foreground"
						>
							{lead.fitReason}
						</span>
					{/if}
				</a>
			</li>
		{/each}
	</ul>
{:else}
	<div class="grid justify-items-center gap-[0.85rem] px-4 py-16 text-center text-muted-foreground">
		<Telescope size={28} strokeWidth={1} />
		<p>
			{searching
				? 'No leads match that search.'
				: data.leads.length
					? 'No leads here.'
					: 'No leads yet.'}
		</p>
	</div>
{/if}
