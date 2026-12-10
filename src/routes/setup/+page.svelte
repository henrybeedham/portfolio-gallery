<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import FolderInput from '@lucide/svelte/icons/folder-input';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import FeedbackHost from '#lib/components/admin/FeedbackHost.svelte';
	import StorageForm, {
		initialStorage,
		type StorageFormValue
	} from '#lib/components/admin/StorageForm.svelte';
	import PasskeySettings from '#lib/components/admin/PasskeySettings.svelte';
	import ThemePicker from '#lib/components/admin/ThemePicker.svelte';
	import FeatureToggles from '#lib/components/admin/FeatureToggles.svelte';
	import { ALL_FEATURES, type Features } from '#lib/features.js';
	import SchemePicker from '#lib/components/admin/appearance/SchemePicker.svelte';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import type { Scheme } from '#lib/types.js';
	import { sendInPieces } from '#lib/upload-pieces.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const STEPS = [
		{ id: 'code', label: 'Code' },
		{ id: 'start', label: 'Start' },
		{ id: 'account', label: 'Account' },
		{ id: 'storage', label: 'Storage' },
		{ id: 'passkey', label: 'Passkey' },
		{ id: 'features', label: 'Features' },
		{ id: 'site', label: 'Site' },
		{ id: 'look', label: 'Look' },
		{ id: 'done', label: 'Done' }
	] as const;

	const index = $derived(STEPS.findIndex((step) => step.id === data.step));
	let busy = $state(false);
	let restoreError = $state<string | null>(null);
	let fileInput = $state<HTMLInputElement>();

	// The look step's choices, kept as the owner picks so the scheme cards show the chosen theme.
	let theme = $state('');
	let scheme = $state<Scheme | ''>('system');
	$effect.pre(() => {
		if (data.step === 'look' && 'look' in data && data.look) {
			theme = data.look.theme;
			scheme = data.look.scheme;
		}
	});
	let features = $state<Features>({ ...ALL_FEATURES });
	$effect.pre(() => {
		if (data.step === 'features' && 'features' in data && data.features) {
			features = { ...data.features };
		}
	});
	let storageValue = $state<StorageFormValue>(initialStorage(null, false));
	$effect.pre(() => {
		if (data.step === 'storage' && 'storage' in data && data.storage) {
			storageValue = initialStorage(data.storage.current, data.serverless);
		}
	});

	const chosen = $derived(
		'look' in data && data.look
			? data.look.themes.find((summary) => summary.id === theme)
			: undefined
	);

	const submit = () => {
		busy = true;
		return async ({ update }: { update: (options?: { reset?: boolean }) => Promise<void> }) => {
			await update({ reset: false });
			busy = false;
		};
	};

	async function restore(file: File) {
		busy = true;
		restoreError = null;
		try {
			const result = await sendInPieces<{ next: string }>('/setup/restore', file);
			await goto(result.next, { invalidateAll: true });
		} catch (error) {
			restoreError = (error as Error).message;
		} finally {
			busy = false;
			if (fileInput) fileInput.value = '';
		}
	}

	const card =
		'fade-up w-[min(100vw-2rem,560px)] rounded-md border bg-card p-[clamp(1.75rem,6vw,3rem)]';
	const choice =
		'grid gap-2 rounded-md border p-5 text-left transition-[border-color,background-color] duration-300 ease-editorial hover:border-border-strong hover:bg-surface disabled:opacity-60';
</script>

<svelte:head>
	<title>Set up your site</title>
	<meta name="robots" content="noindex" />
</svelte:head>

