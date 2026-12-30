/**
 * Parts of the app that can be turned off (Settings → Features, and the setup wizard), for sites
 * that only want some of it: a photographer who only delivers galleries never sees jobs or
 * invoices. A feature that's off has no pages, links, endpoints, MCP tools or widget options;
 * its data stays in the database, so turning it back on brings everything back.
 */
export const FEATURES = [
	'jobs',
	'invoices',
	'enquiries',
	'leads',
	'analytics',
	'lightroom',
	'widgets',
	'mcp'
] as const;

export type Feature = (typeof FEATURES)[number];
export type Features = Record<Feature, boolean>;

export const ALL_FEATURES: Features = Object.fromEntries(
	FEATURES.map((feature) => [feature, true])
) as Features;

/** A new site's features, and what one saved before a feature existed gets for it. */
export const DEFAULT_FEATURES: Features = {
	...ALL_FEATURES,
	// Little use until an AI app is connected.
	leads: false
};

export interface FeatureInfo {
	id: Feature;
	label: string;
	description?: string;
	group: 'work' | 'apps';
}

export const FEATURE_INFO: FeatureInfo[] = [
	{
		id: 'jobs',
		label: 'Jobs',
		group: 'work'
	},
	{
		id: 'invoices',
		label: 'Invoices',
		group: 'work'
	},
	{
		id: 'enquiries',
		label: 'Enquiries',
		group: 'work'
	},
	{
		id: 'leads',
		label: 'Leads',
		description: 'Your AI app finds businesses and events to photograph, through MCP.',
		group: 'work'
	},
	{
		id: 'analytics',
		label: 'Analytics',
		group: 'work'
	},
	{
		id: 'lightroom',
		label: 'Lightroom',
		group: 'apps'
	},
	{
		id: 'widgets',
		label: 'Widgets',
		description: 'iPhone widgets, through Scriptable.',
		group: 'apps'
	},
	{
		id: 'mcp',
		label: 'MCP',
		description: 'Connect AI assistants.',
		group: 'apps'
	}
];

/** Stored features over the defaults (DEFAULT_FEATURES), ignoring anything unknown. */
export function parseFeatures(value: unknown, fallback: Features = DEFAULT_FEATURES): Features {
	const stored = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
	return Object.fromEntries(
		FEATURES.map((feature) => [
			feature,
			typeof stored[feature] === 'boolean' ? stored[feature] : fallback[feature]
		])
	) as Features;
}

/** Features from a form: a checkbox or switch per feature, named after it. */
export function featuresFromForm(data: FormData): Features {
	return Object.fromEntries(
		FEATURES.map((feature) => [feature, data.get(feature) === 'on'])
	) as Features;
}
