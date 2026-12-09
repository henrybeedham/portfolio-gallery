import { adminPageTheme } from '#lib/server/themes.js';
import type { LayoutServerLoad } from './$types';

/** The admin area (sign-in included) in its own theme, when one is set under Settings → Appearance. */
export const load: LayoutServerLoad = () => ({ theme: adminPageTheme() });
