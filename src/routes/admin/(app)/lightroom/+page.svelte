<script lang="ts">
	import { invalidate } from '$app/navigation';
	import Download from '@lucide/svelte/icons/download';
	import Copy from '@lucide/svelte/icons/copy';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import { api, feedback } from '#lib/components/admin/feedback.svelte.js';
	import { formatDateTime } from '#lib/utils.js';
	import type { PageProps } from './$types';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';

	let { data }: PageProps = $props();

	let name = $state('Lightroom');
	let creating = $state(false);
	/** The token just made: shown once, then gone for good. */
	let fresh = $state<string | null>(null);

	async function copy(text: string, what: string) {
		try {
			await navigator.clipboard.writeText(text);
			feedback.toast(`${what} copied`);
		} catch {
			feedback.toast(
				`Couldn’t copy the ${what.toLowerCase()}. Select it and copy it by hand.`,
				'error'
			);
		}
	}

	async function create(event: SubmitEvent) {
		event.preventDefault();
		creating = true;
		try {
			const result = await api<{ token: string }>('/admin/api/lightroom', {
				action: 'create-token',
				name
			});
			fresh = result.token;
			await invalidate('admin:lightroom');
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		} finally {
			creating = false;
		}
	}

	async function revoke(token: (typeof data.tokens)[number]) {
		const ok = await feedback.confirm({
			title: `Revoke “${token.name}”?`,
			message:
				'Anything using this token, such as Lightroom, stops being able to publish until you give it a new one.',
			confirmLabel: 'Revoke Token',
			danger: true
		});
		if (!ok) return;
		try {
			await api('/admin/api/lightroom', { action: 'revoke-token', id: token.id });
			await invalidate('admin:lightroom');
			feedback.toast(`Revoked “${token.name}”`);
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		}
	}
</script>

<svelte:head>
	<title>Lightroom — {data.settings.siteTitle}</title>
</svelte:head>

<header class="mb-8 max-w-[760px]">
	<p class="eyebrow">Apps</p>
	<h1 class="mt-2 mb-4 text-page-title">Lightroom Classic</h1>
	<p class="muted leading-[1.7]">
		Publish straight from Lightroom. Each collection in the Gallery publish service becomes an album
		here, and edits you make later go up with one click on Publish.
	</p>
</header>

