/**
 * Adds shadcn-svelte components to src/lib/components/ui: `bun run ui:add tabs accordion`.
 *
 * The CLI only accepts import aliases that tsconfig.json maps under `paths`, and this project
 * imports through Node subpath imports (#lib/…) instead, so the mapping is added for the run and
 * the file put back afterwards. New components arrive in shadcn's stock look: restyle them to
 * DESIGN.md before using them (see AGENTS.md › Components).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const file = 'tsconfig.json';
const original = readFileSync(file, 'utf8');
const config = JSON.parse(original);
config.compilerOptions.paths = { '#lib/*': ['./src/lib/*'] };
writeFileSync(file, JSON.stringify(config, null, '\t'));

let status = 1;
try {
	const result = spawnSync(
		'bunx',
		['shadcn-svelte@1.8.2', 'add', ...process.argv.slice(2)],
		{ stdio: 'inherit' }
	);
	status = result.status ?? 1;
} finally {
	writeFileSync(file, original);
}
process.exit(status);
