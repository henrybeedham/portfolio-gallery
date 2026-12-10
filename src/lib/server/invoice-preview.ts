import crypto from 'node:crypto';
import { put, read } from './ephemeral.js';

/**
 * Rendered previews are kept briefly and served from a normal URL. Loading a PDF from a blob: URL
 * inside the editor would inherit the admin page's Content-Security-Policy (object-src 'none'),
 * which stops browsers' built-in PDF viewers. Kept in shared state, so any server instance can
 * serve one (ephemeral.ts).
 */
const TTL = 5 * 60_000;

export async function storePreview(pdf: Buffer): Promise<string> {
	const token = crypto.randomBytes(16).toString('hex');
	await put(`invoice-preview:${token}`, pdf.toString('base64'), TTL);
	return token;
}

export async function getPreview(token: string): Promise<Buffer | undefined> {
	if (!/^[a-f0-9]{32}$/.test(token)) return undefined;
	const value = await read(`invoice-preview:${token}`);
	return value ? Buffer.from(value, 'base64') : undefined;
}
