<script lang="ts">
	import Upload from '@lucide/svelte/icons/upload';
	import type { AdminPhoto } from '#lib/types.js';
	import { videoDetails } from '#lib/video-poster.js';

	interface Props {
		albumId: number;
		/** The section new uploads go into, if any. */
		sectionId?: number | null;
		onuploaded: (photo: AdminPhoto) => void;
		ondone: (summary: { ok: number; failed: number; skipped: number }) => void;
		/** Show the large drop area while idle (an empty album). Otherwise only progress shows. */
		dropzone?: boolean;
	}

	let { albumId, sectionId = null, onuploaded, ondone, dropzone = false }: Props = $props();

	const ACCEPT = [
		'image/jpeg',
		'image/png',
		'image/webp',
		'image/gif',
		'video/mp4',
		'video/quicktime',
		'video/webm'
	];
	const ACCEPT_EXT = /\.(jpe?g|png|webp|gif|mp4|m4v|mov|webm)$/i;
	const CONCURRENCY = 3;
	/**
	 * Files go up to the app in pieces (the size it asks for, 8 MB by default), so each request stays
	 * well inside a proxy's time limit (60 s on Traefik) and a dropped connection only costs one
	 * piece. With photos kept in a bucket or Blob store, files go straight there instead.
	 */
	let chunk = 8 * 1024 * 1024;
	const RETRIES = 4;

	let dragging = $state(false);
	let running = $state(false);
	let total = $state(0);
	let completed = $state(0);
	let failed = $state(0);
	let totalBytes = $state(0);
	let loadedBytes = $state(0);
	let errors = $state<string[]>([]);
	let skipped = $state(0);
	let input = $state<HTMLInputElement>();

	const percent = $derived(
		totalBytes ? Math.min(100, Math.round((loadedBytes / totalBytes) * 100)) : 0
	);

	type Reply = { photo?: AdminPhoto; received?: number };

	function uploadId() {
		// crypto.randomUUID needs HTTPS; this works over plain HTTP on a LAN too.
		return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
			byte.toString(16).padStart(2, '0')
		).join('');
	}

	/** Sends one piece. Resolves with the server's reply, including 409's “carry on from here”. */
	function sendPiece(
		file: File,
		id: string,
		offset: number,
		section: number | null,
		onBytes: (delta: number) => void
	): Promise<Reply> {
		const piece = file.slice(offset, Math.min(file.size, offset + chunk));
		return new Promise((resolve, reject) => {
			const xhr = new XMLHttpRequest();
			let sent = 0;
			xhr.open('POST', `/admin/api/albums/${albumId}/upload`);
			xhr.setRequestHeader('content-type', 'application/octet-stream');
			xhr.setRequestHeader('x-filename', encodeURIComponent(file.name));
			xhr.setRequestHeader('x-upload-id', id);
			xhr.setRequestHeader('x-upload-offset', String(offset));
			xhr.setRequestHeader('x-upload-size', String(file.size));
			if (section !== null) xhr.setRequestHeader('x-section-id', String(section));
			xhr.upload.onprogress = (event) => {
				onBytes(event.loaded - sent);
				sent = event.loaded;
			};
			xhr.onload = () => {
				let reply: Reply & { message?: string } = {};
				try {
					reply = JSON.parse(xhr.responseText);
				} catch {
					// not JSON
				}
				if ((xhr.status >= 200 && xhr.status < 300) || xhr.status === 409) {
					// Count only what the server kept.
					onBytes((reply.photo ? piece.size : (reply.received ?? offset) - offset) - sent);
					resolve(reply);
				} else {
					onBytes(-sent);
					const error = new Error(reply.message ?? `${file.name}: upload failed (${xhr.status})`);
					// Proxies and restarts answer 502–504; those are worth another try.
					reject(Object.assign(error, { retry: xhr.status >= 500 }));
				}
			};
			xhr.onerror = () => {
				onBytes(-sent);
				reject(Object.assign(new Error(`${file.name}: network error`), { retry: true }));
			};
			xhr.send(piece);
		});
	}

	type Plan =
		| { mode: 'chunks'; chunkSize: number }
		| {
				mode: 'direct';
				key: string;
				url: string;
				method: 'PUT';
				headers: Record<string, string>;
				poster: boolean;
		  }
		| { mode: 'blob'; key: string; poster: boolean };

	async function post<T>(url: string, body: unknown): Promise<T> {
		const response = await fetch(url, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body)
		});
		const reply = await response.json().catch(() => ({}));
		if (!response.ok) throw new Error(reply?.message ?? `Upload failed (${response.status})`);
		return reply as T;
	}

	/** A PUT straight to the storage, with progress. */
	function putDirect(
		file: File,
		plan: Extract<Plan, { mode: 'direct' }>,
		onBytes: (delta: number) => void
	) {
		return new Promise<void>((resolve, reject) => {
			const xhr = new XMLHttpRequest();
			let sent = 0;
			xhr.open(plan.method, plan.url);
			for (const [name, value] of Object.entries(plan.headers)) xhr.setRequestHeader(name, value);
			xhr.upload.onprogress = (event) => {
				onBytes(event.loaded - sent);
				sent = event.loaded;
			};
			xhr.onload = () => {
				if (xhr.status >= 200 && xhr.status < 300) {
					onBytes(file.size - sent);
					resolve();
				} else {
					onBytes(-sent);
					reject(new Error(`${file.name}: the storage refused it (${xhr.status})`));
				}
			};
			xhr.onerror = () => {
				onBytes(-sent);
				reject(
					new Error(
						`${file.name}: couldn’t reach the storage. Check its CORS settings under Settings → Storage.`
					)
				);
			};
			xhr.send(file);
		});
	}

	/** Sends a file straight to the storage, then asks the app to take it in. */
	async function uploadDirect(
		file: File,
		plan: Exclude<Plan, { mode: 'chunks' }>,
		section: number | null,
		onBytes: (delta: number) => void
	): Promise<AdminPhoto> {
		const isVideo = file.type.startsWith('video/') || /\.(mp4|m4v|mov|webm)$/i.test(file.name);
		const video = isVideo && plan.poster ? await videoDetails(file) : undefined;
		if (plan.mode === 'direct') {
			await putDirect(file, plan, onBytes);
		} else {
			const { upload } = await import('@vercel/blob/client');
			let sent = 0;
			await upload(plan.key, file, {
				access: 'private',
				handleUploadUrl: `/admin/api/albums/${albumId}/upload/blob`,
				contentType: file.type || undefined,
				multipart: file.size > 64 * 1024 * 1024,
				onUploadProgress: ({ loaded }) => {
					onBytes(loaded - sent);
					sent = loaded;
				}
			});
			onBytes(file.size - sent);
		}
		const reply = await post<{ photo: AdminPhoto }>(`/admin/api/albums/${albumId}/upload/direct`, {
			action: 'finish',
			key: plan.key,
			name: file.name,
			sectionId: section,
			video
		});
		return reply.photo;
	}

	async function uploadOne(
		file: File,
		section: number | null,
		onBytes: (delta: number) => void
	): Promise<AdminPhoto> {
		const plan = await post<Plan>(`/admin/api/albums/${albumId}/upload/direct`, {
			action: 'start',
			name: file.name,
			type: file.type,
			size: file.size
		});
		if (plan.mode !== 'chunks') return uploadDirect(file, plan, section, onBytes);
		chunk = plan.chunkSize;
		const id = uploadId();
		let offset = 0;
		let failures = 0;
		for (;;) {
			try {
				const reply = await sendPiece(file, id, offset, section, onBytes);
				if (reply.photo) return reply.photo;
				offset = reply.received ?? offset;
				failures = 0;
			} catch (error) {
				if (!(error as { retry?: boolean }).retry || ++failures > RETRIES) throw error;
				// Wait a little longer each time, then ask the server where to carry on from.
				await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** failures));
			}
		}
	}

	/** Opens the file picker. */
	export function browse() {
		input?.click();
	}

	export async function start(files: File[]) {
		if (running) return;
		const accepted = files.filter((f) => ACCEPT.includes(f.type) || ACCEPT_EXT.test(f.name));
		skipped = files.length - accepted.length;
		if (!accepted.length) {
			errors = skipped
				? ['Only JPEG, PNG, WebP and GIF photos, and MP4, MOV and WebM videos, can be uploaded.']
				: [];
			return;
		}

		running = true;
		total = accepted.length;
		completed = 0;
		failed = 0;
		errors = [];
		totalBytes = accepted.reduce((sum, file) => sum + file.size, 0);
		loadedBytes = 0;

		// Changing the section mid-way doesn't move files that are already on their way.
		const section = sectionId;
		// Large uploads are processed in small concurrent batches.
		const queue = accepted.slice();
		const worker = async () => {
			for (let file = queue.shift(); file; file = queue.shift()) {
				try {
					const photo = await uploadOne(file, section, (delta) => (loadedBytes += delta));
					onuploaded(photo);
				} catch (error) {
					failed++;
					errors = [...errors, (error as Error).message];
				}
				completed++;
			}
		};
		await Promise.all(Array.from({ length: Math.min(CONCURRENCY, accepted.length) }, worker));

		running = false;
		ondone({ ok: completed - failed, failed, skipped });
	}

	function ondrop(event: DragEvent) {
		event.preventDefault();
		dragging = false;
		start([...(event.dataTransfer?.files ?? [])]);
	}
