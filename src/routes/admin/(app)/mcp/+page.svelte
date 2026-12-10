<script lang="ts">
	import { invalidate } from '$app/navigation';
	import Copy from '@lucide/svelte/icons/copy';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import { api, feedback } from '#lib/components/admin/feedback.svelte.js';
	import { formatDateTime } from '#lib/utils.js';
	import type { PageProps } from './$types';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Segmented } from '#lib/components/ui/segmented/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';

	let { data }: PageProps = $props();

	let name = $state('');
	let creating = $state(false);
	/** The token just made: shown once, then gone for good. */
	let fresh = $state<string | null>(null);

	type Client = 'claude' | 'codex' | 'json';
	let client = $state<Client>('claude');

	const token = $derived(fresh ?? 'gal_YOUR_TOKEN');

	/** How to add the server to each kind of app, with the token filled in once there is one. */
	const setup = $derived<Record<Client, { intro: string; code: string }>>({
		claude: {
			intro: 'Run this in a terminal. It adds the server for every project.',
			code: `claude mcp add --transport http --scope user gallery ${data.endpoint} \\\n  --header "Authorization: Bearer ${token}"`
		},
		codex: {
			intro:
				'Add this to ~/.codex/config.toml, and set GALLERY_MCP_TOKEN in your shell profile so the token stays out of the file.',
			code: `[mcp_servers.gallery]\nurl = "${data.endpoint}"\nbearer_token_env_var = "GALLERY_MCP_TOKEN"\n\n# In ~/.zshrc or similar:\nexport GALLERY_MCP_TOKEN="${token}"`
		},
		json: {
			intro:
				'Most other apps (Cursor, VS Code, Windsurf, Zed and so on) read a JSON file like this. Check where your app keeps it.',
			code: JSON.stringify(
				{
					mcpServers: {
						gallery: { url: data.endpoint, headers: { Authorization: `Bearer ${token}` } }
					}
				},
				null,
				2
			)
		}
	});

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
			const result = await api<{ token: string }>('/admin/api/mcp', {
				action: 'create-token',
				name: name.trim() || 'MCP'
			});
			fresh = result.token;
			name = '';
			await invalidate('admin:mcp');
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		} finally {
			creating = false;
		}
	}

	async function revoke(item: (typeof data.tokens)[number]) {
		const ok = await feedback.confirm({
			title: `Disconnect “${item.name}”?`,
			message: 'The app loses access straight away. Connect it again to use it.',
			confirmLabel: 'Disconnect',
			danger: true
		});
		if (!ok) return;
		try {
			await api('/admin/api/mcp', { action: 'revoke-token', id: item.id });
			await invalidate('admin:mcp');
			feedback.toast(`Disconnected “${item.name}”`);
		} catch (error) {
			feedback.toast((error as Error).message, 'error');
		}
	}
</script>

<svelte:head>
	<title>MCP — {data.settings.siteTitle}</title>
</svelte:head>

<header class="head">
	<p class="eyebrow">Apps</p>
	<h1>MCP</h1>
	<p class="muted intro">
		Use the site from AI assistants that support MCP, the Model Context Protocol: Claude, ChatGPT,
		Codex, Cursor and others. They can look things up and make changes for you, such as finding
		unpaid invoices, making a gallery for a new job or sorting photos into sections. They can’t
		delete anything.
	</p>
</header>

