import type { TestProject } from 'vitest/node';
import { startServer } from '../server.js';

declare module 'vitest' {
	export interface ProvidedContext {
		baseURL: string;
		dataDir: string;
	}
}

/** One production server for every integration test file. */
export default async function setup(project: TestProject) {
	const server = await startServer();
	project.provide('baseURL', server.url);
	project.provide('dataDir', server.dataDir);
	return async () => {
		await server.stop();
	};
}
