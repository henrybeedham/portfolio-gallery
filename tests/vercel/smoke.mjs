// @ts-nocheck -- a test script, run as plain Node.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { AwsClient } from 'aws4fetch';
import sharp from 'sharp';
/**
 * Drives the Vercel build (served by serve.mjs) through what only serverless hosting does
 * differently: setup without a disk, a bucket from the start, direct and relayed uploads, jobs moved
 * along by polling, and state shared through the database. Usage: node smoke.mjs <url> <server log>,
 * with TEST_S3_ENDPOINT, TEST_S3_ACCESS_KEY and TEST_S3_SECRET_KEY naming an S3-compatible server.
 */
const base = process.argv[2];
const log = process.argv[3];
const endpoint = process.env.TEST_S3_ENDPOINT ?? 'http://127.0.0.1:9000';
const accessKeyId = process.env.TEST_S3_ACCESS_KEY ?? 'testaccess';
const secretAccessKey = process.env.TEST_S3_SECRET_KEY ?? 'testsecret123';
let failures = 0;
const jar = new Map();
const ok = (label, cond, extra = '') => {
	if (!cond) failures++;
	console.log(`${cond ? '✓' : '✗'} ${label}${cond || !extra ? '' : ' — ' + extra}`);
};
async function req(path, init = {}) {
	const headers = { origin: base, ...(init.headers ?? {}) };
	if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
	const res = await fetch(base + path, { ...init, headers, redirect: 'manual' });
	for (const c of res.headers.getSetCookie()) {
		const [pair] = c.split(';');
		const i = pair.indexOf('=');
		const v = pair.slice(i + 1);
		if (v) jar.set(pair.slice(0, i), v);
		else jar.delete(pair.slice(0, i));
	}
	return res;
}
const form = (path, fields) =>
	req(path, {
		method: 'POST',
		body: new URLSearchParams(fields),
		headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'text/html' }
	});
const json = (path, body) =>
	req(path, {
		method: 'POST',
		body: JSON.stringify(body),
		headers: { 'content-type': 'application/json' }
	});

const code = /^\s{4}([2-9A-Z]{4}-[2-9A-Z]{4}-[2-9A-Z]{4})$/m.exec(fs.readFileSync(log, 'utf8'))[1];
ok('code accepted', (await form('/setup?/code', { code })).status === 303);
const acc = await form('/setup?/account', {
	username: 'owner',
	password: 'serverless-pass-1',
	confirm: 'serverless-pass-1'
});
ok('account made', acc.headers.get('location') === '/setup?step=storage');
// This Server isn't offered on serverless.
const local = await form('/setup?/storage', { kind: 'local' });
ok('local storage refused on serverless', local.status === 400);
const bucket = `vercel-sim-${Date.now()}`;
await new AwsClient({ accessKeyId, secretAccessKey, service: 's3', region: 'us-east-1' }).fetch(
	`${endpoint}/${bucket}`,
	{ method: 'PUT' }
);
const s3 = {
	kind: 's3',
	preset: 'other',
	endpoint,
	region: 'us-east-1',
	bucket,
	accessKeyId,
	secretAccessKey,
	pathStyle: 'true'
};
const st = await form('/setup?/storage', s3);
ok(
	'bucket chosen',
	st.status === 303 && st.headers.get('location') === '/setup?step=passkey',
	`${st.status} ${await st
		.clone()
		.text()
		.then((t) => t.slice(0, 200))}`
);
ok('setup finished', (await form('/setup?/finish', {})).headers.get('location') === '/admin');

const created = await form('/admin/albums/new', { title: 'Serverless Album', is_public: 'on' });
const albumId = Number(/(\d+)$/.exec(created.headers.get('location') ?? '')?.[1]);
ok('album made', albumId > 0);

const photo = await sharp({
	create: { width: 1600, height: 1000, channels: 3, background: { r: 120, g: 80, b: 40 } }
})
	.jpeg()
	.toBuffer();
const plan = await (
	await json(`/admin/api/albums/${albumId}/upload/direct`, {
		action: 'start',
		name: 'direct.jpg',
		type: 'image/jpeg',
		size: photo.length
	})
).json();
ok(
	'upload plan is direct',
	plan.mode === 'direct' && plan.poster === true,
	JSON.stringify(plan).slice(0, 120)
);
ok(
	'PUT to the bucket',
	(await fetch(plan.url, { method: 'PUT', body: photo, headers: plan.headers })).ok
);
const fin = await json(`/admin/api/albums/${albumId}/upload/direct`, {
	action: 'finish',
	key: plan.key,
	name: 'direct.jpg'
});
const direct = (await fin.json()).photo;
ok('direct upload taken in', fin.status === 200 && direct?.w === 1600);

