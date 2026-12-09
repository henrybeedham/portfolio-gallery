<script lang="ts">
	import { untrack } from 'svelte';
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
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { NativeSelect } from '#lib/components/ui/native-select/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';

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

	const sections = [
		{ id: 'branding', label: 'Branding' },
		{ id: 'homepage', label: 'Homepage' },
		{ id: 'contact', label: 'Contact' },
		{ id: 'notifications', label: 'Notifications' },
		{ id: 'sign-in', label: 'Sign-in' },
		{ id: 'defaults', label: 'Album defaults' }
	];
</script>

<svelte:head>
	<title>Settings — {data.settings.siteTitle}</title>
</svelte:head>

<header class="head">
	<p class="eyebrow">Configuration</p>
	<h1>Settings</h1>
	<nav class="jump">
		{#each sections as section (section.id)}
			<a href="#{section.id}">{section.label}</a>
		{/each}
		<a href="/admin/appearance">Appearance →</a>
	</nav>
</header>

<form
	method="POST"
	action="?/save"
	enctype="multipart/form-data"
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
	<section class="card" id="branding">
		<div class="card-head">
			<h2>Branding</h2>
			<p class="hint">How your site is named across every page.</p>
		</div>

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
						<Button type="submit" formaction="?/removeHero" formnovalidate variant="link">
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
					<code>{'{year}'}</code> is replaced with the current year, and <code>{'{title}'}</code>
					with the site title.
				</Field.Description>
			</Field.Field>
		</div>
	</section>

	<section class="card" id="homepage">
		<div class="card-head">
			<h2>Homepage content</h2>
			<p class="hint">Line breaks are kept — use them to shape headings and paragraphs.</p>
		</div>
		<Field.Field>
			<Field.Label for="heroTitle">Hero title</Field.Label>
			<Textarea
				id="heroTitle"
				name="heroTitle"
				rows={3}
				value={data.current.heroTitle}
				class="short"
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
				class="short"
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
				class="short"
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
	</section>

	<section class="card" id="contact">
		<div class="card-head">
			<h2>Contact & integrations</h2>
			<p class="hint">Contact details also appear on expired galleries.</p>
		</div>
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
				<Input id="contactPhone" type="tel" name="contactPhone" value={data.current.contactPhone} />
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
		<Field.Field>
			<Field.Label for="discordWebhook">
				Discord webhook URL <span class="optional">optional</span>
			</Field.Label>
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
				Get notified in Discord when clients download photos or full albums.
			</Field.Description>
		</Field.Field>
	</section>

	<section class="card" id="notifications">
		<div class="card-head">
			<h2>Notifications</h2>
			<p class="hint">
				Get the same alerts as Discord on your phone or computer, when clients download photos or
				full albums. Each device is turned on from that device.
			</p>
		</div>
		<PushSettings publicKey={data.push.publicKey} devices={data.push.devices} />
	</section>

	<section class="card" id="sign-in">
		<div class="card-head">
			<h2>Sign-in</h2>
			<p class="hint">
				Sign in with a passkey (Face ID, Touch ID, Windows Hello or a password manager) instead of
				typing the password. The password still works, so it’s there if you lose your devices.
			</p>
		</div>
		<PasskeySettings passkeys={data.passkeys} />
	</section>

	<section class="card" id="defaults">
		<div class="card-head">
			<h2>Album defaults</h2>
			<p class="hint">Starting values for newly created albums.</p>
		</div>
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
				Albums following the site change with it. Each album can pick its own. The site’s theme is
				set under <a href="/admin/appearance">Appearance</a>.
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
		<Field.Field class="narrow">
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
				Counted from the day the album is created, not its album date. Leave blank to never expire.
				Each album’s expiry can be changed afterwards.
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
	</section>

	<div class="submit">
		<Button type="submit" disabled={saving} variant="default">
			{#if saving}<span class="spinner"></span>{/if} Save Settings
		</Button>
	</div>
</form>

<style>
	.head {
		margin-bottom: 2rem;
	}

	h1 {
		font-size: clamp(2.2rem, 4vw, 3rem);
		margin: 0.5rem 0 1.25rem;
	}

	.jump {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 1.5rem;
	}

	.jump a {
		font-size: 0.6875rem;
		letter-spacing: 0.15em;
		text-transform: uppercase;
		text-decoration: none;
		color: var(--text-muted);
	}

	.jump a:hover {
		color: var(--text);
	}

	form {
		display: grid;
		gap: 1.5rem;
		max-width: 860px;
	}

	.card {
		display: grid;
		gap: 1.4rem;
		padding: clamp(1.25rem, 3vw, 2rem);
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--bg-elevated);
		scroll-margin-top: 1.5rem;
	}

	.card-head {
		display: grid;
		gap: 0.35rem;
		padding-bottom: 1rem;
		border-bottom: 1px solid var(--border);
	}

	.card-head h2 {
		font-size: 1.5rem;
	}

	.field.narrow {
		max-width: 420px;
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

	.textarea.short {
		min-height: 80px;
	}

	.optional {
		text-transform: none;
		letter-spacing: 0;
		color: var(--text-subtle);
		margin-left: 0.3rem;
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
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--text);
		font: inherit;
		font-size: 0.6875rem;
		letter-spacing: 0.15em;
		text-transform: uppercase;
		cursor: pointer;
	}

	.link.danger {
		color: var(--danger);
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
