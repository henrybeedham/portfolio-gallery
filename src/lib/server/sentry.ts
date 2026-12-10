/**
 * Sends errors to a service that speaks Sentry's protocol (Sentry itself, or self-hosted GlitchTip
 * or Bugsink), when SENTRY_DSN is set. It's one HTTP request per error, an "envelope" as the
 * protocol describes it, so no SDK is needed: https://develop.sentry.dev/sdk/data-model/envelopes/
 */
import crypto from 'node:crypto';
import os from 'node:os';
import { version } from '$app/env';
import { sentryDsn } from './config.js';

interface Target {
	url: string;
	key: string;
	dsn: string;
}

let target: Target | null | undefined;

/** The envelope endpoint and public key from a DSN (`https://<key>@<host>/<project>`). */
export function parseDsn(dsn: string | undefined): Target | null {
	if (!dsn) return null;
	try {
		const url = new URL(dsn);
		const project = url.pathname.split('/').filter(Boolean).pop();
		if (!url.username || !project || !/^https?:$/.test(url.protocol)) return null;
		const prefix = url.pathname.slice(0, url.pathname.lastIndexOf(`/${project}`));
		return {
			url: `${url.protocol}//${url.host}${prefix}/api/${project}/envelope/`,
			key: url.username,
			dsn
		};
	} catch {
		return null;
	}
}

export function sentryConfigured() {
	target ??= parseDsn(sentryDsn);
	return target !== null;
}

/** Stack frames in Sentry's order (oldest call first), from a V8 or Firefox/Safari stack. */
export function stackFrames(stack: string) {
	const frames = [];
	for (const line of stack.split('\n')) {
		const v8 = /^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?$/.exec(line);
		const gecko = /^\s*(.*?)@(.+?):(\d+):(\d+)$/.exec(line);
		const match = v8 ?? gecko;
		if (!match) continue;
		const [, fn, file, lineno, colno] = match;
		frames.push({
			function: fn || '?',
			filename: file,
			lineno: Number(lineno),
			colno: Number(colno),
			in_app: !/node_modules|node:/.test(file)
		});
	}
	return frames.reverse();
}

export interface SentryReport {
	source: 'server' | 'browser';
	name: string;
	message: string;
	stack: string;
	url?: string;
	method?: string;
	userAgent?: string;
	status?: number;
	id?: string;
}

/** Sends one error. Never throws: reporting must not become a problem of its own. */
export async function sendToSentry(report: SentryReport) {
	if (!sentryConfigured() || !target) return;
	const eventId = crypto.randomUUID().replace(/-/g, '');
	const event = {
		event_id: eventId,
		timestamp: Date.now() / 1000,
		platform: report.source === 'browser' ? 'javascript' : 'node',
		level: 'error',
		logger: report.source,
		server_name: os.hostname(),
		release: `portfolio-gallery@${version}`,
		environment: process.env.NODE_ENV === 'production' ? 'production' : 'development',
		tags: { source: report.source, ...(report.id ? { error_id: report.id } : {}) },
		exception: {
			values: [
				{
					type: report.name,
					value: report.message,
					stacktrace: report.stack ? { frames: stackFrames(report.stack) } : undefined
				}
			]
		},
		request: report.url
			? {
					url: report.url,
					method: report.method,
					headers: report.userAgent ? { 'User-Agent': report.userAgent } : undefined
				}
			: undefined,
		contexts: report.status ? { response: { status_code: report.status } } : undefined
	};
	const envelope = [
		JSON.stringify({ event_id: eventId, sent_at: new Date().toISOString(), dsn: target.dsn }),
		JSON.stringify({ type: 'event' }),
		JSON.stringify(event)
	].join('\n');
	try {
		await fetch(target.url, {
			method: 'POST',
			headers: {
				'content-type': 'application/x-sentry-envelope',
				'x-sentry-auth': `Sentry sentry_version=7, sentry_key=${target.key}, sentry_client=portfolio-gallery/${version}`
			},
			body: envelope,
			signal: AbortSignal.timeout(5000)
		});
	} catch (error) {
		console.warn('[gallery] Couldn’t send an error to SENTRY_DSN:', (error as Error).message);
	}
}
