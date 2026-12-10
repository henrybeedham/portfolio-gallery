/**
 * Starts the production build (`node server.js`) on a free port with an empty, throwaway DATA_DIR,
 * as the integration and end-to-end tests need. `bun run build` must have been run first.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

export const TEST_ADMIN = { username: 'admin', password: 'integration-test-password' };

const ROOT = path.resolve(import.meta.dirname, '..');

export interface TestServer {
	url: string;
	dataDir: string;
	stop: () => Promise<void>;
	/** Everything the server has printed, for when a test needs to explain a failure. */
	output: () => string;
}

async function freePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const server = net.createServer();
		server.unref();
		server.on('error', reject);
		server.listen(0, '127.0.0.1', () => {
			const { port } = server.address() as net.AddressInfo;
			server.close(() => resolve(port));
		});
	});
}

export async function startServer(env: Record<string, string> = {}): Promise<TestServer> {
	if (!fs.existsSync(path.join(ROOT, 'build', 'handler.js'))) {
		throw new Error('No production build found. Run `bun run build` before these tests.');
	}
	const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gallery-server-'));
	fs.mkdirSync(path.join(dataDir, 'import'), { recursive: true });
	const port = Number(process.env.TEST_PORT) || (await freePort());
	const url = `http://127.0.0.1:${port}`;
	let log = '';

	const child: ChildProcess = spawn(
		process.execPath,
		['--disable-warning=ExperimentalWarning', 'server.js'],
		{
			cwd: ROOT,
			env: {
				...process.env,
				NODE_ENV: 'production',
				HOST: '127.0.0.1',
				PORT: String(port),
				DATA_DIR: dataDir,
				ADMIN_USERNAME: TEST_ADMIN.username,
				ADMIN_PASSWORD: TEST_ADMIN.password,
				SESSION_SECRET: 'integration-test-session-secret',
				// A real Postgres when TEST_DATABASE_URL is set (CI), otherwise the embedded one in
				// DATA_DIR. Never a DATABASE_URL from the developer's own environment.
				DATABASE_URL: process.env.TEST_DATABASE_URL ?? '',
				POSTGRES_URL: '',
				ORIGIN: '',
				...env
			},
			stdio: ['ignore', 'pipe', 'pipe']
		}
	);
	child.stdout?.on('data', (chunk) => (log += chunk));
	child.stderr?.on('data', (chunk) => (log += chunk));

	const deadline = Date.now() + 30_000;
	for (;;) {
		if (child.exitCode !== null) {
			throw new Error(`The server exited with ${child.exitCode}:\n${log}`);
		}
		try {
			const response = await fetch(`${url}/healthz`);
			if (response.ok) break;
		} catch {
			// not listening yet
		}
		if (Date.now() > deadline) {
			child.kill('SIGKILL');
			throw new Error(`The server didn’t start within 30 seconds:\n${log}`);
		}
		await new Promise((resolve) => setTimeout(resolve, 100));
	}

	return {
		url,
		dataDir,
		output: () => log,
		stop: async () => {
			if (child.exitCode === null) {
				const exited = new Promise((resolve) => child.once('exit', resolve));
				child.kill('SIGTERM');
				await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 5000))]);
				if (child.exitCode === null) child.kill('SIGKILL');
			}
			fs.rmSync(dataDir, { recursive: true, force: true });
		}
	};
}
