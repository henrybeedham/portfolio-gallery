<script lang="ts">
	import { page } from '$app/state';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import LayoutDashboard from '@lucide/svelte/icons/layout-dashboard';
	import Images from '@lucide/svelte/icons/images';
	import Search from '@lucide/svelte/icons/search';
	import Settings from '@lucide/svelte/icons/settings';
	import Briefcase from '@lucide/svelte/icons/briefcase';
	import Inbox from '@lucide/svelte/icons/inbox';
	import Receipt from '@lucide/svelte/icons/receipt';
	import ChartColumn from '@lucide/svelte/icons/chart-column';
	import DatabaseBackup from '@lucide/svelte/icons/database-backup';
	import HardDrive from '@lucide/svelte/icons/hard-drive';
	import Aperture from '@lucide/svelte/icons/aperture';
	import Smartphone from '@lucide/svelte/icons/smartphone';
	import Plug from '@lucide/svelte/icons/plug';
	import Palette from '@lucide/svelte/icons/palette';
	import LogOut from '@lucide/svelte/icons/log-out';
	import Menu from '@lucide/svelte/icons/menu';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import FeedbackHost from '#lib/components/admin/FeedbackHost.svelte';
	import CommandPalette from '#lib/components/admin/CommandPalette.svelte';
	import { onMount } from 'svelte';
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

	interface NavLink {
		href: string;
		label: string;
		icon: typeof Images;
		exact?: boolean;
	}

	/** The sidebar in groups: the everyday work first, then the site, then the apps. */
	const groups: { label?: string; links: NavLink[] }[] = $derived([
		{ links: [{ href: '/admin', label: 'Dashboard', icon: LayoutDashboard, exact: true }] },
		{
			label: 'Work',
			links: [
				{ href: '/admin/albums', label: 'Galleries', icon: Images },
				{ href: '/admin/jobs', label: 'Jobs', icon: Briefcase },
				{ href: '/admin/enquiries', label: 'Enquiries', icon: Inbox },
				{ href: '/admin/invoices', label: 'Invoices', icon: Receipt },
				{ href: '/admin/analytics', label: 'Analytics', icon: ChartColumn }
			]
		},
		{
			label: 'Site',
			links: [
				{ href: '/admin/appearance', label: 'Appearance', icon: Palette },
				{ href: '/admin/settings', label: 'Settings', icon: Settings },
				{ href: '/admin/storage', label: 'Storage', icon: HardDrive },
				{ href: '/admin/backups', label: 'Backups', icon: DatabaseBackup },
				...(data.updates ? [{ href: '/admin/updates', label: 'Updates', icon: RefreshCw }] : [])
			]
		},
		{
			label: 'Apps',
			links: [
				{ href: '/admin/lightroom', label: 'Lightroom', icon: Aperture },
				{ href: '/admin/widgets', label: 'Widgets', icon: Smartphone },
				{ href: '/admin/mcp', label: 'MCP', icon: Plug }
			]
		}
	]);

	const navLink =
		'flex min-h-10 w-full cursor-pointer items-center gap-3 rounded-md border-0 bg-transparent px-3 py-[0.55rem] text-left text-[0.88rem] text-muted-foreground no-underline transition-colors duration-200 ease-editorial hover:bg-surface hover:text-foreground';

	function active(href: string, exact = false) {
		const path = page.url.pathname;
		if (exact) return path === href;
		return path.startsWith(href);
	}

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
{#snippet sidebar()}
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
	<nav class="-mt-2 grid gap-5" aria-label="Admin">
		{#each groups as group, index (index)}
			<div class="grid gap-[0.15rem]">
				{#if group.label}
					<span
						class="px-3 pb-1 text-[0.6875rem] font-medium tracking-[0.16em] text-subtle uppercase"
					>
						{group.label}
					</span>
				{/if}
				{#each group.links as link (link.href)}
					{@const current = active(link.href, link.exact)}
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
						{#if link.href === '/admin/enquiries' && data.unreadEnquiries}
							<Badge
								class="ml-auto min-w-[1.4rem] justify-center text-highlight"
								aria-label="{data.unreadEnquiries} new"
							>
								{data.unreadEnquiries}
							</Badge>
						{/if}
						{#if link.href === '/admin/updates' && data.updates?.available}
							<Badge class="ml-auto text-highlight">New</Badge>
						{/if}
					</a>
				{/each}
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
		{@render sidebar()}
	</aside>

	<!-- The drawer floats over the page, so it's Liquid Glass (regular: it's full of text). -->
	<Sheet.Root bind:open={menuOpen}>
		<Sheet.Content
			side="left"
			class="top-2! bottom-2! left-2! h-auto! gap-7 overflow-y-auto rounded-[calc(var(--radius)*1.5)] border bg-[var(--glass-fill)] px-5 pt-8 pb-6 min-[960px]:hidden"
		>
			<Sheet.Title class="sr-only">Menu</Sheet.Title>
			{@render sidebar()}
		</Sheet.Content>
	</Sheet.Root>

	<main class="min-w-0 px-[clamp(1rem,4vw,3rem)] pt-[clamp(1.5rem,4vw,3rem)] pb-20">
		{@render children()}
	</main>
</div>

<FeedbackHost />
<CommandPalette bind:open={searchOpen} />
