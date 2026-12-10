import { requireFeature } from '#lib/server/features.js';
import type { LayoutServerLoad } from './$types';

/** MCP is turned off under Settings → Features. */
export const load: LayoutServerLoad = () => requireFeature('mcp');
