/**
 * Lets the iPhone app use the admin's own page loads and form actions over JSON, so it follows the
 * same rules and sees the same data as the website, and nothing is written twice.
 */
import { error, isActionFailure, isRedirect, type RequestEvent } from '@sveltejs/kit';

export type Handler = (event: RequestEvent) => Response | Promise<Response>;

/** Any page's load or action: each is typed for its own route, which this isn't. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyFunction = (event: any) => unknown;

const json = (value: unknown, status = 200) =>
	Response.json(value ?? { ok: true }, { status, headers: { 'cache-control': 'no-store' } });

/** The event with some of it replaced. Everything else (cookies, locals) is the request's own. */
export function withEvent(event: RequestEvent, changes: Record<string, unknown>): RequestEvent {
	return Object.create(
		event,
		Object.fromEntries(
			Object.entries(changes).map(([key, value]) => [key, { value, enumerable: true }])
		)
	);
}

/** A page's data. */
export function view(load: AnyFunction): Handler {
	return async (event) => {
		const page = withEvent(event, { depends: () => {}, untrack: (fn: () => unknown) => fn() });
		try {
			return json(await load(page));
		} catch (problem) {
			if (isRedirect(problem)) return json({ location: problem.location });
			throw problem;
		}
	};
}

/** A JSON object as the form the page would have posted: switches are “on” or left out. */
function asForm(body: Record<string, unknown>) {
	const form = new FormData();
	for (const [name, value] of Object.entries(body)) {
		if (value === false || value === undefined) continue;
		if (value === true) form.set(name, 'on');
		else if (value === null) form.set(name, '');
		else form.set(name, typeof value === 'object' ? JSON.stringify(value) : String(value));
	}
	return form;
}

/**
 * A page's form actions, sent as JSON or (with a file) as a form. With more than one, `action`
 * names which. A failure is a 400 with `message` and the `field` to point at; a page that would go
 * on to another answers with its address, and the `id` at the end of it.
 */
export function submit(actions: Record<string, AnyFunction>): Handler {
	return async (event) => {
		const type = event.request.headers.get('content-type') ?? '';
		let form: FormData;
		if (type.startsWith('multipart/form-data')) {
			form = await event.request.formData();
		} else {
			const body = await event.request.json().catch(() => null);
			if (!body || typeof body !== 'object') error(400, 'Nothing was sent');
			form = asForm(body);
		}
		const names = Object.keys(actions);
		const name = names.length > 1 ? String(form.get('action') ?? '') : names[0];
		if (!Object.hasOwn(actions, name)) error(400, 'Unknown action');
		const request = { formData: async () => form, headers: event.request.headers };
		try {
			const result = await actions[name](withEvent(event, { request }));
			if (isActionFailure(result)) return failed(result.status, result.data);
			return json(result);
		} catch (problem) {
			if (!isRedirect(problem)) throw problem;
			const id = Number(/\/(\d+)$/.exec(problem.location)?.[1]) || null;
			return json({ location: problem.location, id });
		}
	};
}

function failed(status: number, data: unknown) {
	// The homepage's action keeps its result under `enquiry`.
	const outer = (data ?? {}) as Record<string, unknown>;
	const { error: message, field } = (outer.enquiry ?? outer) as { error?: string; field?: string };
	return json({ message: message ?? 'That didn’t work.', field: field ?? null }, status);
}
