import { error } from '@sveltejs/kit';
import { featureOn } from '#lib/server/settings.js';
import type { LayoutServerLoad } from './$types';

/** For MCP apps and the iPhone app; with both turned off under Settings → Features, it's gone. */
export const load: LayoutServerLoad = () => {
	if (!featureOn('mcp') && !featureOn('app')) error(404, 'Not found');
};
