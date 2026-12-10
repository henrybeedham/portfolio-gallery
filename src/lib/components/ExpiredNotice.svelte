<script lang="ts">
	import Clock from '@lucide/svelte/icons/clock';
	import Mail from '@lucide/svelte/icons/mail';
	import Phone from '@lucide/svelte/icons/phone';
	import { formatDateTime } from '#lib/utils.js';
	import { Button } from '#lib/components/ui/button/index.js';

	interface Props {
		title: string;
		expiresAt: string | null;
		contact: { email: string; phone: string };
	}

	let { title, expiresAt, contact }: Props = $props();
</script>

<main class="grid min-h-svh place-items-center px-(--gutter) py-12">
	<div
		class="fade-up grid w-[min(100%,520px)] justify-items-center gap-4 rounded-md border bg-card p-[clamp(2rem,5vw,3rem)] text-center"
	>
		<span class="mb-2 grid size-12 place-items-center rounded-sm border border-border-strong">
			<Clock size={18} strokeWidth={1.5} />
		</span>
		<p class="eyebrow">Gallery unavailable</p>
		<h1 class="text-[clamp(1.9rem,5vw,2.6rem)]">{title}</h1>
		<p class="muted">
			This gallery expired{expiresAt ? ` on ${formatDateTime(expiresAt)}` : ''} and is no longer available
			to view or download.
		</p>
		{#if contact.email || contact.phone}
			<div
				class="my-2 w-full border-y py-5 text-[0.92rem] text-muted-foreground [&_a]:border-b [&_a]:border-border-strong [&_a]:text-foreground [&_a]:no-underline"
			>
				<p>If you still need access to these photos, please get in touch.</p>
				<ul class="m-0 mt-[0.85rem] grid list-none justify-items-center gap-2 p-0">
					{#if contact.email}
						<li class="flex items-center gap-[0.6rem] text-foreground">
							<Mail size={15} strokeWidth={1.5} />
							<a href="mailto:{contact.email}">{contact.email}</a>
						</li>
					{/if}
					{#if contact.phone}
						<li class="flex items-center gap-[0.6rem] text-foreground">
							<Phone size={15} strokeWidth={1.5} />
							<a href="tel:{contact.phone.replace(/[^\d+]/g, '')}">{contact.phone}</a>
						</li>
					{/if}
				</ul>
			</div>
		{/if}
		<Button href="/">Return home</Button>
	</div>
</main>
