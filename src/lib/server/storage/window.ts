/**
 * How long signed URLs last. They're made for a fixed window (the same URL for a few hours) rather
 * than from the moment they're asked for, so a page loaded twice gets the same image URLs and the
 * browser's cache works.
 */
const WINDOW = 6 * 60 * 60;

export interface SignedUrlWindow {
	/** When the URL is signed from, as SigV4's YYYYMMDDTHHMMSSZ. */
	datetime: string;
	/** Start, in milliseconds. */
	start: number;
	/** How long it lasts from `start`. */
	seconds: number;
	/** Until when, in milliseconds. */
	until: number;
	/** How long a browser may keep a redirect to it: until half an hour before it stops working. */
	cacheSeconds: number;
}

/**
 * Remembers signed URLs for the window they were made in, since each is the same throughout it:
 * a page of photos signs a few hundred, and most were signed for the last visitor.
 */
export function signedUrlCache() {
	let window = '';
	const urls = new Map<string, Promise<string>>();
	return (id: string, datetime: string, sign: () => Promise<string>) => {
		if (datetime !== window || urls.size > 20_000) {
			window = datetime;
			urls.clear();
		}
		let url = urls.get(id);
		if (!url) {
			url = sign();
			url.catch(() => urls.delete(id));
			urls.set(id, url);
		}
		return url;
	};
}

export function signedUrlWindow(
	seconds = WINDOW * 2,
	step = WINDOW,
	now = Date.now()
): SignedUrlWindow {
	const start = step ? Math.floor(now / (step * 1000)) * step * 1000 : now;
	const until = start + seconds * 1000;
	return {
		datetime: new Date(start).toISOString().replace(/[-:]|\.\d{3}/g, ''),
		start,
		seconds,
		until,
		cacheSeconds: Math.max(60, Math.floor((until - now) / 1000) - 1800)
	};
}
