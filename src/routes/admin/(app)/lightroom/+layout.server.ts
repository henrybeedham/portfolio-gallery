import { requireFeature } from '#lib/server/features.js';
import type { LayoutServerLoad } from './$types';

/** Turned off under Settings → Features. */
export const load: LayoutServerLoad = () => requireFeature('lightroom');