<div class="grid max-w-[760px] gap-6">
	<Card.Root tag="section">
		<Card.Header>
			<p class="eyebrow">Step 1</p>
			<h2>Install the plugin</h2>
		</Card.Header>
		<div>
			<Button href="/admin/lightroom/plugin.zip" download variant="default">
				<Download size={14} /> Download Plugin
			</Button>
		</div>
		<ol class="m-0 grid gap-[0.6rem] pl-[1.2rem] leading-[1.6] text-muted-foreground">
			<li>
				Unzip it and move <code class="font-mono text-[0.86em]">GalleryPublisher.lrplugin</code> somewhere
				it can stay, such as your Documents folder. Lightroom loads it from there each time.
			</li>
			<li>In Lightroom Classic, choose File → Plug-in Manager, click Add and choose the folder.</li>
		</ol>
		<p class="hint">
			This site’s address is already filled in. It works with Lightroom Classic 6 and later.
		</p>
		<p class="hint">
			Once it’s installed, the plugin keeps itself up to date. When the site has a newer version,
			its publish service settings offer Install Update, and Lightroom asks once after a publish.
			Restart Lightroom afterwards to use it. Copies downloaded before this was added need
			downloading again once.
		</p>
	</Card.Root>

	<Card.Root tag="section">
		<Card.Header>
			<p class="eyebrow">Step 2</p>
			<h2>Make a token</h2>
			<p class="hint">
				A token lets Lightroom publish without your password. It can do anything you can, so make
				one for each computer and revoke any you stop using.
			</p>
		</Card.Header>

		{#if fresh}
			<div class="grid gap-2 rounded-md border border-success/50 bg-success-soft p-4">
				<label
					class="text-[0.7rem] font-medium tracking-[0.16em] text-muted-foreground uppercase"
					for="token"
				>
					Your new token
				</label>
				<div class="flex gap-2 max-[520px]:flex-wrap [&_input]:min-w-0 [&_input]:flex-1">
					<Input
						id="token"
						readonly
						value={fresh}
						onfocus={(event) => event.currentTarget.select()}
						class="font-mono text-[0.86em]"
					/>
					<Button onclick={() => copy(fresh!, 'Token')} variant="default">
						<Copy size={14} /> Copy
					</Button>
				</div>
				<p class="hint">
					Paste it into Lightroom now. It won’t be shown again; if you lose it, make another.
				</p>
			</div>
		{/if}

		<form
			class="flex gap-2 max-[520px]:flex-wrap [&_input]:min-w-0 [&_input]:flex-1"
			onsubmit={create}
		>
			<Input
				bind:value={name}
				aria-label="Token name"
				placeholder="Lightroom on the MacBook"
				maxlength={100}
			/>
			<Button type="submit" disabled={creating} variant="secondary">
				{#if creating}<span class="spinner"></span>{:else}<KeyRound size={14} />{/if} Make Token
			</Button>
		</form>

		{#if data.tokens.length}
			<div class="rounded-md border">
				<Table.Root>
					<Table.Header>
						<Table.Row>
							<Table.Head>Name</Table.Head>
							<Table.Head>Made</Table.Head>
							<Table.Head>Last used</Table.Head>
							<Table.Head class="w-px whitespace-nowrap">
								<span class="visually-hidden">Actions</span>
							</Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each data.tokens as token (token.id)}
							<Table.Row>
								<Table.Cell>{token.name}</Table.Cell>
								<Table.Cell class="text-[0.82rem] whitespace-nowrap text-muted-foreground">
									{formatDateTime(token.createdAt)}
								</Table.Cell>
								<Table.Cell class="text-[0.82rem] whitespace-nowrap text-muted-foreground">
									{token.lastUsedAt ? formatDateTime(token.lastUsedAt) : 'Not yet'}
								</Table.Cell>
								<Table.Cell class="w-px whitespace-nowrap">
									<Button
										onclick={() => revoke(token)}
										title="Revoke"
										aria-label="Revoke {token.name}"
										variant="ghostDestructive"
										size="icon"
									>
										<Trash2 size={15} strokeWidth={1.5} />
									</Button>
								</Table.Cell>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			</div>
		{/if}
	</Card.Root>

	<Card.Root tag="section">
		<Card.Header>
			<p class="eyebrow">Step 3</p>
			<h2>Set up the publish service</h2>
		</Card.Header>
		<ol class="m-0 grid gap-[0.6rem] pl-[1.2rem] leading-[1.6] text-muted-foreground">
			<li>In the Library’s Publish Services panel, click Set Up next to Gallery.</li>
			<li>
				Check the site address, paste your token and click Test Connection. Choose the JPEG quality
				and size you want clients to download, then Save.
			</li>
			<li>
				Right-click Gallery and choose Create Album. {data.settings.features.jobs
					? 'Pick a job to link it to, or an album that’s already here.'
					: 'Pick an album that’s already here, or leave it to make a new one.'} Drag photos in and click
				Publish.
			</li>
		</ol>
		<Field.Field>
			<Field.Label for="address">Site address</Field.Label>
			<div class="flex gap-2 max-[520px]:flex-wrap [&_input]:min-w-0 [&_input]:flex-1">
				<Input
					id="address"
					readonly
					value={data.origin}
					onfocus={(event) => event.currentTarget.select()}
				/>
				<Button onclick={() => copy(data.origin, 'Address')} variant="secondary">
					<Copy size={14} /> Copy
				</Button>
			</div>
		</Field.Field>
	</Card.Root>

	<Card.Root tag="section">
		<Card.Header>
			<h2>How it behaves</h2>
		</Card.Header>
		<ul class="m-0 grid gap-[0.6rem] pl-[1.2rem] leading-[1.6] text-muted-foreground">
			<li>
				Republishing an edited photo replaces it in place, keeping its link, tags and download
				count.
			</li>
			<li>
				When only a photo’s keywords, caption or capture time changed, republishing doesn’t render
				or upload it again: the new details are read from the catalogue. The file people download
				keeps its old embedded details until the photo is next edited.
			</li>
			<li>Removing a photo from the collection deletes it from the album.</li>
			<li>Renaming the collection renames the album. Its web address stays the same.</li>
			<li>
				Deleting the collection leaves the album here. Delete it from Galleries if you mean to.
			</li>
			<li>Keywords become the album’s tags, as with any upload.</li>
			{#if data.settings.features.jobs}
				<li>A linked job is marked delivered once its album is public and has photos in it.</li>
			{/if}
		</ul>
	</Card.Root>
</div>
