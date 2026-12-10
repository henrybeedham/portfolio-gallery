<script lang="ts">
	import { flushSync, onMount, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import ImageIcon from '@lucide/svelte/icons/image';
	import ThemePicker from '#lib/components/admin/ThemePicker.svelte';
	import SchemePicker from '#lib/components/admin/appearance/SchemePicker.svelte';
	import Toggle from '#lib/components/admin/Toggle.svelte';
	import PushSettings from '#lib/components/admin/PushSettings.svelte';
	import PasskeySettings from '#lib/components/admin/PasskeySettings.svelte';
	import { feedback } from '#lib/components/admin/feedback.svelte.js';
	import type { Layout, Scheme, SortOrder } from '#lib/types.js';
	import type { PageProps } from './$types';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { NativeSelect } from '#lib/components/ui/native-select/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import * as Tabs from '#lib/components/ui/tabs/index.js';

	let { data }: PageProps = $props();

	const initial = untrack(() => data.current);
	let albumTheme = $state(initial.defaultAlbumTheme);
	let albumScheme = $state<Scheme | ''>(initial.defaultAlbumScheme);
	let layout = $state<Layout>(initial.defaultLayout);
	let sort = $state<SortOrder>(initial.defaultSort);
	let showContactOnHome = $state(initial.showContactOnHome);
	let defaultPublic = $state(initial.defaultPublic);
	let defaultShowOnHome = $state(initial.defaultShowOnHome);
	let enquiryForm = $state(initial.enquiryForm);
	let featuredAlbumId = $state(String(initial.featuredAlbumId ?? ''));
	let preview = $state<string | null>(null);
	let fileInput = $state<HTMLInputElement>();
	let saving = $state(false);

	const siteTheme = $derived(data.themes.find((t) => t.id === data.current.theme));
	const schemeNames = { system: 'System', light: 'Light', dark: 'Dark' };

	const heroSrc = $derived(
		preview ?? (data.current.heroImage ? `/site/hero/small?v=${data.current.heroImage}` : null)
	);

	function onfile(event: Event & { currentTarget: HTMLInputElement }) {
		const file = event.currentTarget.files?.[0];
		if (preview) URL.revokeObjectURL(preview);
		preview = file ? URL.createObjectURL(file) : null;
	}

	type Tab = 'site' | 'contact' | 'notifications' | 'defaults' | 'sign-in';
	const tabs: { id: Tab; label: string }[] = [
		{ id: 'site', label: 'Site' },
		{ id: 'contact', label: 'Contact' },
		{ id: 'notifications', label: 'Notifications' },
		{ id: 'defaults', label: 'Album defaults' },
		{ id: 'sign-in', label: 'Sign-in' }
	];
	/** Links from before the tabs (`#branding`, `#homepage`) still land on the right one. */
	const hashes: Record<string, Tab> = {
		branding: 'site',
		homepage: 'site',
		site: 'site',
		contact: 'contact',
		notifications: 'notifications',
		defaults: 'defaults',
		'sign-in': 'sign-in'
	};
	let tab = $state<Tab>('site');

	onMount(() => {
		const fromHash = () => {
			const next = hashes[location.hash.slice(1)];
			if (next) tab = next;
		};
		fromHash();
		addEventListener('hashchange', fromHash);
		return () => removeEventListener('hashchange', fromHash);
	});

	// Every tab is one form, and hidden tabs stay in it. When a field on another tab is invalid,
	// show that tab first, so the browser can point at the field.
	let revealing = false;
	function revealInvalid(event: Event) {
		if (revealing) return;
		revealing = true;
		queueMicrotask(() => (revealing = false));
		const panel = (event.target as HTMLElement).closest<HTMLElement>('[data-tab]');
		const next = panel?.dataset.tab as Tab | undefined;
		if (next && next !== tab) {
			tab = next;
			flushSync();
		}
	}
</script>

<svelte:head>
	<title>Settings — {data.settings.siteTitle}</title>
</svelte:head>

<header class="head">
	<p class="eyebrow">Configuration</p>
	<h1>Settings</h1>
</header>

<form
	method="POST"
	action="?/save"
	enctype="multipart/form-data"
	oninvalidcapture={revealInvalid}
	use:enhance={({ action }) => {
		saving = true;
		return async ({ result, update }) => {
			await update({ reset: false });
			saving = false;
			if (result.type === 'success') {
				if (action.search.includes('testWebhook')) feedback.toast('Test message sent to Discord');
				else if (action.search.includes('removeHero')) feedback.toast('Hero image removed');
				else feedback.toast('Settings saved');
				if (fileInput) fileInput.value = '';
				if (preview) URL.revokeObjectURL(preview);
				preview = null;
			} else if (result.type === 'failure') {
				feedback.toast(String(result.data?.error ?? 'Please check the form'), 'error');
			} else if (result.type === 'error') {
				feedback.toast('Something went wrong', 'error');
			}
		};
	}}
>
	<Tabs.Root bind:value={tab}>
		<Tabs.List variant="line" class="mb-6">
			{#each tabs as item (item.id)}
				<Tabs.Trigger value={item.id}>{item.label}</Tabs.Trigger>
			{/each}
		</Tabs.List>

		<Tabs.Content value="site" data-tab="site" class="panel">
			<Card.Root tag="section" id="branding">
				<Card.Header>
					<h2>Branding</h2>
					<p class="hint">How your site is named across every page.</p>
				</Card.Header>

				<Field.Field>
					<span class="label">Hero image</span>
					<div class="hero-picker">
						<div class="hero-preview">
							{#if heroSrc}
								<img src={heroSrc} alt="Hero preview" />
							{:else}
								<span><ImageIcon size={22} strokeWidth={1} /> No hero image</span>
							{/if}
						</div>
						<div class="hero-actions">
							<input
								bind:this={fileInput}
								type="file"
								name="heroImage"
								accept="image/jpeg,image/png,image/webp,image/gif"
								onchange={onfile}
								class="file"
							/>
							<Field.Description>
								Recommended around 2400 × 1600 pixels, landscape. Saved with the form.
							</Field.Description>
							{#if data.current.heroImage && !preview}
								<Button
									type="submit"
									formaction="?/removeHero"
									formnovalidate
									variant="link"
									class="text-destructive hover:text-destructive"
								>
									Remove hero image
								</Button>
							{/if}
						</div>
					</div>
				</Field.Field>

				<div class="grid-2">
					<Field.Field>
						<Field.Label for="siteTitle">Site title</Field.Label>
						<Input id="siteTitle" name="siteTitle" value={data.current.siteTitle} required />
						<Field.Description>
							Its initials make the site’s icon, leaving out words like “Photography”.
						</Field.Description>
					</Field.Field>
					<Field.Field>
						<Field.Label for="copyright">Copyright text</Field.Label>
						<Input id="copyright" name="copyright" value={data.current.copyright} />
						<Field.Description>
							<code>{'{year}'}</code> is replaced with the current year, and
							<code>{'{title}'}</code>
							with the site title.
						</Field.Description>
					</Field.Field>
				</div>
			</Card.Root>

			<Card.Root tag="section" id="homepage">
				<Card.Header>
					<h2>Homepage content</h2>
					<p class="hint">Line breaks are kept — use them to shape headings and paragraphs.</p>
				</Card.Header>
				<Field.Field>
					<Field.Label for="heroTitle">Hero title</Field.Label>
					<Textarea
						id="heroTitle"
						name="heroTitle"
						rows={3}
						value={data.current.heroTitle}
						class="min-h-[80px]"
					/>
					<Field.Description>
						Each line becomes a line of the headline; alternate lines are set in italics.
					</Field.Description>
				</Field.Field>
				<Field.Field>
					<Field.Label for="heroDescription">Hero description</Field.Label>
					<Textarea
						id="heroDescription"
						name="heroDescription"
						rows={3}
						value={data.current.heroDescription}
						class="min-h-[80px]"
					/>
				</Field.Field>
				<Field.Field>
					<Field.Label for="featuredAlbumId">Featured album</Field.Label>
					<NativeSelect id="featuredAlbumId" name="featuredAlbumId" bind:value={featuredAlbumId}>
						<option value="">None</option>
						{#each data.featurable as album (album.id)}
							<option value={String(album.id)}>
								{album.title}{album.locked ? ' (password)' : ''}{album.expired ? ' (expired)' : ''}
							</option>
						{/each}
					</NativeSelect>
					<Field.Description>
						Its photos are shown in full beneath the hero, above the other homepage galleries. Only
						public albums can be featured.
					</Field.Description>
				</Field.Field>
				<Field.Field>
					<Field.Label for="galleriesIntro">Galleries introduction</Field.Label>
					<Textarea
						id="galleriesIntro"
						name="galleriesIntro"
						rows={2}
						value={data.current.galleriesIntro}
						class="min-h-[80px]"
					/>
					<Field.Description>Shown above the list of galleries on the homepage.</Field.Description>
				</Field.Field>
				<Field.Field>
					<Field.Label for="aboutTitle">About section title</Field.Label>
					<Input id="aboutTitle" name="aboutTitle" value={data.current.aboutTitle} />
				</Field.Field>
				<Field.Field>
					<Field.Label for="aboutText">About section text</Field.Label>
					<Textarea id="aboutText" name="aboutText" rows={7} value={data.current.aboutText} />
					<Field.Description>
						Separate paragraphs with a blank line. The first paragraph is shown larger.
					</Field.Description>
				</Field.Field>
			</Card.Root>
		</Tabs.Content>

		<Tabs.Content value="contact" data-tab="contact" class="panel">
			<Card.Root tag="section" id="contact">
				<Card.Header>
					<h2>Contact</h2>
					<p class="hint">Contact details also appear on expired galleries.</p>
				</Card.Header>
				<div class="grid-2">
					<Field.Field>
						<Field.Label for="contactEmail">Contact email</Field.Label>
						<Input
							id="contactEmail"
							type="email"
							name="contactEmail"
							value={data.current.contactEmail}
						/>
					</Field.Field>
					<Field.Field>
						<Field.Label for="contactPhone">Contact phone</Field.Label>
						<Input
							id="contactPhone"
							type="tel"
							name="contactPhone"
							value={data.current.contactPhone}
						/>
					</Field.Field>
				</div>
				<Toggle
					name="showContactOnHome"
					label="Show contact details on the homepage"
					description="Displayed beneath the About section."
					bind:checked={showContactOnHome}
				/>
				<Toggle
					name="enquiryForm"
					label="Show the enquiry form on the homepage"
					description="Visitors can send you an enquiry from the About section. They arrive under Enquiries, and you’re notified the same way as for downloads."
					bind:checked={enquiryForm}
				/>
			</Card.Root>
		</Tabs.Content>

		<Tabs.Content value="notifications" data-tab="notifications" class="panel">
			<Card.Root tag="section" id="notifications">
				<Card.Header>
					<h2>Push notifications</h2>
					<p class="hint">
						Alerts on your phone or computer when clients download photos or full albums, or send an
						enquiry. Each device is turned on from that device.
					</p>
				</Card.Header>
				<PushSettings publicKey={data.push.publicKey} devices={data.push.devices} />
			</Card.Root>

			<Card.Root tag="section" id="discord">
				<Card.Header>
					<h2>Discord</h2>
					<p class="hint">The same alerts, posted to a Discord channel.</p>
				</Card.Header>
				<Field.Field>
					<Field.Label for="discordWebhook">Webhook URL</Field.Label>
					<div class="inline">
						<Input
							id="discordWebhook"
							type="url"
							name="discordWebhook"
							value={data.current.discordWebhook}
							placeholder="https://discord.com/api/webhooks/…"
						/>
						<Button
							type="submit"
							formaction="?/testWebhook"
							formnovalidate
							variant="secondary"
							size="sm"
						>
							Send test
						</Button>
					</div>
					<Field.Description>
						From the channel’s settings, under Integrations → Webhooks. Leave blank to turn it off.
					</Field.Description>
				</Field.Field>
			</Card.Root>
		</Tabs.Content>

		<Tabs.Content value="sign-in" data-tab="sign-in" class="panel">
			<Card.Root tag="section" id="sign-in">
				<Card.Header>
					<h2>Sign-in</h2>
					<p class="hint">
						Sign in with a passkey (Face ID, Touch ID, Windows Hello or a password manager) instead
						of typing the password. The password still works, so it’s there if you lose your
						devices.
					</p>
				</Card.Header>
				<PasskeySettings passkeys={data.passkeys} />
			</Card.Root>
		</Tabs.Content>

		<Tabs.Content value="defaults" data-tab="defaults" class="panel">
			<Card.Root tag="section" id="defaults">
				<Card.Header>
					<h2>Album defaults</h2>
					<p class="hint">Starting values for newly created albums.</p>
				</Card.Header>
				<Field.Field>
					<Field.Label for="defaultDescription">Default description</Field.Label>
					<Textarea
						id="defaultDescription"
						name="defaultDescription"
						rows={4}
						placeholder="Markdown supported"
						value={data.current.defaultDescription}
					/>
				</Field.Field>
				<Field.Field>
					<span class="label">Theme</span>
					<ThemePicker
						themes={data.themes}
						name="defaultAlbumTheme"
						bind:value={albumTheme}
						scheme={albumScheme || data.current.scheme}
						inherit={{ label: `Site (${siteTheme?.name ?? 'default'})`, theme: siteTheme }}
						compact
					/>
				</Field.Field>
				<Field.Field>
					<span class="label">Colour scheme</span>
					<SchemePicker
						name="defaultAlbumScheme"
						bind:value={albumScheme}
						theme={siteTheme}
						inherit="Site ({schemeNames[data.current.scheme]})"
						compact
					/>
					<Field.Description>
						Albums following the site change with it. Each album can pick its own. The site’s theme
						is set under <a href="/admin/appearance">Appearance</a>.
					</Field.Description>
				</Field.Field>
				<div class="grid-2">
					<Field.Field>
						<Field.Label for="defaultLayout">Layout</Field.Label>
						<NativeSelect id="defaultLayout" name="defaultLayout" bind:value={layout}>
							<option value="grid">Grid</option>
							<option value="masonry">Masonry</option>
						</NativeSelect>
					</Field.Field>
					<Field.Field>
						<Field.Label for="defaultSort">Sort order</Field.Label>
						<NativeSelect id="defaultSort" name="defaultSort" bind:value={sort}>
							<option value="oldest">Oldest first</option>
							<option value="newest">Newest first</option>
							<option value="random">Random</option>
						</NativeSelect>
					</Field.Field>
				</div>
				<Field.Field class="max-w-[420px]">
					<Field.Label for="defaultExpiryDays">Expires after (days)</Field.Label>
					<Input
						id="defaultExpiryDays"
						type="number"
						name="defaultExpiryDays"
						min="0"
						max="3650"
						step="1"
						inputmode="numeric"
						value={data.current.defaultExpiryDays || ''}
						placeholder="Never"
					/>
					<Field.Description>
						Counted from the day the album is created, not its album date. Leave blank to never
						expire. Each album’s expiry can be changed afterwards.
					</Field.Description>
				</Field.Field>
				<div class="toggles">
					<Toggle name="defaultPublic" label="Public by default" bind:checked={defaultPublic} />
					<Toggle
						name="defaultShowOnHome"
						label="Show on homepage by default"
						bind:checked={defaultShowOnHome}
					/>
				</div>
			</Card.Root>
		</Tabs.Content>
	</Tabs.Root>

	<!-- Sign-in saves each passkey as it's added, so it has nothing for this button. -->
	{#if tab !== 'sign-in'}
		<div class="submit">
			<Button type="submit" disabled={saving} variant="default">
				{#if saving}<span class="spinner"></span>{/if} Save Settings
			</Button>
		</div>
	{/if}
</form>

<style>
	.head {
		margin-bottom: 2rem;
	}

	h1 {
		font-size: clamp(2.2rem, 4vw, 3rem);
		margin-top: 0.5rem;
	}

	form {
		max-width: 860px;
	}

	form :global(.panel) {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1.5rem;
		font-size: inherit;
	}

	form :global(.panel[hidden]) {
		display: none;
	}

	.grid-2 {
		display: grid;
		gap: 1.25rem;
	}

	@media (min-width: 720px) {
		.grid-2 {
			grid-template-columns: 1fr 1fr;
		}
	}

	code {
		background: var(--surface);
		padding: 0 0.3rem;
	}

	.inline {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.hero-picker {
		display: grid;
		/* minmax(0, …) so the file input’s natural width can’t widen the card on a phone. */
		grid-template-columns: minmax(0, 1fr);
		gap: 1.25rem;
	}

	@media (min-width: 720px) {
		.hero-picker {
			grid-template-columns: 320px minmax(0, 1fr);
			align-items: start;
		}
	}

	.hero-preview {
		aspect-ratio: 3 / 2;
		display: grid;
		place-items: center;
		background: var(--placeholder);
		border: 1px solid var(--border);
		border-radius: var(--photo-radius);
		overflow: hidden;
		color: var(--text-subtle);
		font-size: 0.82rem;
	}

	.hero-preview span {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.hero-preview img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.hero-actions {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.75rem;
		justify-items: start;
	}

	.file {
		font-size: 0.85rem;
		max-width: 100%;
	}

	.file::file-selector-button {
		margin-right: 0.85rem;
		padding: 0.55rem 1rem;
		border: 1px solid var(--text);
		border-radius: var(--radius);
		background: transparent;
		color: var(--text);
		font: inherit;
		font-size: 0.6875rem;
		letter-spacing: 0.15em;
		text-transform: uppercase;
		cursor: pointer;
	}

	.toggles {
		display: grid;
		gap: 1rem;
	}

	.submit {
		position: sticky;
		bottom: 0;
		display: flex;
		justify-content: flex-end;
		padding-block: 1rem;
		background: linear-gradient(to top, var(--bg) 70%, transparent);
	}
</style>
