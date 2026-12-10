<script lang="ts">
	import Menu from '@lucide/svelte/icons/menu';
	import X from '@lucide/svelte/icons/x';
	import { fade } from 'svelte/transition';

	interface Props {
		title: string;
		/** `overlay` starts transparent over the hero and gains a background once scrolled. */
		mode?: 'overlay' | 'sticky';
		/** Signed in as the admin: adds a link to the dashboard. */
		isAdmin?: boolean;
	}

	let { title, mode = 'sticky', isAdmin = false }: Props = $props();

	let scrollY = $state(0);
	let open = $state(false);
	const solid = $derived(mode === 'sticky' || scrollY > 40 || open);

	const links = [
		{ href: '/#work', label: 'Work' },
		{ href: '/#about', label: 'About' }
	];

	const linkClass =
		'relative text-[0.7rem] font-medium tracking-[0.22em] text-foreground uppercase no-underline';
	// With a rule that draws in from the left on hover.
	const underlined = `${linkClass} after:absolute after:inset-x-0 after:-bottom-1.5 after:h-px after:origin-right after:scale-x-0 after:bg-current after:transition-transform after:duration-350 after:ease-editorial after:content-[''] hover:after:origin-left hover:after:scale-x-100`;
</script>

<svelte:window bind:scrollY />

<header
	class={[
		'top-0 right-0 left-0 z-50 border-b [transition:background-color_0.45s_var(--ease),border-color_0.45s_var(--ease),backdrop-filter_0.45s_var(--ease)]',
		mode === 'overlay' ? 'fixed' : 'sticky',
		// Liquid Glass once the page scrolls under it.
		solid ? 'border-(--glass-edge) glass-surface' : 'border-transparent'
	]}
>
	<div class="container flex h-(--header-height) items-center justify-between gap-6">
		<a
			class="truncate font-serif text-[clamp(1.05rem,2vw,1.3rem)] tracking-[0.01em] no-underline"
			href="/"
			onclick={() => (open = false)}
		>
			{title}
		</a>
		<nav aria-label="Main">
			<ul
				class="m-0 flex list-none items-center gap-[clamp(1.25rem,3vw,2.75rem)] p-0 max-sm:hidden"
			>
				{#each links as link (link.href)}
					<li><a class={underlined} href={link.href}>{link.label}</a></li>
				{/each}
				{#if isAdmin}
					<li><a class={underlined} href="/admin">Dashboard</a></li>
				{/if}
			</ul>
			<button
				class="hidden size-10 cursor-pointer place-items-center border-0 bg-transparent max-sm:grid"
				onclick={() => (open = !open)}
				aria-expanded={open}
				aria-label={open ? 'Close menu' : 'Open menu'}
			>
				{#if open}<X size={20} strokeWidth={1.5} />{:else}<Menu size={20} strokeWidth={1.5} />{/if}
			</button>
		</nav>
	</div>
	{#if open}
		<ul
			class="m-0 hidden list-none px-(--gutter) pt-2 pb-6 max-sm:block [&>li]:border-t"
			transition:fade={{ duration: 180 }}
		>
			{#each links as link (link.href)}
				<li>
					<a class="{linkClass} block py-4" href={link.href} onclick={() => (open = false)}>
						{link.label}
					</a>
				</li>
			{/each}
			{#if isAdmin}
				<li><a class="{linkClass} block py-4" href="/admin">Dashboard</a></li>
			{/if}
		</ul>
	{/if}
</header>
