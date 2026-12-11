/** Files on this machine's disk, under DATA_DIR: how the app has always kept them. */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { serveFile } from '../files.js';
import type { ObjectInfo, Storage } from './types.js';

async function moveFile(from: string, to: string) {
	await fsp.mkdir(path.dirname(to), { recursive: true });
	try {
		await fsp.rename(from, to);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error;
		await fsp.copyFile(from, to);
		await fsp.rm(from, { force: true });
	}
}

export function localStorage(root: string): Storage & { path(key: string): string } {
	const resolve = (key: string) => {
		const file = path.resolve(root, key);
		if (!file.startsWith(path.resolve(root) + path.sep)) throw new Error(`Bad storage key: ${key}`);
		return file;
	};

	async function stat(key: string): Promise<ObjectInfo | null> {
		try {
			const info = await fsp.stat(resolve(key));
			return info.isFile() ? { size: info.size, modified: info.mtime } : null;
		} catch {
			return null;
		}
	}

	return {
		kind: 'local',
		local: true,
		path: resolve,

		async put(key, body, _options) {
			const file = resolve(key);
			if (Buffer.isBuffer(body)) {
				// Written alongside and renamed into place, so a reader never sees half a file.
				await fsp.mkdir(path.dirname(file), { recursive: true });
				const partial = `${file}.${process.pid}.${Date.now()}.part`;
				await fsp.writeFile(partial, body);
				await fsp.rename(partial, file);
			} else if (body.move) {
				await moveFile(body.file, file);
			} else {
				await fsp.mkdir(path.dirname(file), { recursive: true });
				await fsp.copyFile(body.file, file);
			}
		},

		async read(key) {
			const file = resolve(key);
			try {
				return await fsp.readFile(file);
			} catch {
				return null;
			}
		},

		async stream(key, start = 0) {
			const file = resolve(key);
			if (!(await stat(key))) return null;
			return fs.createReadStream(file, { start, highWaterMark: 1024 * 1024 }) as Readable;
		},

		stat,

		async delete(keys) {
			await Promise.all(keys.map((key) => fsp.rm(resolve(key), { force: true })));
		},

		async copy(from, to) {
			const target = resolve(to);
			await fsp.mkdir(path.dirname(target), { recursive: true });
			await fsp.copyFile(resolve(from), target);
		},

		async *list(prefix) {
			const dir = resolve(prefix.replace(/\/$/, '') || '.');
			let names: string[];
			try {
				names = (await fsp.readdir(dir, { recursive: true })).sort();
			} catch {
				return;
			}
			for (const name of names) {
				const key = path.posix.join(prefix.replace(/\/$/, ''), name.split(path.sep).join('/'));
				const info = await stat(key);
				if (info) yield { key, ...info };
			}
		},

		async url() {
			return null;
		},

		serve(request, key, options) {
			return serveFile(request, resolve(key), options);
		},

		async directUpload() {
			return null;
		},

		async test() {
			try {
				const key = `tmp/storage-test-${Date.now()}`;
				await this.put(key, Buffer.from('ok'), { contentType: 'text/plain' });
				const back = await this.read(key);
				await this.delete([key]);
				return back?.toString() === 'ok' ? null : 'The test file came back different.';
			} catch (error) {
				return `The data folder can’t be written to: ${(error as Error).message}`;
			}
		}
	};
}
