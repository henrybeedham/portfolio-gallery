import { defineEnvVars } from '@sveltejs/kit/env';

const optional = (value: string | undefined) => (value ? value : undefined);

export const variables = defineEnvVars({
	DATA_DIR: {
		description: 'Directory holding the database, originals and generated images.',
		schema: (value) => value || './data'
	},
	DATABASE_URL: {
		description:
			'Postgres connection URL (postgres://…). Unset, an embedded Postgres (PGlite) is kept in DATA_DIR.',
		schema: optional
	},
	POSTGRES_URL: {
		description: 'Read when DATABASE_URL is unset; some hosts (Vercel with Neon) set this name.',
		schema: optional
	},
	IMPORT_DIR: {
		description:
			'Server-side folder that images can be imported from. Defaults to DATA_DIR/import.',
		schema: optional
	},
	ADMIN_USERNAME: {
		description: 'With ADMIN_PASSWORD, the username of the admin account made on first start.',
		schema: (value) => value || 'admin'
	},
	ADMIN_PASSWORD: {
		description:
			'Makes the admin account on first start, skipping the setup wizard. Ignored once the account exists (it lives in the database).',
		schema: optional
	},
	RESET_ADMIN_PASSWORD: {
		description: 'Sets a new admin password on start, for when you’re locked out. Remove it after.',
		schema: optional
	},
	SENTRY_DSN: {
		description:
			'Also sends errors to a Sentry-compatible service (Sentry, GlitchTip, Bugsink…) at this DSN. They’re always listed under Settings → Errors.',
		schema: optional
	},
	SESSION_SECRET: {
		description:
			'Overrides the secret used to sign cookies, which is otherwise generated once and kept in the database.',
		schema: optional
	}
});
