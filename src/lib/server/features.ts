/**
 * Turning features off (Settings → Features) on the server. `featureForPath` is checked for every
 * request in hooks.server.ts, so an endpoint of a feature that's off answers 404 even if a page
 * forgot to hide its link; pages get the themed 404 from `requireFeature` in their layout.
 */
import { error } from '@sveltejs/kit';
import { featureOn } from './settings.js';
import type { Feature } from '#lib/features.js';

const PATHS: [RegExp, Feature][] = [
	[/^\/admin\/(?:jobs|api\/bookings)(?:\/|$)/, 'jobs'],
	[/^\/site\/calendar\//, 'jobs'],
	[/^\/admin\/(?:invoices|api\/invoices)(?:\/|$)/, 'invoices'],
	[/^\/admin\/(?:enquiries|api\/enquiries)(?:\/|$)/, 'enquiries'],
	[/^\/admin\/(?:leads|api\/leads)(?:\/|$)/, 'leads'],
	[/^\/admin\/analytics(?:\/|$)/, 'analytics'],
	[/^\/(?:admin\/lightroom|admin\/api\/lightroom|api\/lightroom)(?:\/|$)/, 'lightroom'],
	[/^\/(?:admin\/widgets|admin\/api\/widgets|api\/widget)(?:\/|$)/, 'widgets'],
	[
		/^\/(?:mcp|admin\/mcp|admin\/api\/mcp|admin\/oauth|oauth|\.well-known\/(?:oauth-[a-z-]+|openid-configuration))(?:\/|$)/,
		'mcp'
	]
];

/** The feature a path belongs to, if any. */
export function featureForPath(pathname: string): Feature | null {
	for (const [pattern, feature] of PATHS) if (pattern.test(pathname)) return feature;
	return null;
}

/** The feature a path belongs to, when that feature is turned off. */
export function disabledFeatureFor(pathname: string): Feature | null {
	const feature = featureForPath(pathname);
	return feature && !featureOn(feature) ? feature : null;
}

/** For a page's load: a 404 when the feature is off. */
export function requireFeature(feature: Feature) {
	if (!featureOn(feature)) error(404, 'Not found');
}
