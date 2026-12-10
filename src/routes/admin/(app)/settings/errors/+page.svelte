<script lang="ts">
	import { invalidate } from '$app/navigation';
	import { page } from '$app/state';
	import Check from '@lucide/svelte/icons/check';
	import CircleCheckBig from '@lucide/svelte/icons/circle-check-big';
	import FlaskConical from '@lucide/svelte/icons/flask-conical';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import ActionMenu from '#lib/components/admin/ActionMenu.svelte';
	import { api, feedback } from '#lib/components/admin/feedback.svelte.js';
	import { formatDateTime, plural } from '#lib/utils.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Chip } from '#lib/components/ui/chip/index.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	let busy = $state<string | null>(null);

	const showFixed = $derived(page.url.searchParams.get('show') === 'fixed');
	const open = $derived(data.errors.filter((error) => !error.resolvedAt));
	const fixed = $derived(data.errors.filter((error) => error.resolvedAt));
	const shown = $derived(showFixed ? fixed : open);

	async function act(action: string, fields: Record<string, unknown> = {}, done?: string) {
		busy = `${action}:${fields.id ?? ''}`;
		try {
			await api('/admin/api/errors', { action, ...fields });
			await invalidate('admin:errors');
			if (done) feedback.toast(done);
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		} finally {
			busy = null;
		}
	}

	async function clearFixed() {
		const ok = await feedback.confirm({
			title: 'Clear fixed errors?',
			message: `${plural(fixed.length, 'kind')} of error marked fixed will be forgotten. If one happens again, it’s listed as new.`,
			confirmLabel: 'Clear Fixed',
			danger: true
		});
		if (ok) await act('clear-resolved', {}, 'Fixed errors cleared');
	}

	const observability = $derived([
		{
			label: 'Sentry-compatible reporting',
			on: data.observability.sentry,
			detail: data.observability.sentry
				? 'Every error is also sent to the service at SENTRY_DSN.'
				: 'Set SENTRY_DSN to send errors to Sentry, GlitchTip or Bugsink as well.'
		},
		{
			label: 'OpenTelemetry tracing',
			on: Boolean(data.observability.tracing),
			detail: data.observability.tracing
				? `Requests, page loads and form actions are traced to ${data.observability.tracing}.`
				: 'Set OTEL_EXPORTER_OTLP_ENDPOINT to send traces to any OpenTelemetry collector.'
		},
		{
			label: 'JSON logs',
			on: data.observability.jsonLogs,
			detail: data.observability.jsonLogs
				? 'The server’s log is written as JSON lines.'
				: 'Set LOG_FORMAT=json to write the server’s log as JSON lines for a log collector.'
		}
	]);
</script>

<svelte:head>
	<title>Errors — {data.settings.siteTitle}</title>
</svelte:head>

