/**
 * Tailwind classes for the strips of figures at the top of admin pages (dashboard, jobs, invoices,
 * analytics): cells joined by hairlines, each an eyebrow, a serif number and an optional note.
 */
export const statClass = {
	strip:
		'grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-px overflow-hidden rounded-md border bg-border',
	stat: 'grid content-start gap-[0.6rem] bg-card px-6 py-[1.3rem] no-underline',
	/** A stat that links to the list behind it. */
	link: 'grid content-start gap-[0.6rem] bg-card px-6 py-[1.3rem] no-underline hover:bg-surface',
	/** Proportional figures for standalone numbers; lining so money doesn't use old-style digits. */
	value: 'font-serif text-[2rem] leading-none font-normal lining-nums proportional-nums',
	note: 'text-[0.78rem] text-subtle'
};
