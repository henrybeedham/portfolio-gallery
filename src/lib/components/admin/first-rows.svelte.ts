import { onMount } from 'svelte';
import { pageStart } from '#lib/load-failures.js';

/** More than fills a tall screen. */
const FIRST = 40;

/**
 * Keeps a long table's first HTML small: the server sends the first rows, and the rest are added
 * once the page is running. Arriving from another admin page draws them all straight away, so going
 * back returns to the same place. Call it while the component is being set up.
 */
export function firstRows() {
	let all = $state(pageStart.done);
	onMount(() => {
		all = true;
	});
	return <T>(rows: T[]): T[] => (all ? rows : rows.slice(0, FIRST));
}