<header class="mb-8 flex max-w-[860px] flex-wrap items-end justify-between gap-4">
	<div>
		<p class="eyebrow">Settings</p>
		<h1 class="mt-2 mb-4 text-page-title">Errors</h1>
		<p class="muted max-w-[62ch] leading-[1.7]">
			Anything that went wrong, on the server or in a visitor’s browser, grouped by kind. Mark one
			fixed once you’ve dealt with it; it comes back if it happens again.
		</p>
	</div>
	<div class="flex items-center gap-1">
		{#if open.length}
			<Button
				onclick={() => act('resolve-all', {}, 'All marked fixed')}
				disabled={!!busy}
				variant="secondary"
				size="sm"
			>
				<Check size={14} /> Mark All Fixed
			</Button>
		{/if}
		<ActionMenu
			label="More for errors"
			items={[
				{
					label: 'Send a Test Error',
					icon: FlaskConical,
					onclick: () => act('test', {}, 'Test error sent')
				},
				{
					label: 'Clear Fixed Errors',
					icon: Trash2,
					onclick: clearFixed,
					danger: true,
					disabled: !fixed.length
				}
			]}
		/>
	</div>
</header>

<div class="grid max-w-[860px] gap-6">
	<nav class="flex flex-wrap gap-[0.4rem]" aria-label="Filter errors">
		<Chip href="/admin/settings/errors" data-sveltekit-noscroll active={!showFixed}>
			Open <span class="ml-[0.35rem] text-subtle">{open.length}</span>
		</Chip>
		<Chip href="/admin/settings/errors?show=fixed" data-sveltekit-noscroll active={showFixed}>
			Fixed <span class="ml-[0.35rem] text-subtle">{fixed.length}</span>
		</Chip>
	</nav>

	{#if shown.length}
		<ol class="m-0 grid list-none gap-3 p-0">
			{#each shown as error (error.id)}
				<li class="grid gap-3 rounded-md border bg-card p-[clamp(1rem,3vw,1.4rem)]">
					<div class="flex items-start gap-4 max-[560px]:flex-wrap">
						<div class="grid min-w-0 flex-1 gap-[0.35rem]">
							<div class="flex flex-wrap items-center gap-2">
								<Badge variant={error.source === 'server' ? 'destructive' : 'warning'}>
									{error.source === 'server' ? 'Server' : 'Browser'}
								</Badge>
								<span class="text-[0.78rem] text-subtle tabular-nums">
									{plural(error.count, 'time')} · last {formatDateTime(error.lastSeen)}
								</span>
							</div>
							<p class="m-0 font-serif text-[1.08rem] leading-[1.35] wrap-anywhere">
								<span class="text-muted-foreground">{error.name}:</span>
								{error.message}
							</p>
							{#if error.path}
								<p class="m-0 font-mono text-[0.78rem] wrap-anywhere text-subtle">
									{error.method ? `${error.method} ` : ''}{error.path}
								</p>
							{/if}
						</div>
						{#if error.resolvedAt}
							<Button
								onclick={() => act('reopen', { id: error.id }, 'Reopened')}
								disabled={!!busy}
								variant="ghost"
								size="sm"
							>
								<RotateCcw size={14} /> Reopen
							</Button>
						{:else}
							<Button
								onclick={() => act('resolve', { id: error.id }, 'Marked fixed')}
								disabled={!!busy}
								variant="secondary"
								size="sm"
							>
								{#if busy === `resolve:${error.id}`}<span class="spinner"></span>{:else}<Check
										size={14}
									/>{/if}
								Mark Fixed
							</Button>
						{/if}
					</div>
					<details class="group text-[0.82rem]">
						<summary
							class="cursor-pointer text-[0.6875rem] font-medium tracking-[0.14em] text-muted-foreground uppercase select-none hover:text-foreground"
						>
							Details
						</summary>
						<dl
							class="mt-3 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1 text-muted-foreground"
						>
							<dt class="text-subtle">First seen</dt>
							<dd class="m-0">{formatDateTime(error.firstSeen)}</dd>
							{#if error.resolvedAt}
								<dt class="text-subtle">Marked fixed</dt>
								<dd class="m-0">{formatDateTime(error.resolvedAt)}</dd>
							{/if}
							{#if error.userAgent}
								<dt class="text-subtle">Browser</dt>
								<dd class="m-0 wrap-anywhere">{error.userAgent}</dd>
							{/if}
						</dl>
						{#if error.stack}
							<pre
								class="mt-3 max-h-[320px] overflow-auto rounded-md border bg-surface p-3 text-[0.75rem] leading-[1.55] whitespace-pre">{error.stack}</pre>
						{/if}
					</details>
				</li>
			{/each}
		</ol>
	{:else}
		<div
			class="grid justify-items-center gap-[0.85rem] rounded-md border px-4 py-14 text-center text-muted-foreground"
		>
			<CircleCheckBig size={26} strokeWidth={1} />
			<h2 class="text-[1.5rem] text-foreground">
				{showFixed ? 'Nothing marked fixed' : 'Nothing has gone wrong'}
			</h2>
			<p>
				{showFixed
					? 'Errors you mark fixed are kept here until they happen again.'
					: 'Errors on the server or in visitors’ browsers will show here.'}
			</p>
		</div>
	{/if}

	<Card.Root tag="section" variant="panel">
		<Card.Header>
			<div>
				<h2>Observability</h2>
				<p class="hint">
					Sending errors, traces and logs to other tools, turned on with environment variables. See
					the README for each.
				</p>
			</div>
		</Card.Header>
		<ul class="m-0 list-none p-0">
			{#each observability as item (item.label)}
				<li class="flex items-start gap-4 border-b px-6 py-4 last:border-b-0 max-[520px]:px-4">
					<div class="grid min-w-0 flex-1 gap-[0.2rem]">
						<span class="text-[0.92rem]">{item.label}</span>
						<span class="hint m-0">{item.detail}</span>
					</div>
					<Badge variant={item.on ? 'success' : 'outline'}>{item.on ? 'On' : 'Off'}</Badge>
				</li>
			{/each}
		</ul>
	</Card.Root>
</div>
