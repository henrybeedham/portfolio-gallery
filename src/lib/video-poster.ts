/**
 * A video's poster frame, size and length, read in the browser. Used when the server has no
 * ffmpeg to do it (serverless hosting); otherwise the server reads them itself.
 */
export interface VideoDetails {
	poster?: string;
	width?: number;
	height?: number;
	duration?: number;
}

export async function videoDetails(file: File): Promise<VideoDetails> {
	const url = URL.createObjectURL(file);
	const video = document.createElement('video');
	video.muted = true;
	video.playsInline = true;
	video.preload = 'auto';
	video.src = url;
	try {
		await new Promise<void>((resolve, reject) => {
			video.onloadeddata = () => resolve();
			video.onerror = () => reject(new Error('unreadable'));
			setTimeout(() => reject(new Error('timeout')), 20_000);
		});
		const duration = Number.isFinite(video.duration) ? video.duration : undefined;
		// A little way in, past any fade from black.
		const at = Math.min(1, (duration ?? 0) / 10);
		if (at > 0) {
			await new Promise<void>((resolve) => {
				video.onseeked = () => resolve();
				video.currentTime = at;
				setTimeout(resolve, 5000);
			});
		}
		const width = video.videoWidth;
		const height = video.videoHeight;
		if (!width || !height) return { duration };
		const scale = Math.min(1, 2048 / Math.max(width, height));
		const canvas = document.createElement('canvas');
		canvas.width = Math.round(width * scale);
		canvas.height = Math.round(height * scale);
		canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
		return { poster: canvas.toDataURL('image/jpeg', 0.85), width, height, duration };
	} catch {
		// The server makes a plain poster instead.
		return {};
	} finally {
		video.removeAttribute('src');
		video.load();
		URL.revokeObjectURL(url);
	}
}
