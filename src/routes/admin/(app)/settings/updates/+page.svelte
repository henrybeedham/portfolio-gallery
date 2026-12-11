<script lang="ts">
	import { invalidate } from '$app/navigation';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import { api, feedback } from '#lib/components/admin/feedback.svelte.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { formatDateTime } from '#lib/utils.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const status = $derived(data.status);
	let busy = $state<'connect' | 'check' | 'update' | 'disconnect' | null>(null);
	let token = $state('');
	let problem = $state<string | null>(null);

	async function send(action: 'connect' | 'check' | 'update' | 'disconnect', body = {}) {
		busy = action;
		problem = null;
		try {
			await api('/admin/api/updates', { action, ...body });
			await invalidate('admin:updates');
			return true;
		} catch (error) {
			problem = (error as Error).message;
			return false;
		} finally {
			busy = null;
		}
	}

	async function connect(event: SubmitEvent) {
		event.preventDefault();
		if (await send('connect', { token })) token = '';
	}

	async function update() {
		if (status.state !== 'available') return;
		const ok = await feedback.confirm({
			title: 'Update to the latest version?',
			message: `One commit is added to ${status.repo}, changing ${status.files} ${status.files === 1 ? 'file' : 'files'}, and Vercel deploys it in a few minutes. The site carries on meanwhile, and the database is backed up before anything in it changes. Changes you’ve made to the code in your copy are replaced.`,
			confirmLabel: 'Update'
		});
		if (ok && (await send('update'))) feedback.toast('Updated. Vercel is deploying it.');
	}

	async function disconnect() {
		const ok = await feedback.confirm({
			title: 'Forget the GitHub token?',
			message:
				'The site stops checking for updates until a token is added again. You can also delete the token on GitHub.',
			confirmLabel: 'Forget Token',
			danger: true
		});
		if (ok) await send('disconnect');
	}

	// While Vercel builds the update, look again now and then until it's live.
	$effect(() => {
		if (status.state !== 'deploying') return;
		const timer = setInterval(() => invalidate('admin:updates'), 20_000);
		return () => clearInterval(timer);
	});

	const checked = $derived('checkedAt' in status ? formatDateTime(status.checkedAt) : null);
</script>

<svelte:head>
	<title>Updates — {data.settings.siteTitle}</title>
</svelte:head>

<header class="mb-9">
	<p class="eyebrow">Settings</p>
	<h1 class="mt-2 text-page-title">Updates</h1>
</header>

