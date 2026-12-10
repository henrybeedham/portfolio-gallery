/**
 * Videos need ffmpeg and ffprobe (the Docker image has them; CI installs them). Without them these
 * tests are skipped, as the app then gives videos a plain poster.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { admin, Client, createAlbum, uploadFile } from './client.js';

function hasFfmpeg() {
	try {
		execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
		execFileSync('ffprobe', ['-version'], { stdio: 'ignore' });
		return true;
	} catch {
		return false;
	}
}

/** A two-second 640×360 test pattern with a tone, as an MP4. */
function makeVideo(): Buffer {
	const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gallery-video-')), 'clip.mp4');
	execFileSync('ffmpeg', [
		'-loglevel',
		'error',
		'-f',
		'lavfi',
		'-i',
		'testsrc=duration=2:size=640x360:rate=25',
		'-f',
		'lavfi',
		'-i',
		'sine=frequency=440:duration=2',
		'-c:v',
		'libx264',
		'-pix_fmt',
		'yuv420p',
		'-c:a',
		'aac',
		'-shortest',
		file
	]);
	return fs.readFileSync(file);
}

describe.skipIf(!hasFfmpeg())('videos', () => {
	test('upload with a poster, size and length, and play and download', async () => {
		const owner = await admin();
		const album = await createAlbum(owner, { title: 'Video Test' });
		const response = await uploadFile(owner, album.id, 'clip.mp4', makeVideo());
		expect(response.status, await response.clone().text()).toBe(200);
		const { photo } = (await response.json()) as {
			photo: { id: number; key: string; kind?: string; duration?: number; w: number; h: number };
		};
		expect(photo).toMatchObject({ kind: 'video', w: 640, h: 360 });
		expect(photo.duration).toBeCloseTo(2, 0);

		const visitor = new Client();
		const poster = await visitor.get(`/media/${photo.key}/thumb`);
		expect(poster.status).toBe(200);
		expect(poster.headers.get('content-type')).toBe('image/webp');

		const original = await visitor.get(`/media/${photo.key}/original`, { range: 'bytes=0-99' });
		expect(original.status).toBe(206);
		expect(original.headers.get('content-type')).toBe('video/mp4');

		// The preview is made in the background; until then the original plays in its place.
		const preview = await visitor.get(`/media/${photo.key}/preview`);
		expect(preview.status).toBe(200);
		expect(preview.headers.get('content-type')).toBe('video/mp4');
	});
});