</script>

{#if running}
	<div class="mb-5 grid gap-[0.65rem] border bg-card px-[1.1rem] py-[0.9rem]" aria-live="polite">
		<div class="flex flex-wrap items-center gap-x-3 gap-y-[0.35rem] text-[0.88rem]">
			<span class="spinner"></span>
			<span>Uploading {Math.min(completed + 1, total)} of {total}</span>
			<span class="subtle text-[0.8rem]">
				{completed - failed} done{failed ? ` · ${failed} failed` : ''} · keep this page open
			</span>
			<strong class="ml-auto tabular-nums">{percent}%</strong>
		</div>
		<div class="h-[3px] overflow-hidden bg-surface-strong">
			<span
				class="block h-full bg-foreground transition-[width] duration-250 ease-editorial"
				style:width="{percent}%"
			></span>
		</div>
	</div>
{:else if dropzone}
	<div
		class={[
			'mb-5 grid justify-items-center gap-2 border border-dashed px-6 py-14 text-center transition-[border-color,background-color] duration-200',
			dragging ? 'border-foreground bg-surface' : 'border-border-strong bg-card'
		]}
		role="region"
		aria-label="Upload photos and videos"
		ondragover={(event) => {
			event.preventDefault();
			dragging = true;
		}}
		ondragleave={() => (dragging = false)}
		{ondrop}
	>
		<Upload size={22} strokeWidth={1.25} />
		<p>
			<strong>Drop photos or videos here</strong> or
			<button
				type="button"
				class="cursor-pointer border-0 bg-transparent p-0 underline underline-offset-3"
				onclick={browse}
			>
				browse files
			</button>
		</p>
		<p class="subtle text-[0.8rem]">
			JPEG, PNG, WebP, GIF, MP4, MOV or WebM · multiple files supported
		</p>
	</div>
{/if}
<input
	bind:this={input}
	type="file"
	accept={ACCEPT.join(',')}
	multiple
	hidden
	onchange={(event) => {
		start([...(event.currentTarget.files ?? [])]);
		event.currentTarget.value = '';
	}}
/>

{#if errors.length}
	<details
		class="mb-5 rounded-md border border-destructive bg-destructive-soft px-4 py-3 text-[0.85rem] text-destructive"
	>
		<summary class="cursor-pointer">
			{errors.length} file{errors.length === 1 ? '' : 's'} could not be uploaded
		</summary>
		<ul class="m-0 mt-2 pl-5">
			{#each errors as message, i (i)}<li>{message}</li>{/each}
		</ul>
	</details>
{/if}