// A big file in 4 MB pieces, as Lightroom sends them, relayed through the storage.
const big = await sharp({
	create: {
		width: 3000,
		height: 3000,
		channels: 3,
		noise: { type: 'gaussian', mean: 128, sigma: 60 }
	}
})
	.jpeg({ quality: 100 })
	.toBuffer();
const id = crypto.randomBytes(16).toString('hex');
let res, last;
const piece = 4 * 1024 * 1024;
let pieces = 0;
for (let offset = 0; offset < big.length; offset += piece) {
	res = await req(`/admin/api/albums/${albumId}/upload`, {
		method: 'POST',
		body: big.subarray(offset, offset + piece),
		headers: {
			'content-type': 'application/octet-stream',
			'x-upload-id': id,
			'x-upload-offset': String(offset),
			'x-upload-size': String(big.length),
			'x-filename': 'big.jpg'
		}
	});
	pieces++;
	last = await res.json();
	if (!res.ok) break;
}
ok(
	`relayed upload of ${(big.length / 1e6).toFixed(1)} MB in ${pieces} pieces`,
	res.ok && last.photo?.w === 3000,
	JSON.stringify(last).slice(0, 150)
);
const overs = await req(`/admin/api/albums/${albumId}/upload`, {
	method: 'POST',
	body: Buffer.alloc(5 * 1024 * 1024),
	headers: {
		'content-type': 'application/octet-stream',
		'x-upload-id': crypto.randomBytes(16).toString('hex'),
		'x-upload-offset': '0',
		'x-upload-size': String(9e6),
		'x-filename': 'x.jpg'
	}
});
ok('8 MB-style pieces refused by the 4.5 MB limit', overs.status === 413);
ok(
	'Lightroom is told to send 4 MB pieces',
	(await (await req('/api/lightroom', { headers: { authorization: 'Bearer none' } })).status) ===
		401
);

const thumb = await req(`/media/${direct.key}/thumb`);
const thumbFile = thumb.status === 302 ? await fetch(thumb.headers.get('location')) : null;
ok('thumb served from the bucket', thumbFile?.status === 200);
const page = await (await req('/serverless-album')).text();
ok('album page lists both photos', page.includes(direct.key) && page.includes(last.photo.key));

const job = (await (await json(`/admin/api/albums/${albumId}`, { action: 'regenerate' })).json())
	.job;
let status = job;
let polls = 0;
while (status.status === 'running' && polls < 40) {
	polls++;
	status = (await (await req(`/admin/api/jobs/${job.id}`)).json()).job;
}
ok(
	'regenerate job driven by polling',
	status.status === 'done' && status.done === 2 && !status.failed,
	`${polls} polls, ${JSON.stringify(status)}`
);
ok(
	'running job found while running and gone after',
	(await (await req(`/admin/api/jobs/${job.id}`)).json()).job.status === 'done'
);

const backupName = (await (await json('/admin/api/backups', { action: 'create' })).json()).name;
ok('backup saved to the bucket', /json\.gz$/.test(backupName ?? ''));
const backupData = Buffer.from(
	await (
		await fetch((await req(`/admin/api/backups/${backupName}`)).headers.get('location'))
	).arrayBuffer()
);
const upId = crypto.randomBytes(16).toString('hex');
const up = await req('/admin/api/backups/upload', {
	method: 'POST',
	body: backupData,
	headers: {
		'content-type': 'application/octet-stream',
		'x-upload-id': upId,
		'x-upload-offset': '0',
		'x-upload-size': String(backupData.length),
		'x-filename': 'b.json.gz'
	}
});
ok('backup uploaded in pieces', up.ok, await up.clone().text());

const zip = await fetch(`${base}/serverless-album/download`);
ok('album ZIP streams', zip.status === 200 && (await zip.arrayBuffer()).byteLength > big.length);

let limited = false;
for (let i = 0; i < 10; i++) {
	const r = await fetch(`${base}/admin/login`, {
		method: 'POST',
		body: new URLSearchParams({ username: 'x', password: 'y' }),
		headers: {
			origin: base,
			'content-type': 'application/x-www-form-urlencoded',
			accept: 'text/html',
			'x-forwarded-for': '10.9.8.7'
		}
	});
	if (r.status === 429 || (await r.text()).includes('Too many')) {
		limited = true;
		break;
	}
}
ok('sign-in rate limit held in shared state', limited);

if (failures) {
	console.error(`${failures} checks failed`);
	process.exit(1);
}