<div class="steps">
	<Card.Root tag="section">
		<Card.Header>
			<h2>Server address</h2>
			<p class="hint">Every app needs this. It must be reachable from the app, so use https.</p>
		</Card.Header>
		<div class="copy-row">
			<Input value={data.endpoint} readonly aria-label="Server address" />
			<Button onclick={() => copy(data.endpoint, 'Address')} variant="default">
				<Copy size={14} strokeWidth={1.5} /> Copy
			</Button>
		</div>
	</Card.Root>

	<Card.Root tag="section">
		<Card.Header>
			<p class="eyebrow">Apps that sign in</p>
			<h2>Add it as a connector</h2>
		</Card.Header>
		<p class="muted">
			Apps such as Claude (on the web, desktop and phone) and ChatGPT add a server as a custom
			connector: give it the address above and nothing else. The app sends you here to sign in and
			allow it, and appears under Connected apps below. Codex can do the same with
			<code>codex mcp login gallery</code> once the server is in its config.
		</p>
	</Card.Root>

	<Card.Root tag="section">
		<Card.Header>
			<p class="eyebrow">Apps that take a token</p>
			<h2>Make a token</h2>
			<p class="hint">
				For terminal and editor apps such as Claude Code, Codex and Cursor. A token can do what the
				connector can; make one for each app, so you can disconnect them separately.
			</p>
		</Card.Header>

		<form class="copy-row" onsubmit={create}>
			<Input
				bind:value={name}
				aria-label="Token name"
				placeholder="Which app, e.g. Claude Code"
				maxlength={100}
			/>
			<Button type="submit" disabled={creating} variant="secondary">
				{#if creating}<span class="spinner"></span>{:else}<KeyRound
						size={14}
						strokeWidth={1.5}
					/>{/if} Make Token
			</Button>
		</form>

		{#if fresh}
			<div class="fresh">
				<span class="fresh-label">Your new token</span>
				<code class="token">{fresh}</code>
				<div>
					<Button onclick={() => copy(fresh!, 'Token')} variant="secondary" size="sm">
						<Copy size={14} strokeWidth={1.5} /> Copy Token
					</Button>
				</div>
				<p class="hint">It won’t be shown again. The setup below has it filled in.</p>
			</div>
		{/if}

		<div class="setup">
			<Segmented
				label="App"
				options={[
					{ value: 'claude', label: 'Claude Code' },
					{ value: 'codex', label: 'Codex' },
					{ value: 'json', label: 'Other Apps' }
				]}
				bind:value={client}
			/>
			<p class="muted">{setup[client].intro}</p>
			<div class="code">
				<pre>{setup[client].code}</pre>
				<Button
					onclick={() => copy(setup[client].code, 'Setup')}
					variant="ghost"
					size="icon"
					title="Copy"
					aria-label="Copy the setup"
				>
					<Copy size={15} strokeWidth={1.5} />
				</Button>
			</div>
			{#if !fresh}
				<p class="hint">Make a token above to have it filled in.</p>
			{/if}
		</div>
	</Card.Root>

	<Card.Root tag="section" variant="panel">
		<Card.Header>
			<h2>Connected apps</h2>
		</Card.Header>
		{#if data.tokens.length}
			<Table.Root>
				<Table.Header>
					<Table.Row>
						<Table.Head>App</Table.Head>
						<Table.Head>Connected</Table.Head>
						<Table.Head>Last used</Table.Head>
						<Table.Head class="w-px whitespace-nowrap">
							<span class="visually-hidden">Actions</span>
						</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each data.tokens as item (item.id)}
						<Table.Row>
							<Table.Cell>{item.name}</Table.Cell>
							<Table.Cell class="text-[0.82rem] whitespace-nowrap text-muted-foreground">
								{formatDateTime(item.createdAt)}
							</Table.Cell>
							<Table.Cell class="text-[0.82rem] whitespace-nowrap text-muted-foreground">
								{item.lastUsedAt ? formatDateTime(item.lastUsedAt) : 'Not yet'}
							</Table.Cell>
							<Table.Cell class="w-px whitespace-nowrap">
								<Button
									onclick={() => revoke(item)}
									title="Disconnect"
									aria-label="Disconnect {item.name}"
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
		{:else}
			<Card.Content>
				<p class="muted">No apps yet. Connect one above.</p>
			</Card.Content>
		{/if}
	</Card.Root>

	<Card.Root tag="section" variant="panel">
		<Card.Header>
			<div>
				<h2>What apps can do</h2>
				<p class="hint">{data.tools.length} tools. Apps choose among them as they need.</p>
			</div>
		</Card.Header>
		<Card.Content>
			<dl class="tools">
				{#each data.tools as tool (tool.name)}
					<div>
						<dt>
							{tool.title}
							{#if tool.writes}<Badge variant="outline">Changes things</Badge>{/if}
						</dt>
						<dd>{tool.description}</dd>
					</div>
				{/each}
			</dl>
		</Card.Content>
	</Card.Root>
</div>

<style>
	.head {
		margin-bottom: 2rem;
		max-width: 760px;
	}

	h1 {
		font-size: clamp(2.2rem, 4vw, 3rem);
		margin: 0.5rem 0 1rem;
	}

	.intro {
		line-height: 1.7;
	}

	.steps {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1.5rem;
		max-width: 980px;
	}

	.copy-row {
		display: flex;
		gap: 0.5rem;
	}

	.copy-row :global(input) {
		flex: 1;
		min-width: 0;
	}

	.fresh {
		display: grid;
		gap: 0.6rem;
		padding: 1rem;
		border: 1px solid color-mix(in srgb, var(--success) 50%, transparent);
		border-radius: var(--radius);
		background: var(--success-soft);
	}

	.fresh p {
		margin: 0;
	}

	.fresh-label {
		font-size: 0.7rem;
		font-weight: 500;
		letter-spacing: 0.16em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.token {
		overflow-wrap: anywhere;
		font-size: 0.85rem;
	}

	.setup {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.85rem;
		justify-items: start;
	}

	.setup .muted {
		margin: 0;
	}

	.code {
		position: relative;
		width: 100%;
	}

	.code :global([data-slot='button']) {
		position: absolute;
		top: 0.4rem;
		right: 0.4rem;
	}

	pre {
		margin: 0;
		padding: 1rem 3rem 1rem 1rem;
		overflow-x: auto;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--surface);
		font-size: 0.8rem;
		line-height: 1.6;
		white-space: pre;
	}

	.tools {
		display: grid;
		gap: 1rem;
		margin: 0;
	}

	.tools dt {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
		font-weight: 500;
	}

	.tools dd {
		margin: 0.2rem 0 0;
		color: var(--text-muted);
		font-size: 0.88rem;
		line-height: 1.55;
	}

	@media (max-width: 560px) {
		.copy-row {
			flex-wrap: wrap;
		}
	}
</style>