<div class="grid max-w-[860px] gap-6">
	{#if status.state === 'upstream'}
		<Card.Root tag="section">
			<Card.Header>
				<h2>Deployed from the original repository</h2>
				<p class="hint">
					This site deploys from {status.repo} itself, so every push to it is deployed. There’s nothing
					to update here.
				</p>
			</Card.Header>
		</Card.Root>
	{:else if status.state === 'disconnected'}
		<Card.Root tag="section">
			<Card.Header>
				<h2>Connect to GitHub</h2>
				<p class="hint">
					This site was deployed from {status.repo}, a copy of the gallery’s code. To bring it up to
					date, the site needs a GitHub token that can change that repository. It’s set up once.
				</p>
			</Card.Header>
			<ol class="mb-6 grid list-decimal gap-3 pl-5 leading-[1.7]">
				<li>
					<a href={status.tokenUrl} target="_blank" rel="noopener">Create a token on GitHub</a>. The
					form is filled in: under Repository access, choose Only select repositories and pick
					<strong>{status.repo}</strong>, then Generate token.
				</li>
				<li>Copy the token and paste it here.</li>
			</ol>
			<form class="grid gap-5" onsubmit={connect}>
				<Field.Field>
					<Field.Label for="update-token">Token</Field.Label>
					<Input
						id="update-token"
						type="password"
						bind:value={token}
						placeholder="github_pat_…"
						autocomplete="off"
						spellcheck="false"
						aria-invalid={problem ? true : undefined}
					/>
					<Field.Description>
						Kept in the database. Backups leave it out. It can only reach the repositories you pick.
					</Field.Description>
				</Field.Field>
				{#if problem}<p class="error-text" role="alert">{problem}</p>{/if}
				<div class="flex justify-end">
					<Button type="submit" variant="default" disabled={!!busy || !token.trim()}>
						{#if busy === 'connect'}<span class="spinner"></span>{/if} Connect
					</Button>
				</div>
			</form>
		</Card.Root>
	{:else}
		<Card.Root tag="section">
			{#if status.state === 'pull'}
				<Card.Header>
					<h2>A new version is available</h2>
					<p class="hint">
						The latest version is from {formatDateTime(status.latest.date)}. To update, pull the new
						image and restart, in the folder with <code>docker-compose.yml</code>:
					</p>
				</Card.Header>
				<pre class="mb-5 overflow-x-auto rounded-sm border bg-muted px-4 py-3 text-[0.8rem]"><code
						>docker compose pull && docker compose up -d</code
					></pre>
				<p class="hint mb-5">
					The database is backed up before anything in it changes. What’s new:
				</p>
				<ul class="mb-2 grid list-none gap-[0.6rem] pl-0">
					{#each status.changes as change (change.sha)}
						<li class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
							<a href={change.url} target="_blank" rel="noopener" class="min-w-0">
								{change.message}
							</a>
							<span class="hint whitespace-nowrap">{formatDateTime(change.date)}</span>
						</li>
					{/each}
					{#if status.more > 0}
						<li class="hint">and {status.more} more</li>
					{/if}
				</ul>
			{:else if status.state === 'available'}
				<Card.Header>
					<h2>An update is available</h2>
					<p class="hint">
						The latest version is from {formatDateTime(status.latest.date)}. Updating changes {status.files}
						{status.files === 1 ? 'file' : 'files'} in {status.repo}, and Vercel deploys it.
					</p>
				</Card.Header>
				<ul class="mb-2 grid list-none gap-[0.6rem] pl-0">
					{#each status.changes.length ? status.changes : [status.latest] as change (change.sha)}
						<li class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
							<a href={change.url} target="_blank" rel="noopener" class="min-w-0">
								{change.message}
							</a>
							<span class="hint whitespace-nowrap">{formatDateTime(change.date)}</span>
						</li>
					{/each}
					{#if status.more > 0}
						<li class="hint">and {status.more} more</li>
					{/if}
				</ul>
			{:else if status.state === 'deploying'}
				<Card.Header>
					<h2>Deploying</h2>
					<p class="hint">
						{status.repo} is up to date, and Vercel is building it. It goes live in a few minutes; this
						page checks every 20 seconds. If it doesn’t, look at the project’s Deployments on Vercel.
					</p>
				</Card.Header>
			{:else if status.state === 'current'}
				<Card.Header>
					<h2 class="flex items-center gap-2">
						<CircleCheck size={20} strokeWidth={1.5} class="text-success" /> Up to date
					</h2>
					{#if status.version}
						<p class="hint">
							The latest version, from {formatDateTime(status.version.date)}:
							<a href={status.version.url} target="_blank" rel="noopener">
								{status.version.message}
							</a>
						</p>
					{/if}
				</Card.Header>
			{:else if status.state === 'error'}
				<Card.Header>
					<h2>Couldn’t check for updates</h2>
				</Card.Header>
				<Alert.Root variant="destructive" role="status">{status.message}</Alert.Root>
			{/if}

			{#if problem}
				<Alert.Root class="mt-5" variant="destructive" role="alert">{problem}</Alert.Root>
			{/if}

			<div class="mt-6 flex flex-wrap items-center justify-between gap-3">
				<p class="hint">
					{#if checked}Checked {checked}{/if}
				</p>
				<div class="flex flex-wrap gap-2">
					<Button onclick={() => send('check')} disabled={!!busy}>
						{#if busy === 'check'}<span class="spinner"></span>{:else}<RefreshCw
								size={14}
								strokeWidth={1.5}
							/>{/if}
						Check Again
					</Button>
					{#if status.state === 'available'}
						<Button variant="default" onclick={update} disabled={!!busy}>
							{#if busy === 'update'}<span class="spinner"></span>{/if} Update Now
						</Button>
					{/if}
				</div>
			</div>
		</Card.Root>

		{#if !data.image}
			<Card.Root tag="section">
				<Card.Header>
					<h2>GitHub</h2>
					<p class="hint">
						Updates are written to
						<a href="https://github.com/{status.repo}" target="_blank" rel="noopener">
							{status.repo}<ExternalLink size={12} strokeWidth={1.5} class="ml-1 inline" />
						</a>
						with the token you added. Anything you change in <code>.github</code> there is left alone.
					</p>
				</Card.Header>
				<div class="flex justify-end">
					<Button variant="secondary" onclick={disconnect} disabled={!!busy}>
						{#if busy === 'disconnect'}<span class="spinner"></span>{/if} Forget Token
					</Button>
				</div>
			</Card.Root>
		{/if}
	{/if}
</div>