{#if 'passkeys' in data}<FeedbackHost />{/if}

<main class="grid min-h-svh place-content-center justify-items-center gap-8 px-(--gutter) py-10">
	<div class={card}>
		<p class="eyebrow">Setting up · Step {index + 1} of {STEPS.length}</p>

		{#if data.step === 'code'}
			<h1 class="mt-[0.85rem] text-[2.4rem]">Welcome</h1>
			<p class="muted mt-3 leading-[1.7]">
				To show it’s you setting this site up, enter the setup code from the server’s log.
			</p>
			<p class="muted mt-3 text-[0.92rem] leading-[1.7]">
				{#if data.serverless}
					Find it in your host’s runtime logs (on Vercel, the project’s <strong>Logs</strong> tab). Reload
					this page if it has scrolled away: the code is printed again.
				{:else}
					Run <code>docker compose logs gallery</code>, or read <code>.setup-code</code> in the data folder.
				{/if}
			</p>
			<form class="mt-8 grid gap-5" method="POST" action="?/code" use:enhance={submit}>
				<Field.Field>
					<Field.Label for="code">Setup code</Field.Label>
					<Input
						id="code"
						name="code"
						autocomplete="off"
						autocapitalize="characters"
						spellcheck="false"
						placeholder="XXXX-XXXX-XXXX"
						class="font-mono tracking-[0.12em] uppercase"
						required
					/>
				</Field.Field>
				{#if form?.error}<Alert.Root role="alert" variant="destructive">
						{form.error}
					</Alert.Root>{/if}
				<Button type="submit" disabled={busy} variant="default">
					{#if busy}<span class="spinner"></span>{/if} Continue
				</Button>
			</form>
		{:else if data.step === 'start'}
			<h1 class="mt-[0.85rem] text-[2.4rem]">A new site, or one you have?</h1>
			<p class="muted mt-3 leading-[1.7]">
				Start empty, or bring a site across from somewhere else with one of its backups. A
				<code>gallery.db</code> from the earlier version of the app works too.
			</p>
			<div class="mt-8 grid gap-3">
				<a href="/setup?step=account" class={[choice, 'no-underline']}>
					<span class="flex items-center gap-2 text-foreground">
						<Sparkles size={16} strokeWidth={1.5} /> Start Fresh
					</span>
					<span class="text-[0.92rem] text-muted-foreground">
						Create your account, then add albums and photos.
					</span>
				</a>
				<input
					bind:this={fileInput}
					type="file"
					accept=".gz,.db,application/gzip"
					class="hidden"
					onchange={(event) => {
						const file = event.currentTarget.files?.[0];
						if (file) void restore(file);
					}}
				/>
				<button type="button" class={choice} disabled={busy} onclick={() => fileInput?.click()}>
					<span class="flex items-center gap-2 text-foreground">
						{#if busy}<span class="spinner"></span>{:else}<FolderInput
								size={16}
								strokeWidth={1.5}
							/>{/if} Restore a Backup
					</span>
					<span class="text-[0.92rem] text-muted-foreground">
						Albums, settings and everything else come across. Photos move separately, under Settings
						→ Storage.
					</span>
				</button>
				{#if restoreError}<Alert.Root role="alert" variant="destructive">
						{restoreError}
					</Alert.Root>{/if}
			</div>
		{:else if data.step === 'account'}
			<h1 class="mt-[0.85rem] text-[2.4rem]">Your account</h1>
			<p class="muted mt-3 leading-[1.7]">
				The one you’ll sign in to the admin area with. You can add a passkey next.
			</p>
			<form class="mt-8 grid gap-5" method="POST" action="?/account" use:enhance={submit}>
				<Field.Field>
					<Field.Label for="username">Username</Field.Label>
					<Input
						id="username"
						name="username"
						autocomplete="username"
						value={form && 'username' in form ? form.username : 'admin'}
						required
					/>
				</Field.Field>
				<Field.Field>
					<Field.Label for="password">Password</Field.Label>
					<Input
						id="password"
						type="password"
						name="password"
						autocomplete="new-password"
						minlength={10}
						required
					/>
					<Field.Description>At least 10 characters.</Field.Description>
				</Field.Field>
				<Field.Field>
					<Field.Label for="confirm">Password again</Field.Label>
					<Input
						id="confirm"
						type="password"
						name="confirm"
						autocomplete="new-password"
						minlength={10}
						required
					/>
				</Field.Field>
				{#if form?.error}<Alert.Root role="alert" variant="destructive">
						{form.error}
					</Alert.Root>{/if}
				<Button type="submit" disabled={busy} variant="default">
					{#if busy}<span class="spinner"></span>{/if} Create Account
				</Button>
			</form>
		{:else if data.step === 'storage' && 'storage' in data && data.storage}
			<h1 class="mt-[0.85rem] text-[2.4rem]">Where photos live</h1>
			<p class="muted mt-3 leading-[1.7]">
				Originals, thumbnails and backups. You can move them somewhere else later under Settings →
				Storage; if you restored a backup, point this at the bucket its photos were copied to.
			</p>
			<form
				class="mt-8 grid gap-6"
				method="POST"
				action="?/storage"
				use:enhance={({ formData }) => {
					for (const [name, value] of Object.entries(storageValue)) {
						formData.set(name, String(value));
					}
					return submit();
				}}
			>
				<StorageForm
					bind:value={storageValue}
					current={data.storage.current}
					serverless={data.serverless}
					blobInEnvironment={data.storage.blobInEnvironment}
				/>
				{#if form?.error}<Alert.Root role="alert" variant="destructive">
						{form.error}
					</Alert.Root>{/if}
				{#if form && 'warning' in form && form.warning}
					<Alert.Root role="status">{form.warning}</Alert.Root>
				{/if}
				<div class="flex flex-wrap justify-end gap-2">
					{#if form && 'warning' in form && form.warning}
						<Button href="/setup?step=passkey" variant="ghost">Continue Anyway</Button>
					{/if}
					<Button type="submit" disabled={busy} variant="default">
						{#if busy}<span class="spinner"></span> Testing{:else}Test and Continue{/if}
						<ArrowRight size={14} />
					</Button>
				</div>
			</form>
		{:else if data.step === 'passkey' && 'passkeys' in data}
			<h1 class="mt-[0.85rem] text-[2.4rem]">Add a passkey</h1>
			<p class="muted mt-3 leading-[1.7]">
				Sign in with Face ID, Touch ID, Windows Hello or a password manager instead of typing your
				password. You can add more, or remove this one, under Settings → Sign-in.
			</p>
			<div class="mt-8">
				<PasskeySettings passkeys={data.passkeys} />
			</div>
			<div class="mt-8 flex flex-wrap justify-end gap-2">
				<Button href="/setup?step=features" variant="default">
					{data.passkeys.length ? 'Continue' : 'Skip for Now'}
					<ArrowRight size={14} />
				</Button>
			</div>
		{:else if data.step === 'features' && 'features' in data}
			<h1 class="mt-[0.85rem] text-[2.4rem]">What you’ll use</h1>
			<p class="muted mt-3 leading-[1.7]">
				Galleries are always on. Turn off anything you won’t use, and it’s left out of the admin and
				the site. Change your mind any time under Settings → Features.
			</p>
			<form class="mt-8 grid gap-8" method="POST" action="?/features" use:enhance={submit}>
				<FeatureToggles bind:features />
				<div class="flex flex-wrap justify-end gap-2">
					<Button type="submit" disabled={busy} variant="default">
						{#if busy}<span class="spinner"></span>{/if} Continue <ArrowRight size={14} />
					</Button>
				</div>
			</form>
		{:else if data.step === 'site' && 'site' in data}
			<h1 class="mt-[0.85rem] text-[2.4rem]">About the site</h1>
			<p class="muted mt-3 leading-[1.7]">All of this can be changed later under Settings.</p>
			<form class="mt-8 grid gap-5" method="POST" action="?/site" use:enhance={submit}>
				<Field.Field>
					<Field.Label for="siteTitle">Site name</Field.Label>
					<Input id="siteTitle" name="siteTitle" value={data.site.siteTitle} required />
					<Field.Description>
						Shown in the header and page titles; its initials become the site’s icon.
					</Field.Description>
				</Field.Field>
				{#if data.features.invoices}
					<Field.Field>
						<Field.Label for="ownerName">Your name</Field.Label>
						<Input
							id="ownerName"
							name="ownerName"
							autocomplete="name"
							value={data.site.ownerName}
						/>
						<Field.Description>Put on the invoices you send.</Field.Description>
					</Field.Field>
				{/if}
				<Field.Field>
					<Field.Label for="contactEmail">Contact email</Field.Label>
					<Input
						id="contactEmail"
						name="contactEmail"
						type="email"
						autocomplete="email"
						value={data.site.contactEmail}
					/>
					<Field.Description>
						For visitors, on the homepage. Leave it empty to keep it off.
					</Field.Description>
				</Field.Field>
				{#if form?.error}<Alert.Root role="alert" variant="destructive">
						{form.error}
					</Alert.Root>{/if}
				<div class="flex flex-wrap justify-end gap-2">
					<Button href="/setup?step=look" variant="ghost">Skip</Button>
					<Button type="submit" disabled={busy} variant="default">
						{#if busy}<span class="spinner"></span>{/if} Continue <ArrowRight size={14} />
					</Button>
				</div>
			</form>
		{:else if data.step === 'look' && 'look' in data}
			<h1 class="mt-[0.85rem] text-[2.4rem]">How it looks</h1>
			<p class="muted mt-3 leading-[1.7]">
				Pick a theme. Fonts, colours and spacing can be fine-tuned under Settings → Appearance, and
				any album can have a look of its own.
			</p>
			<form class="mt-8 grid gap-6" method="POST" action="?/look" use:enhance={submit}>
				<ThemePicker
					themes={data.look.themes}
					name="theme"
					bind:value={theme}
					scheme={scheme || 'system'}
					compact
				/>
				<Field.Field>
					<Field.Label>Light or dark</Field.Label>
					<SchemePicker name="scheme" bind:value={scheme} theme={chosen} />
				</Field.Field>
				{#if form?.error}<Alert.Root role="alert" variant="destructive">
						{form.error}
					</Alert.Root>{/if}
				<div class="flex flex-wrap justify-end gap-2">
					<Button href="/setup?step=done" variant="ghost">Skip</Button>
					<Button type="submit" disabled={busy} variant="default">
						{#if busy}<span class="spinner"></span>{/if} Continue <ArrowRight size={14} />
					</Button>
				</div>
			</form>
		{:else if data.step === 'done'}
			<h1 class="mt-[0.85rem] text-[2.4rem]">You’re all set</h1>
			<p class="muted mt-3 leading-[1.7]">
				Next, make your first album and upload some photos. Albums listed on the homepage make up
				your portfolio; the rest are private galleries you share by link, with a password or an
				expiry date if you like.
			</p>
			<form class="mt-8 grid" method="POST" action="?/finish" use:enhance={submit}>
				<Button type="submit" disabled={busy} variant="default">
					{#if busy}<span class="spinner"></span>{/if} Open the Admin <ArrowRight size={14} />
				</Button>
			</form>
		{/if}
	</div>

	<ol
		class="m-0 flex list-none flex-wrap justify-center gap-x-5 gap-y-2 p-0"
		aria-label="Setup steps"
	>
		{#each STEPS as step, i (step.id)}
			<li
				class={[
					'label-caps',
					i === index ? 'text-highlight' : i < index ? 'text-muted-foreground' : 'text-subtle'
				]}
				aria-current={i === index ? 'step' : undefined}
			>
				{step.label}
			</li>
		{/each}
	</ol>
</main>
