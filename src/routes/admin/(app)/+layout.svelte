<script lang="ts">
	import { page } from '$app/state';
	import House from '@lucide/svelte/icons/house';
	import LayoutDashboard from '@lucide/svelte/icons/layout-dashboard';
	import Images from '@lucide/svelte/icons/images';
	import Search from '@lucide/svelte/icons/search';
	import Settings from '@lucide/svelte/icons/settings';
	import Briefcase from '@lucide/svelte/icons/briefcase';
	import Inbox from '@lucide/svelte/icons/inbox';
	import Receipt from '@lucide/svelte/icons/receipt';
	import ChartColumn from '@lucide/svelte/icons/chart-column';
	import DatabaseBackup from '@lucide/svelte/icons/database-backup';
	import Aperture from '@lucide/svelte/icons/aperture';
	import Smartphone from '@lucide/svelte/icons/smartphone';
	import Palette from '@lucide/svelte/icons/palette';
	import LogOut from '@lucide/svelte/icons/log-out';
	import Menu from '@lucide/svelte/icons/menu';
	import FeedbackHost from '#lib/components/admin/FeedbackHost.svelte';
	import CommandPalette from '#lib/components/admin/CommandPalette.svelte';
	import { onMount } from 'svelte';
	import { registerServiceWorker } from '#lib/push-client.js';
	import '#lib/components/admin/admin-ui.css';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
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

	const links = [
		{ href: '/admin', label: 'Dashboard', icon: LayoutDashboard, exact: true },
		{ href: '/admin/albums', label: 'Galleries', icon: Images, exact: false },
		{ href: '/admin/jobs', label: 'Jobs', icon: Briefcase, exact: false },
		{ href: '/admin/enquiries', label: 'Enquiries', icon: Inbox, exact: false },
		{ href: '/admin/invoices', label: 'Invoices', icon: Receipt, exact: false },
		{ href: '/admin/analytics', label: 'Analytics', icon: ChartColumn, exact: false },
		{ href: '/admin/lightroom', label: 'Lightroom', icon: Aperture, exact: false },
		{ href: '/admin/widgets', label: 'Widgets', icon: Smartphone, exact: false },
		{ href: '/admin/backups', label: 'Backups', icon: DatabaseBackup, exact: false },
		{ href: '/admin/appearance', label: 'Appearance', icon: Palette, exact: false },
		{ href: '/admin/settings', label: 'Settings', icon: Settings, exact: false }
	];

	const navLink =
		'flex min-h-10 w-full cursor-pointer items-center gap-3 rounded-md border-0 bg-transparent px-3 py-[0.55rem] text-left text-[0.88rem] text-muted-foreground no-underline transition-colors duration-200 ease-editorial hover:bg-surface hover:text-foreground';

	function active(href: string, exact: boolean) {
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
	<nav class="grid gap-[0.15rem]">
		<a class={navLink} href="/" target="_blank" rel="noopener">
			<House size={16} strokeWidth={1.5} /> Public homepage
		</a>
		<button type="button" class={navLink} onclick={openSearch}>
			<Search size={16} strokeWidth={1.5} /> Search
			<kbd
				class="ml-auto rounded-sm border border-border-strong px-[0.35rem] py-[0.1rem] font-sans text-[0.6875rem] tracking-[0.06em] text-subtle"
			>
				{shortcut}
			</kbd>
		</button>
		<Separator class="mx-3 my-[0.6rem] w-auto!" />
		{#each links as link (link.href)}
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
			</a>
		{/each}
	</nav>
	<form method="POST" action="/admin/logout" class="mt-auto border-t pt-4">
		<button class={navLink}><LogOut size={16} strokeWidth={1.5} /> Logout</button>
	</form>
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
		class="sticky top-0 hidden h-svh flex-col gap-8 border-r bg-elevated px-5 pt-8 pb-6 min-[960px]:flex"
	>
		{@render sidebar()}
	</aside>

	<!-- The drawer floats over the page, so it's Liquid Glass (regular: it's full of text). -->
	<Sheet.Root bind:open={menuOpen}>
		<Sheet.Content
			side="left"
			class="top-2! bottom-2! left-2! h-auto! gap-8 rounded-[calc(var(--radius)*1.5)] border bg-[var(--glass-fill)] px-5 pt-8 pb-6 min-[960px]:hidden"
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
