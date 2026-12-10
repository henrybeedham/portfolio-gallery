/**
 * Starts the production build (`node server.js`) on a free port with an empty, throwaway DATA_DIR,
 * as the integration and end-to-end tests need. `bun run build` must have been run first.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';

export const TEST_ADMIN = { username: 'admin', password: 'integration-test-password' };

const ROOT = path.resolve(import.meta.dirname, '..');

export interface TestServer {
	url: string;
	dataDir: string;
	stop: () => Promise<void>;
	/** The Postgres it uses, or null for the embedded one in `dataDir/postgres`. */
	databaseUrl: string | null;
	/** Everything the server has printed, for when a test needs to explain a failure. */
	output: () => string;
	/**
	 * Stops the server, keeping its data, runs `between` (to change the database, say, as an
	 * upgrade would find it) and starts it again on the same data and port.
	 */
	restart: (between?: () => Promise<void>) => Promise<void>;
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

/** With TEST_DATABASE_URL, a new database of its own on that Postgres server. */
async function createDatabase() {
	const server = process.env.TEST_DATABASE_URL;
	if (!server) return null;
	const name = `gallery_it_${crypto.randomBytes(6).toString('hex')}`;
	const admin = new pg.Client({ connectionString: server });
	await admin.connect();
	await admin.query(`CREATE DATABASE ${name}`);
	await admin.end();
	const url = new URL(server);
	url.pathname = `/${name}`;
	return {
		url: url.toString(),
		drop: async () => {
			const client = new pg.Client({ connectionString: server });
			await client.connect();
			await client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
			await client.end();
		}
	};
}

export async function startServer(env: Record<string, string> = {}): Promise<TestServer> {
	if (!fs.existsSync(path.join(ROOT, 'build', 'handler.js'))) {
		throw new Error('No production build found. Run `bun run build` before these tests.');
	}
	const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gallery-server-'));
	const database = await createDatabase();
	fs.mkdirSync(path.join(dataDir, 'import'), { recursive: true });
	const port = Number(process.env.TEST_PORT) || (await freePort());
	const url = `http://127.0.0.1:${port}`;
	let log = '';

	const launch = async () => {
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
					DATABASE_URL: database?.url ?? '',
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
		return child;
	};

	let child = await launch();

	const halt = async () => {
		if (child.exitCode === null) {
			const exited = new Promise((resolve) => child.once('exit', resolve));
			child.kill('SIGTERM');
			await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 5000))]);
			if (child.exitCode === null) child.kill('SIGKILL');
		}
	};

	return {
		url,
		dataDir,
		databaseUrl: database?.url ?? null,
		output: () => log,
		restart: async (between) => {
			await halt();
			await between?.();
			child = await launch();
		},
		stop: async () => {
			await halt();
			fs.rmSync(dataDir, { recursive: true, force: true });
			await database?.drop();
		}
	};
}
