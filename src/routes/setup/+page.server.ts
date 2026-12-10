import { fail, redirect } from '@sveltejs/kit';
import {
	announceSetupCode,
	checkCredentials,
	checkSetupCode,
	completeSetup,
	createAdminAccount,
	isSetUp,
	setupComplete
} from '#lib/server/account.js';
import { createAdminSession } from '#lib/server/auth.js';
import { getInvoiceSettings, updateInvoiceSettings } from '#lib/server/billing.js';
import { run } from '#lib/server/db.js';
import { listPasskeys } from '#lib/server/passkeys.js';
import { clientIp, rateLimit } from '#lib/server/ratelimit.js';
import { serverless } from '#lib/server/runtime.js';
import { getSettings, updateSettings } from '#lib/server/settings.js';
import { clearSetupGrant, grantSetup, hasSetupGrant } from '#lib/server/setup.js';
import { configChanged } from '#lib/server/snapshot.js';
import { hasTheme, isScheme, themeSummaries } from '#lib/server/themes.js';
import { parseStorageForm } from '#lib/server/storage/form.js';
import { publicStorageConfig, saveStorageConfig, storageFor } from '#lib/server/storage/index.js';
import { featuresFromForm } from '#lib/features.js';
import type { Actions, PageServerLoad } from './$types';

/** The steps after the account, in order. Each can be skipped. */
const LATER_STEPS = ['storage', 'passkey', 'features', 'site', 'look', 'done'] as const;
type LaterStep = (typeof LATER_STEPS)[number];

function laterStep(value: string | null): LaterStep {
	return LATER_STEPS.includes(value as LaterStep) ? (value as LaterStep) : 'storage';
}

export const load: PageServerLoad = async ({ url, cookies, locals, depends }) => {
	depends('admin:passkeys');
	if (setupComplete() && isSetUp()) redirect(303, locals.isAdmin ? '/admin' : '/admin/login');

	if (!isSetUp()) {
		announceSetupCode();
		const granted = hasSetupGrant(cookies);
		return {
			step: !granted ? 'code' : url.searchParams.get('step') === 'account' ? 'account' : 'start',
			// Where to find the code: a serverless host's logs, or the server's log and DATA_DIR.
			serverless
		} as const;
	}

	if (!locals.isAdmin) redirect(303, '/admin/login?next=/setup');
	const step = laterStep(url.searchParams.get('step'));
	const settings = getSettings();
	return {
		step,
		serverless,
		passkeys: step === 'passkey' ? await listPasskeys() : [],
		storage: {
			current: publicStorageConfig(),
			blobInEnvironment: Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID)
		},
		features: settings.features,
		site: {
			siteTitle: settings.siteTitle,
			ownerName: getInvoiceSettings().sender.name,
			contactEmail: settings.contactEmail
		},
		look: { theme: settings.theme, scheme: settings.scheme, themes: themeSummaries() }
	};
};

function text(data: FormData, name: string, max = 200) {
	return String(data.get(name) ?? '')
		.trim()
		.slice(0, max);
}

export const actions: Actions = {
	/** The setup code from the server's log. */
	code: async (event) => {
		if (isSetUp()) redirect(303, '/setup');
		if (!(await rateLimit(`setup:${clientIp(event)}`, 10, 15 * 60 * 1000))) {
			return fail(429, { error: 'Too many attempts. Wait a few minutes and try again.' });
		}
		const code = text(await event.request.formData(), 'code', 40);
		if (!checkSetupCode(code)) {
			return fail(400, { error: 'That isn’t the setup code. Check the server’s log for it.' });
		}
		grantSetup(event);
		redirect(303, '/setup');
	},

	/** The admin account. Signs straight in. */
	account: async (event) => {
		if (isSetUp() || !hasSetupGrant(event.cookies)) redirect(303, '/setup');
		const data = await event.request.formData();
		const username = text(data, 'username', 60);
		const password = String(data.get('password') ?? '');
		const confirm = String(data.get('confirm') ?? '');
		const problem = checkCredentials(username, password);
		if (problem) return fail(400, { username, error: problem });
		if (password !== confirm) return fail(400, { username, error: 'The passwords don’t match.' });

		if (!(await createAdminAccount(username, password))) {
			return fail(409, { username, error: 'An account was made a moment ago. Sign in instead.' });
		}
		await run(`DELETE FROM settings WHERE key = 'setup-code'`);
		await configChanged();
		clearSetupGrant(event);
		createAdminSession(event);
		redirect(303, '/setup?step=storage');
	},

	/** Where photos are kept. Tested before it's saved; nothing is copied (a new site has none). */
	storage: async ({ request, locals, url }) => {
		if (!locals.isAdmin) redirect(303, '/admin/login?next=/setup');
		const body = Object.fromEntries(await request.formData());
		const parsed = parseStorageForm({ ...body, pathStyle: body.pathStyle === 'true' });
		if (!parsed.ok) return fail(400, { error: parsed.error });
		const store = storageFor(parsed.config) as ReturnType<typeof storageFor> & {
			configureCors?: (origin: string) => Promise<string | null>;
		};
		const problem = await store.test();
		if (problem) return fail(400, { error: problem });
		await saveStorageConfig(parsed.config);
		const warning = store.configureCors ? await store.configureCors(url.origin) : null;
		if (warning) return { warning };
		redirect(303, '/setup?step=passkey');
	},

	/** Which parts of the app to use. All of them can be changed later under Settings → Features. */
	features: async ({ request, locals }) => {
		if (!locals.isAdmin) redirect(303, '/admin/login?next=/setup');
		await updateSettings({ features: featuresFromForm(await request.formData()) });
		redirect(303, '/setup?step=site');
	},

	site: async ({ request, locals }) => {
		if (!locals.isAdmin) redirect(303, '/admin/login?next=/setup');
		const data = await request.formData();
		const siteTitle = text(data, 'siteTitle', 120);
		if (!siteTitle) return fail(400, { error: 'Give the site a name.' });
		const contactEmail = text(data, 'contactEmail', 200);
		if (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
			return fail(400, { error: 'Check the email address.' });
		}
		await updateSettings({ siteTitle, contactEmail });
		const ownerName = text(data, 'ownerName', 200);
		const invoicing = getInvoiceSettings();
		// Only asked for with Invoices on.
		if (data.has('ownerName') && ownerName !== invoicing.sender.name) {
			await updateInvoiceSettings({ sender: { ...invoicing.sender, name: ownerName } });
		}
		redirect(303, '/setup?step=look');
	},

	look: async ({ request, locals }) => {
		if (!locals.isAdmin) redirect(303, '/admin/login?next=/setup');
		const data = await request.formData();
		const theme = text(data, 'theme', 40);
		const scheme = text(data, 'scheme', 10);
		if (!hasTheme(theme) || !isScheme(scheme)) return fail(400, { error: 'Choose a theme.' });
		await updateSettings({ theme, scheme });
		redirect(303, '/setup?step=done');
	},

	finish: async ({ locals }) => {
		if (!locals.isAdmin) redirect(303, '/admin/login?next=/setup');
		await completeSetup();
		redirect(303, '/admin');
	}
};
