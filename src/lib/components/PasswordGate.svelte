<script lang="ts">
	import { enhance } from '$app/forms';
	import Lock from '@lucide/svelte/icons/lock';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';

	interface Props {
		title: string;
		siteTitle: string;
		error?: string | null;
		next?: string;
	}

	let { title, siteTitle, error = null, next = '' }: Props = $props();
	let submitting = $state(false);
</script>

<main class="relative grid min-h-svh place-items-center px-(--gutter) pt-20 pb-12">
	<Button href="/" variant="link" class="absolute top-7 left-(--gutter)">
		<ArrowLeft size={14} />
		{siteTitle}
	</Button>
	<div
		class="fade-up grid w-[min(100%,460px)] justify-items-center gap-4 rounded-md border bg-card p-[clamp(2rem,5vw,3rem)] text-center"
	>
		<span class="mb-2 grid size-12 place-items-center rounded-sm border border-border-strong">
			<Lock size={18} strokeWidth={1.5} />
		</span>
		<p class="eyebrow">Private gallery</p>
		<h1 class="text-[clamp(1.9rem,5vw,2.6rem)]">{title}</h1>
		<p class="muted text-[0.92rem]">
			This gallery is password protected. Please enter the password you were given to view and
			download the photos.
		</p>
		<form
			class="mt-3 grid w-full gap-3"
			method="POST"
			action="?/unlock"
			use:enhance={() => {
				submitting = true;
				return async ({ update }) => {
					await update();
					submitting = false;
				};
			}}
		>
			<input type="hidden" name="next" value={next} />
			<label class="visually-hidden" for="gallery-password">Password</label>
			<Input
				id="gallery-password"
				type="password"
				name="password"
				placeholder="Password"
				autocomplete="current-password"
				required
			/>
			<Button type="submit" disabled={submitting} variant="accent">
				{#if submitting}<span class="spinner"></span>{/if}
				View Gallery
			</Button>
		</form>
		{#if error}
			<Alert.Root role="alert" variant="destructive" class="w-full">{error}</Alert.Root>
		{/if}
	</div>
</main>
