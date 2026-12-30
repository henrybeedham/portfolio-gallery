<script lang="ts">
	import { page } from '$app/state';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Search from '@lucide/svelte/icons/search';
	import LogOut from '@lucide/svelte/icons/log-out';
	import Menu from '@lucide/svelte/icons/menu';
	import FeedbackHost from '#lib/components/admin/FeedbackHost.svelte';
	import CommandPalette from '#lib/components/admin/CommandPalette.svelte';
	import {
		adminNav,
		DASHBOARD,
		isCurrent,
		NAV_COOKIE,
		OPEN_BY_DEFAULT,
		type NavLink,
		type NavSection
	} from '#lib/components/admin/nav.js';
	import { onMount, untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { registerServiceWorker } from '#lib/push-client.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import { cn } from '#lib/cn.js';
	import type { LayoutProps } from './$types';

	let { children, data }: LayoutProps = $props();
	let menuOpen = $state(false);
	let searchOpen = $state(false);
	let shortcut = $state('Ctrl K');
	onMount(() => {
		if (/Mac|iPhone|iPad/.test(navigator.userAgent)) shortcut = '⌘K';
		// For push notifications (Settings → Notifications).
		registerServiceWorker().catch(() => {});
	});

	function openSearch() {
		menuOpen = false;
		searchOpen = true;
	}

	const sections = $derived(adminNav(data.settings.features, { updates: Boolean(data.updates) }));

	/** Open sections: the owner's choice (a cookie), or Work alone to begin with. */
	const open = new SvelteSet<string>(untrack(() => data.navOpen ?? OPEN_BY_DEFAULT));

	function remember() {
		document.cookie = `${NAV_COOKIE}=${[...open].join(',')}; path=/admin; max-age=31536000; samesite=lax`;
	}

	function toggle(id: string) {
		if (open.has(id)) open.delete(id);
		else open.add(id);
		remember();
	}

	// Arriving at a page in a closed section (from search or a link) opens that section.
	$effect(() => {
		const path = page.url.pathname;
		untrack(() => {
			const section = sections.find((s) => s.links.some((link) => isCurrent(link, path)));
			if (section && !open.has(section.id)) {
				open.add(section.id);
				remember();
			}
		});
	});

	/** A count or “New” beside a link, also shown on its section's heading while it's closed. */
	function badge(link: NavLink): { text: string; label: string } | null {
		if (link.href === '/admin/enquiries' && data.unreadEnquiries) {
			return { text: String(data.unreadEnquiries), label: `${data.unreadEnquiries} unread` };
		}
		if (link.href === '/admin/leads' && data.followUps) {
			return { text: String(data.followUps), label: `${data.followUps} to follow up` };
		}
		if (link.href === '/admin/settings/updates' && data.updates?.available) {
			return { text: 'New', label: 'A new version' };
		}
		if (link.href === '/admin/settings/errors' && data.openErrors) {
			return { text: String(data.openErrors), label: `${data.openErrors} open` };
		}
		return null;
	}

	function sectionBadge(section: NavSection) {
		const badges = section.links.map(badge).filter((note) => note !== null);
		if (badges.length > 1) {
			return { text: '•', label: badges.map((note) => note.label).join(', ') };
		}
		return badges[0] ?? null;
	}

	const navLink =
		'flex min-h-10 w-full cursor-pointer items-center gap-3 rounded-md border-0 bg-transparent px-3 py-[0.55rem] text-left text-[0.88rem] text-muted-foreground no-underline transition-colors duration-200 ease-editorial hover:bg-surface hover:text-foreground';

	// Close the mobile menu whenever the route changes.
	$effect(() => {
		void page.url.pathname;
		menuOpen = false;
	});
</script>

<svelte:head>
	<meta name="robots" content="noindex" />
</svelte:head>

<!-- Sidebar rows (sidebars.md): rounded with the corner setting, the current one filled. -->
{#snippet navItem(link: NavLink)}
	{@const current = isCurrent(link, page.url.pathname)}
	{@const note = badge(link)}
	<a
		class={cn(
			navLink,
			current &&
				'bg-highlight/13 font-medium text-foreground hover:bg-highlight/13 [&_svg]:text-highlight'
		)}
		aria-current={current ? 'page' : undefined}
		href={link.href}
	>
		<link.icon size={16} strokeWidth={1.5} />
		{link.label}
		{#if note}
			<Badge class="ml-auto min-w-[1.4rem] justify-center text-highlight" aria-label={note.label}>
				{note.text}
			</Badge>
		{/if}
	</a>
{/snippet}

{#snippet sidebar(where: string)}
	<div class="grid gap-[0.4rem] px-3">
		<span class="eyebrow">Admin</span>
		<span class="font-serif text-[1.2rem] leading-tight">{data.settings.siteTitle}</span>
	</div>
	<button
		type="button"
		class={cn(navLink, 'border border-border bg-background hover:bg-surface')}
		onclick={openSearch}
	>
		<Search size={16} strokeWidth={1.5} /> Search
		<kbd
			class="ml-auto rounded-sm border border-border-strong px-[0.35rem] py-[0.1rem] font-sans text-[0.6875rem] tracking-[0.06em] text-subtle"
		>
			{shortcut}
		</kbd>
	</button>
	<nav class="-mt-2 grid gap-3" aria-label="Admin">
		{@render navItem(DASHBOARD)}
		{#each sections as section (section.id)}
			{@const expanded = open.has(section.id)}
			{@const note = expanded ? null : sectionBadge(section)}
			<div class="grid">
				<button
					type="button"
					class="flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-md border-0 bg-transparent px-3 text-left text-[0.6875rem] font-medium tracking-[0.16em] text-subtle uppercase transition-colors duration-200 ease-editorial hover:text-foreground coarse:min-h-11"
					aria-expanded={expanded}
					aria-controls="{where}-{section.id}"
					onclick={() => toggle(section.id)}
				>
					<ChevronRight
						size={14}
						strokeWidth={1.5}
						class={[
							'-ml-[0.15rem] flex-none transition-transform duration-300 ease-editorial motion-reduce:transition-none',
							expanded && 'rotate-90'
						]}
					/>
					{section.label}
					{#if note}
						<Badge
							class="ml-auto min-w-[1.4rem] justify-center tracking-normal text-highlight normal-case"
							aria-label={note.label}
						>
							{note.text}
						</Badge>
					{/if}
				</button>
				<!-- Closed sections fold away; inert keeps their links out of the tab order. -->
				<div
					id="{where}-{section.id}"
					class={[
						// Visibility flips at the end of the fold, so the links are gone once it's closed.
						'grid transition-[grid-template-rows,opacity,visibility] duration-300 ease-editorial motion-reduce:transition-none',
						expanded ? 'visible grid-rows-[1fr] opacity-100' : 'invisible grid-rows-[0fr] opacity-0'
					]}
					inert={!expanded}
				>
					<div class="grid min-h-0 gap-[0.15rem] overflow-hidden pt-[0.15rem]">
						{#each section.links as link (link.href)}
							{@render navItem(link)}
						{/each}
					</div>
				</div>
			</div>
		{/each}
	</nav>
	<div class="mt-auto grid gap-[0.15rem] border-t pt-4">
		<a class={navLink} href="/" target="_blank" rel="noopener">
			<ExternalLink size={16} strokeWidth={1.5} /> View Site
		</a>
		<form method="POST" action="/admin/logout">
			<button class={navLink}><LogOut size={16} strokeWidth={1.5} /> Logout</button>
		</form>
	</div>
{/snippet}

<div
	class="grid min-h-svh grid-cols-[minmax(0,1fr)] grid-rows-[auto_1fr] min-[960px]:grid-cols-[260px_minmax(0,1fr)] min-[960px]:grid-rows-1 min-[960px]:bg-[linear-gradient(to_right,var(--bg-elevated)_259px,var(--border)_259px_260px,var(--bg)_260px)]"
>
	<!-- On phones the bar floats over the page, so it's Liquid Glass. -->
	<header
		class="sticky top-0 z-40 flex h-[60px] items-center gap-3 border-b border-[var(--glass-edge)] px-3 glass-surface min-[960px]:hidden"
	>
		<Button variant="ghost" size="icon-lg" onclick={() => (menuOpen = true)} aria-label="Open menu">
			<Menu size={20} strokeWidth={1.5} />
		</Button>
		<span class="font-serif text-[1.2rem] leading-tight">{data.settings.siteTitle}</span>
		<Button variant="ghost" size="icon-lg" class="ml-auto" onclick={openSearch} aria-label="Search">
			<Search size={19} strokeWidth={1.5} />
		</Button>
	</header>

	<aside
		class="sticky top-0 hidden h-svh flex-col gap-7 overflow-y-auto border-r bg-elevated px-5 pt-8 pb-6 min-[960px]:flex"
	>
		{@render sidebar('sidebar')}
	</aside>

	<!-- The drawer floats over the page, so it's Liquid Glass (regular: it's full of text). -->
	<Sheet.Root bind:open={menuOpen}>
		<Sheet.Content
			side="left"
			class="top-2! bottom-2! left-2! h-auto! gap-7 overflow-y-auto rounded-[calc(var(--radius)*1.5)] border bg-[var(--glass-fill)] px-5 pt-8 pb-6 min-[960px]:hidden"
		>
			<Sheet.Title class="sr-only">Menu</Sheet.Title>
			{@render sidebar('drawer')}
		</Sheet.Content>
	</Sheet.Root>

	<main class="min-w-0 px-[clamp(1rem,4vw,3rem)] pt-[clamp(1.5rem,4vw,3rem)] pb-20">
		{@render children()}
	</main>
</div>

<FeedbackHost />
<CommandPalette bind:open={searchOpen} />
