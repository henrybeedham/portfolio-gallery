import { listApiTokens } from '#lib/server/api-tokens.js';
import { requireAdmin } from '#lib/server/guard.js';
import { availableTools } from '#lib/server/mcp-tools.js';
import { getSettings } from '#lib/server/settings.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, depends, url }) => {
	requireAdmin(locals);
	depends('admin:mcp');
	return {
		endpoint: `${url.origin}/mcp`,
		tokens: await listApiTokens('mcp'),
		tools: availableTools(getSettings().features).map((tool) => ({
			name: tool.name,
			title: tool.title,
			description: tool.description,
			writes: !tool.annotations.readOnlyHint
		}))
	};
};
