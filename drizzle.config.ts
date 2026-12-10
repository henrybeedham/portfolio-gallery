import { defineConfig } from 'drizzle-kit';

/** `bun run db:generate` writes a migration to drizzle/ from changes to the schema. */
export default defineConfig({
	dialect: 'postgresql',
	schema: './src/lib/server/schema.ts',
	out: './drizzle'
});
