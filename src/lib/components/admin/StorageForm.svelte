<!--
	Where photos are kept: this server's disk, an S3-compatible bucket or Vercel Blob. Used by
	Settings → Storage and the setup wizard; the parent sends `config` to /admin/api/storage (or the
	wizard's action). Secrets already saved aren't shown: leaving them blank keeps them.
-->
<script lang="ts" module>
	export interface StorageFormValue {
		kind: 'local' | 's3' | 'blob';
		preset: string;
		endpoint: string;
		region: string;
		bucket: string;
		accessKeyId: string;
		secretAccessKey: string;
		pathStyle: boolean;
		token: string;
	}

	export type PublicStorage =
		| { kind: 'local' }
		| {
				kind: 's3';
				preset: string;
				endpoint: string;
				region: string;
				bucket: string;
				accessKeyId: string;
				pathStyle: boolean;
				hasSecret: boolean;
		  }
		| { kind: 'blob'; hasToken: boolean; fromEnvironment: boolean }
		| null;

	/** The form's starting values, from the settings in use. */
	export function initialStorage(current: PublicStorage, serverless: boolean): StorageFormValue {
		const blank: StorageFormValue = {
			kind: serverless ? 'blob' : 'local',
			preset: 'aws',
			endpoint: '',
			region: '',
			bucket: '',
			accessKeyId: '',
			secretAccessKey: '',
			pathStyle: false,
			token: ''
		};
		if (!current) return blank;
		if (current.kind === 's3') {
			const { hasSecret: _hasSecret, ...rest } = current;
			return { ...blank, ...rest, secretAccessKey: '' };
		}
		return { ...blank, kind: current.kind };
	}
</script>

<script lang="ts">
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { NativeSelect } from '#lib/components/ui/native-select/index.js';
	import { Segmented } from '#lib/components/ui/segmented/index.js';
	import Toggle from './Toggle.svelte';

	interface Props {
		value: StorageFormValue;
		current: PublicStorage;
		serverless: boolean;
		/** The deployment has a Blob store connected (BLOB_READ_WRITE_TOKEN). */
		blobInEnvironment: boolean;
	}

	let { value = $bindable(), current, serverless, blobInEnvironment }: Props = $props();

	const kinds = $derived([
		...(serverless ? [] : [{ value: 'local' as const, label: 'This Server' }]),
		{ value: 's3' as const, label: 'S3 Bucket' },
		{ value: 'blob' as const, label: 'Vercel Blob' }
	]);

	const PRESETS: Record<
		string,
		{ name: string; endpoint: string; region: string; pathStyle: boolean; keys: string }
	> = {
		aws: {
			name: 'Amazon S3',
			endpoint: 'https://s3.eu-west-2.amazonaws.com',
			region: 'eu-west-2',
			pathStyle: false,
			keys: 'Create an IAM user with access to just this bucket, then an access key for it.'
		},
		r2: {
			name: 'Cloudflare R2',
			endpoint: 'https://<account id>.r2.cloudflarestorage.com',
			region: 'auto',
			pathStyle: true,
			keys: 'R2 → Manage API tokens → Create API token, with Object Read & Write on this bucket.'
		},
		b2: {
			name: 'Backblaze B2',
			endpoint: 'https://s3.eu-central-003.backblazeb2.com',
			region: 'eu-central-003',
			pathStyle: true,
			keys: 'App Keys → Add a New Application Key, limited to this bucket. The endpoint is on the bucket’s page.'
		},
		wasabi: {
			name: 'Wasabi',
			endpoint: 'https://s3.eu-west-1.wasabisys.com',
			region: 'eu-west-1',
			pathStyle: true,
			keys: 'Access Keys → Create New Access Key.'
		},
		other: {
			name: 'Other S3-compatible',
			endpoint: 'https://s3.example.com',
			region: 'us-east-1',
			pathStyle: true,
			keys: 'Use keys that can read, write, list and delete in this bucket.'
		}
	};
	const preset = $derived(PRESETS[value.preset] ?? PRESETS.other);

	function choosePreset(id: string) {
		const next = PRESETS[id] ?? PRESETS.other;
		value.preset = id;
		value.pathStyle = next.pathStyle;
		if (!value.region || Object.values(PRESETS).some((p) => p.region === value.region)) {
			value.region = next.region;
		}
	}

	const savedSecret = $derived(current?.kind === 's3' && current.hasSecret);
	const savedToken = $derived(current?.kind === 'blob' && current.hasToken);
</script>

<div class="grid gap-5">
	<Segmented
		options={kinds}
		bind:value={value.kind}
		label="Where photos are kept"
		class="max-[640px]:w-full"
	/>

	{#if value.kind === 'local'}
		<p class="hint">
			Photos and videos stay in the data folder (<code>/data</code> in Docker) on this server. Back it
			up with Backups → Download Everything, or copy the folder.
		</p>
	{:else if value.kind === 's3'}
		<p class="hint">
			Any service that speaks the S3 API. Make a private bucket for the gallery: visitors are sent
			short-lived links to each file, so nothing in it needs to be public.
		</p>
		<Field.Field>
			<Field.Label for="storage-preset">Service</Field.Label>
			<NativeSelect
				id="storage-preset"
				value={value.preset}
				onchange={(event) => choosePreset(event.currentTarget.value)}
			>
				{#each Object.entries(PRESETS) as [id, item] (id)}
					<option value={id}>{item.name}</option>
				{/each}
			</NativeSelect>
		</Field.Field>
		<div class="grid grid-cols-2 gap-5 max-[640px]:grid-cols-1">
			<Field.Field class="col-span-2 max-[640px]:col-span-1">
				<Field.Label for="storage-endpoint">Endpoint</Field.Label>
				<Input
					id="storage-endpoint"
					bind:value={value.endpoint}
					placeholder={preset.endpoint}
					autocomplete="off"
					spellcheck="false"
				/>
			</Field.Field>
			<Field.Field>
				<Field.Label for="storage-bucket">Bucket</Field.Label>
				<Input
					id="storage-bucket"
					bind:value={value.bucket}
					autocomplete="off"
					spellcheck="false"
				/>
			</Field.Field>
			<Field.Field>
				<Field.Label for="storage-region">Region</Field.Label>
				<Input
					id="storage-region"
					bind:value={value.region}
					placeholder={preset.region}
					autocomplete="off"
					spellcheck="false"
				/>
			</Field.Field>
			<Field.Field>
				<Field.Label for="storage-key">Access key ID</Field.Label>
				<Input
					id="storage-key"
					bind:value={value.accessKeyId}
					autocomplete="off"
					spellcheck="false"
				/>
			</Field.Field>
			<Field.Field>
				<Field.Label for="storage-secret">Secret access key</Field.Label>
				<Input
					id="storage-secret"
					type="password"
					bind:value={value.secretAccessKey}
					placeholder={savedSecret ? 'Saved; leave blank to keep' : ''}
					autocomplete="off"
				/>
			</Field.Field>
		</div>
		<p class="hint">{preset.keys}</p>
		<Toggle
			label="Bucket in the path"
			description="Off puts the bucket in the host name (bucket.s3…), as Amazon S3 prefers."
			bind:checked={value.pathStyle}
		/>
	{:else}
		<p class="hint">
			{#if blobInEnvironment}
				This deployment has a Blob store connected, so there’s nothing to fill in.
			{:else}
				Create a <strong>private</strong> Blob store in your Vercel project’s Storage tab, then copy its
				read-write token here.
			{/if}
		</p>
		{#if !blobInEnvironment}
			<Field.Field>
				<Field.Label for="storage-token">Read-write token</Field.Label>
				<Input
					id="storage-token"
					type="password"
					bind:value={value.token}
					placeholder={savedToken ? 'Saved; leave blank to keep' : 'vercel_blob_rw_…'}
					autocomplete="off"
				/>
			</Field.Field>
		{/if}
	{/if}
</div>
