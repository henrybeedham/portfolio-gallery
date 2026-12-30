<!--
	Admin-wide search, opened with ⌘K / Ctrl+K or the sidebar button. Finds pages, galleries, jobs,
	invoices, leads and clients (only those whose features are on). The index is fetched each time it opens
	and filtered as you type.
-->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import type { Feature } from '#lib/features.js';
	import CornerDownLeft from '@lucide/svelte/icons/corner-down-left';
	import Images from '@lucide/svelte/icons/images';
	import Briefcase from '@lucide/svelte/icons/briefcase';
	import Receipt from '@lucide/svelte/icons/receipt';
	import Telescope from '@lucide/svelte/icons/telescope';
	import User from '@lucide/svelte/icons/user';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import type { SearchEntry } from '#lib/types.js';
	import { matchesSearch } from '#lib/utils.js';
	import * as Command from '#lib/components/ui/command/index.js';

	let { open = $bindable(false) }: { open?: boolean } = $props();

	type Entry = Omit<SearchEntry, 'kind'> & { kind: SearchEntry['kind'] | 'page' };

	const ALL_PAGES: [string, string, Feature?][] = [
		['Dashboard', '/admin'],
		['Galleries', '/admin/albums'],
		['New Album', '/admin/albums/new'],
		['Jobs', '/admin/jobs', 'jobs'],
		['New Job', '/admin/jobs/new', 'jobs'],
		['Calendar Feed', '/admin/jobs/calendar', 'jobs'],
		['Enquiries', '/admin/enquiries', 'enquiries'],
		['Leads', '/admin/leads', 'leads'],
		['New Lead', '/admin/leads/new', 'leads'],
		['Lead Profile', '/admin/leads/profile', 'leads'],
		['Invoices', '/admin/invoices', 'invoices'],
		['New Invoice', '/admin/invoices/new', 'invoices'],
		['Invoice Settings', '/admin/invoices/settings', 'invoices'],
		['Tax Year Export', '/admin/invoices/tax-year', 'invoices'],
		['Analytics', '/admin/analytics', 'analytics'],
		['Lightroom', '/admin/lightroom', 'lightroom'],
		['Widgets', '/admin/widgets', 'widgets'],
		['MCP', '/admin/mcp', 'mcp'],
		['Settings', '/admin/settings'],
		['Features', '/admin/settings/features'],
		['Appearance', '/admin/settings/appearance'],
		['New Theme', '/admin/settings/appearance/themes/new'],
		['Storage', '/admin/settings/storage'],
		['Backups', '/admin/settings/backups'],
		['Errors', '/admin/settings/errors']
	];

	const PAGES: Entry[] = $derived(
		ALL_PAGES.filter(([, , feature]) => !feature || page.data.settings?.features[feature]).map(
			([title, href]) => ({ kind: 'page', title, detail: '', href, keywords: '' })
		)
	);

	/** “galleries, jobs, invoices and clients”, without the features that are off. */
	const searchable = $derived.by(() => {
		const features = page.data.settings?.features;
		const kinds = [
			'galleries',
			features?.jobs && 'jobs',
			features?.invoices && 'invoices',
			features?.leads && 'leads',
			(features?.jobs || features?.invoices) && 'clients'
		].filter(Boolean);
		return kinds.length > 1 ? `${kinds.slice(0, -1).join(', ')} and ${kinds.at(-1)}` : 'galleries';
	});

	const GROUPS: { kind: Entry['kind']; label: string; limit: number }[] = [
		{ kind: 'page', label: 'Pages', limit: 4 },
		{ kind: 'job', label: 'Jobs', limit: 6 },
		{ kind: 'gallery', label: 'Galleries', limit: 5 },
		{ kind: 'invoice', label: 'Invoices', limit: 5 },
		{ kind: 'lead', label: 'Leads', limit: 5 },
		{ kind: 'client', label: 'Clients', limit: 4 }
	];

	const ICONS = {
		page: ArrowRight,
		gallery: Images,
		job: Briefcase,
		invoice: Receipt,
		client: User,
		lead: Telescope
	};

	let query = $state('');
	let index = $state<SearchEntry[]>([]);
	let loading = $state(false);
	let failed = $state(false);

	const groups = $derived.by(() => {
		const q = query.trim();
		// With nothing typed, offer the pages to jump to.
		if (!q) return [{ kind: 'page' as const, label: 'Go to', items: PAGES }];
		return GROUPS.map((group) => ({
			...group,
			items: (group.kind === 'page' ? PAGES : index.filter((entry) => entry.kind === group.kind))
				.filter((entry) => matchesSearch(q, entry.title, entry.detail, entry.keywords))
				.slice(0, group.limit)
		})).filter((group) => group.items.length);
	});

	$effect(() => {
		if (!open) return;
		query = '';
		load();
	});

	async function load() {
		loading = true;
		failed = false;
		try {
			const response = await fetch('/admin/api/search');
			if (!response.ok) throw new Error();
			index = await response.json();
		} catch {
			failed = true;
		} finally {
			loading = false;
		}
	}

	async function choose(entry: Entry) {
		open = false;
		await goto(entry.href);
	}

	function onwindowkeydown(event: KeyboardEvent) {
		if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
			event.preventDefault();
			open = !open;
		}
	}
</script>

<svelte:window onkeydown={onwindowkeydown} />

<!-- Results are filtered here (matchesSearch, a few per group), so the command list doesn't filter. -->
<Command.Dialog bind:open shouldFilter={false} title="Search" description="Search {searchable}">
	<Command.Input
		bind:value={query}
		placeholder="Search {searchable}…"
		aria-label="Search {searchable}"
		autocomplete="off"
		spellcheck="false"
	/>
	<Command.List>
		{#each groups as group (group.kind)}
			<Command.Group heading={group.label}>
				{#each group.items as entry (entry.href + entry.title)}
					{@const Icon = ICONS[entry.kind]}
					<Command.Item
						value={entry.href + entry.title}
						onSelect={() => choose(entry)}
						class="py-1.5"
					>
						<span
							class="grid size-[30px] flex-none place-items-center rounded-sm border border-border text-muted-foreground"
						>
							<Icon size={15} strokeWidth={1.5} />
						</span>
						<span class="grid min-w-0 flex-1">
							<span class="truncate">{entry.title}</span>
							{#if entry.detail}
								<span class="truncate text-[0.76rem] text-subtle">{entry.detail}</span>
							{/if}
						</span>
						<CornerDownLeft
							size={13}
							strokeWidth={1.5}
							class="hidden text-subtle group-data-selected/command-item:block"
							aria-hidden="true"
						/>
					</Command.Item>
				{/each}
			</Command.Group>
		{:else}
			<p class="px-4 py-8 text-center text-[0.9rem] text-muted-foreground">
				{#if loading}
					Searching…
				{:else if failed}
					Search isn’t available right now. Try again in a moment.
				{:else}
					Nothing matches “{query.trim()}”.
				{/if}
			</p>
		{/each}
	</Command.List>
</Command.Dialog>
