/**
 * Which Vercel region to run in: the one the database is in. Vercel runs functions in Washington,
 * D.C. unless told otherwise, and a page makes several queries one after another, so with a database
 * in Europe or Asia each page would cross an ocean and back for every one of them.
 *
 * Read by vite.config.ts at build time, so this module imports nothing.
 */

/** AWS regions and the Vercel region in the same place (vercel.com/docs/regions). */
const REGIONS: Record<string, string> = {
	'af-south-1': 'cpt1',
	'ap-east-1': 'hkg1',
	'ap-northeast-1': 'hnd1',
	'ap-northeast-2': 'icn1',
	'ap-northeast-3': 'kix1',
	'ap-south-1': 'bom1',
	'ap-southeast-1': 'sin1',
	'ap-southeast-2': 'syd1',
	'ca-central-1': 'yul1',
	'eu-central-1': 'fra1',
	'eu-north-1': 'arn1',
	'eu-west-1': 'dub1',
	'eu-west-2': 'lhr1',
	'eu-west-3': 'cdg1',
	'sa-east-1': 'gru1',
	'us-east-1': 'iad1',
	'us-east-2': 'cle1',
	'us-west-1': 'sfo1',
	'us-west-2': 'pdx1'
};

/**
 * The region from the database's host name, which Neon (`….eu-west-2.aws.neon.tech`), Supabase's
 * pooler (`aws-0-eu-west-2.pooler.supabase.com`) and RDS all put it in. Undefined when it isn't
 * there, which leaves the choice to the project's settings on Vercel. FUNCTION_REGION (a Vercel
 * region such as `lhr1`) decides instead when it's set.
 */
export function functionRegions(env: Record<string, string | undefined>): string[] | undefined {
	const chosen = env.FUNCTION_REGION?.trim().toLowerCase();
	if (chosen) return [chosen];
	let host: string;
	try {
		host = new URL(env.DATABASE_URL || env.POSTGRES_URL || '').hostname.toLowerCase();
	} catch {
		return undefined;
	}
	const aws = /(?:^|[.-])((?:af|ap|ca|eu|sa|us)-[a-z]+-\d)(?=\.)/.exec(host)?.[1];
	const region = aws && REGIONS[aws];
	return region ? [region] : undefined;
}
