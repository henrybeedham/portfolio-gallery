import { get } from '#lib/server/db.js';

export async function GET() {
	await get('SELECT 1');
	return new Response('ok', { headers: { 'cache-control': 'no-store' } });
}
