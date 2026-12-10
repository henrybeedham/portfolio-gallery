<!--
	Admin-wide search, opened with ⌘K / Ctrl+K or the sidebar button. Finds pages, galleries, jobs,
	invoices and clients. The index is fetched each time it opens and filtered as you type.
-->
<script lang="ts">
	import { goto } from '$app/navigation';
	import CornerDownLeft from '@lucide/svelte/icons/corner-down-left';
	import Images from '@lucide/svelte/icons/images';
	import Briefcase from '@lucide/svelte/icons/briefcase';
	import Receipt from '@lucide/svelte/icons/receipt';
	import User from '@lucide/svelte/icons/user';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import type { SearchEntry } from '#lib/types.js';
	import { matchesSearch } from '#lib/utils.js';
	import * as Command from '#lib/components/ui/command/index.js';

	let { open = $bindable(false) }: { open?: boolean } = $props();

	type Entry = Omit<SearchEntry, 'kind'> & { kind: SearchEntry['kind'] | 'page' };

	const PAGES: Entry[] = [
		['Dashboard', '/admin'],
		['Galleries', '/admin/albums'],
		['New Album', '/admin/albums/new'],
		['Jobs', '/admin/jobs'],
		['New Job', '/admin/jobs/new'],
		['Calendar Feed', '/admin/jobs/calendar'],
		['Enquiries', '/admin/enquiries'],
		['Invoices', '/admin/invoices'],
		['New Invoice', '/admin/invoices/new'],
		['Invoice Settings', '/admin/invoices/settings'],
		['Tax Year Export', '/admin/invoices/tax-year'],
		['Analytics', '/admin/analytics'],
		['Lightroom', '/admin/lightroom'],
		['Storage', '/admin/storage'],
		['Backups', '/admin/backups'],
		['Appearance', '/admin/appearance'],
		['New Theme', '/admin/appearance/themes/new'],
		['Settings', '/admin/settings']
	].map(([title, href]) => ({ kind: 'page', title, detail: '', href, keywords: '' }));

	const GROUPS: { kind: Entry['kind']; label: string; limit: number }[] = [
		{ kind: 'page', label: 'Pages', limit: 4 },
		{ kind: 'job', label: 'Jobs', limit: 6 },
		{ kind: 'gallery', label: 'Galleries', limit: 5 },
		{ kind: 'invoice', label: 'Invoices', limit: 5 },
		{ kind: 'client', label: 'Clients', limit: 4 }
	];

	const ICONS = {
		page: ArrowRight,
		gallery: Images,
		job: Briefcase,
		invoice: Receipt,
		client: User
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
<Command.Dialog
	bind:open
	shouldFilter={false}
	title="Search"
	description="Search galleries, jobs, invoices and clients"
>
	<Command.Input
		bind:value={query}
		placeholder="Search galleries, jobs, invoices, clients…"
		aria-label="Search galleries, jobs, invoices and clients"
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
