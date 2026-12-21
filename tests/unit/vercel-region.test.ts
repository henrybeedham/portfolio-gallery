import { expect, test } from 'vitest';
import { functionRegions } from '#lib/server/vercel-region.js';

const at = (host: string) => ({
	DATABASE_URL: `postgres://user:p%40ss@${host}/db?sslmode=require`
});

test.each([
	['ep-cool-name-123-pooler.eu-west-2.aws.neon.tech', 'lhr1'],
	['ep-cool-name-123-pooler.c-2.eu-central-1.aws.neon.tech', 'fra1'],
	['ep-cool-name-123.us-east-1.aws.neon.tech', 'iad1'],
	['aws-0-ap-southeast-2.pooler.supabase.com:6543', 'syd1'],
	['gallery.abc123.eu-west-1.rds.amazonaws.com:5432', 'dub1']
])('%s runs in %s', (host, region) => {
	expect(functionRegions(at(host))).toEqual([region]);
});

test('leaves Vercel to choose when the address doesn’t say', () => {
	expect(functionRegions({})).toBeUndefined();
	expect(functionRegions({ DATABASE_URL: 'not a url' })).toBeUndefined();
	expect(functionRegions(at('db.example.com'))).toBeUndefined();
	expect(functionRegions(at('ep-x.eu-nowhere-9.aws.neon.tech'))).toBeUndefined();
});

test('reads POSTGRES_URL too, and FUNCTION_REGION wins', () => {
	const { DATABASE_URL: url } = at('ep-x.eu-west-2.aws.neon.tech');
	expect(functionRegions({ POSTGRES_URL: url })).toEqual(['lhr1']);
	expect(functionRegions({ DATABASE_URL: url, FUNCTION_REGION: 'CDG1' })).toEqual(['cdg1']);
});
