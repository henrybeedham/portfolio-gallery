import type { WidgetKind } from './types.js';

/**
 * The widget a kind shows with the site's features (Settings → Features): a kind whose feature is
 * off shows the nearest one that's on, so a widget set up before still shows something useful.
 * scriptable/Gallery.js has the same rules (`shownKind`); change both together.
 */
export function shownKind(
	kind: WidgetKind,
	features: { jobs: boolean; invoices: boolean }
): WidgetKind {
	const { jobs, invoices } = features;
	if (kind === 'jobs' && !jobs) return 'activity';
	if (kind === 'money' && !invoices) return 'activity';
	if (kind === 'todo' && !jobs && !invoices) return 'activity';
	if (kind === 'overview' && !(jobs && invoices)) {
		return jobs ? 'jobs' : invoices ? 'money' : 'activity';
	}
	return kind;
}
