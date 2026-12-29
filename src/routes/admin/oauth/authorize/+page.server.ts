import { fail, redirect } from '@sveltejs/kit';
import { clientKind, issueCode, matchesRedirect, readClient } from '#lib/server/oauth.js';
import { featureOn } from '#lib/server/settings.js';
import type { Actions, PageServerLoad } from './$types';

/**
 * The request's OAuth parameters, checked. What's wrong with them is shown here, never sent back to
 * the app: anyone can register one with any address, so a link to this page would then lead
 * wherever they liked.
 */
function check(params: URLSearchParams) {
	const clientId = params.get('client_id');
	const client = readClient(clientId);
	const redirectUri = params.get('redirect_uri') ?? client?.redirectUris[0] ?? '';
	if (!client || !clientId) {
		return {
			ok: false as const,
			problem: 'This app isn’t registered here. Try connecting it again.'
		};
	}
	const kind = clientKind(clientId);
	if (!featureOn(kind)) {
		return {
			ok: false as const,
			problem:
				kind === 'app'
					? 'The iPhone app is turned off. Turn it on under Settings → Features.'
					: 'MCP is turned off. Turn it on under Settings → Features.'
		};
	}
	if (!matchesRedirect(client, redirectUri)) {
		return {
			ok: false as const,
			problem: 'This app asked to return somewhere it didn’t register.'
		};
	}
	if (params.get('response_type') !== 'code') {
		return {
			ok: false as const,
			problem:
				'This app asked to connect in a way this site doesn’t support. Try updating it, then connect it again.'
		};
	}
	const challenge = params.get('code_challenge') ?? '';
	if (params.get('code_challenge_method') !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) {
		return {
			ok: false as const,
			problem:
				'This app didn’t include the security check this site needs (PKCE with S256). Try updating it, then connect it again.'
		};
	}
	// Which phone or iPad it is, to tell them apart in the list of devices.
	const device =
		kind === 'app'
			? (params.get('device') ?? '')
					.replace(/[\u0000-\u001f]/g, '')
					.trim()
					.slice(0, 60) || 'iPhone'
			: '';
	const back = (error: string, description: string) => {
		const url = new URL(redirectUri);
		url.searchParams.set('error', error);
		url.searchParams.set('error_description', description);
		const state = params.get('state');
		if (state) url.searchParams.set('state', state);
		return url.href;
	};
	return { ok: true as const, clientId, client, redirectUri, challenge, kind, device, back };
}

export const load: PageServerLoad = ({ locals, url }) => {
	const request = check(url.searchParams);
	if (!request.ok) return { problem: request.problem };
	if (!locals.isAdmin) {
		redirect(303, `/admin/login?next=${encodeURIComponent(url.pathname + url.search)}`);
	}
	return {
		problem: null,
		app: request.client.name,
		kind: request.kind,
		device: request.device,
		returnsTo: new URL(request.redirectUri).host || request.redirectUri,
		params: Object.fromEntries(url.searchParams)
	};
};

export const actions: Actions = {
	default: async ({ request, locals }) => {
		if (!locals.isAdmin) return fail(401, { problem: 'Sign in again, then connect the app.' });
		const data = await request.formData();
		const params = new URLSearchParams();
		for (const [key, value] of data) if (typeof value === 'string') params.set(key, value);
		const checked = check(params);
		if (!checked.ok) return fail(400, { problem: checked.problem });

		// Sent back to the app by the page, not by a redirect: the site's CSP only lets forms go to
		// its own address, which includes where they redirect.
		if (data.get('decision') !== 'allow') {
			return { location: checked.back('access_denied', 'You chose not to connect the app.') };
		}
		const url = new URL(checked.redirectUri);
		url.searchParams.set(
			'code',
			issueCode(
				checked.clientId,
				checked.client,
				checked.redirectUri,
				checked.challenge,
				checked.device
			)
		);
		const state = params.get('state');
		if (state) url.searchParams.set('state', state);
		url.searchParams.set('iss', new URL(request.url).origin);
		return { location: url.href };
	}
};
