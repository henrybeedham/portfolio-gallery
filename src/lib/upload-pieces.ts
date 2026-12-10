/**
 * Sends a file in pieces (the protocol in upload-receiver.ts), small enough for any host, carrying
 * on after a dropped piece. Resolves with the server's answer to the last piece.
 */
const PIECE = 4 * 1024 * 1024;

export async function sendInPieces<T>(url: string, file: File): Promise<T> {
	const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
		byte.toString(16).padStart(2, '0')
	).join('');
	let offset = 0;
	let failures = 0;
	for (;;) {
		const response = await fetch(url, {
			method: 'POST',
			headers: {
				'content-type': 'application/octet-stream',
				'x-upload-id': id,
				'x-upload-offset': String(offset),
				'x-upload-size': String(file.size),
				'x-filename': encodeURIComponent(file.name)
			},
			body: file.slice(offset, offset + PIECE)
		}).catch(() => null);
		const reply = (await response?.json().catch(() => null)) ?? {};
		if (response?.ok && typeof reply.received !== 'number') return reply as T;
		if (
			response &&
			(response.ok || response.status === 409) &&
			typeof reply.received === 'number'
		) {
			offset = reply.received;
			if (response.ok) failures = 0;
			else if (++failures > 4) throw new Error('The upload kept failing. Please try again.');
			continue;
		}
		if (response && response.status < 500) {
			throw new Error(reply.message ?? `Upload failed (${response.status})`);
		}
		if (++failures > 4) throw new Error('The upload kept failing. Please try again.');
		await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** failures));
	}
}
