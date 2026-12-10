import { listErrors } from '#lib/server/errors.js';
import { requireAdmin } from '#lib/server/guard.js';
import { sentryConfigured } from '#lib/server/sentry.js';
import type { PageServerLoad } from './$types';

function hostOf(url: string) {
	try {
		return new URL(url).host;
	} catch {
		return url;
	}
}

export const load: PageServerLoad = async ({ locals, depends }) => {
	requireAdmin(locals);
	depends('admin:errors');
	const traces =
		process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT || process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
	return {
		errors: await listErrors(),
		// Where else errors, traces and logs go, which is set with environment variables.
		observability: {
			sentry: sentryConfigured(),
			tracing: traces ? hostOf(traces) : null,
			jsonLogs: process.env.LOG_FORMAT?.toLowerCase() === 'json'
		}
	};
};
