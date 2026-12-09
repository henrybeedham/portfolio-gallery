import { toast } from 'svelte-sonner';

type ToastKind = 'success' | 'error' | 'info';

interface ConfirmRequest {
	title: string;
	message: string;
	confirmLabel: string;
	danger: boolean;
	resolve: (value: boolean) => void;
}

class Feedback {
	confirmation = $state<ConfirmRequest | null>(null);

	/** A toast (svelte-sonner, shown by FeedbackHost). */
	toast(message: string, kind: ToastKind = 'success') {
		const options = { duration: kind === 'error' ? 6000 : 3500, closeButton: true };
		if (kind === 'error') toast.error(message, options);
		else if (kind === 'info') toast.info(message, options);
		else toast.success(message, options);
	}

	/** A confirmation dialog (an alert dialog in FeedbackHost); resolves true when confirmed. */
	confirm(options: {
		title: string;
		message: string;
		confirmLabel?: string;
		danger?: boolean;
	}): Promise<boolean> {
		this.confirmation?.resolve(false);
		return new Promise((resolve) => {
			this.confirmation = {
				title: options.title,
				message: options.message,
				confirmLabel: options.confirmLabel ?? 'Confirm',
				danger: options.danger ?? false,
				resolve: (value) => {
					this.confirmation = null;
					resolve(value);
				}
			};
		});
	}
}

/** Client-side toasts and confirmation dialogs for the admin area. */
export const feedback = new Feedback();

/** POSTs JSON to an admin endpoint and returns the parsed response, throwing a readable error. */
export async function api<T = Record<string, unknown>>(
	url: string,
	body?: unknown,
	method = 'POST'
): Promise<T> {
	const response = await fetch(url, {
		method,
		headers: body ? { 'content-type': 'application/json' } : undefined,
		body: body ? JSON.stringify(body) : undefined
	});
	if (!response.ok) {
		let message = `Request failed (${response.status})`;
		try {
			const data = await response.json();
			if (data?.message) message = data.message;
		} catch {
			// not JSON
		}
		throw new Error(message);
	}
	return response.json();
}
