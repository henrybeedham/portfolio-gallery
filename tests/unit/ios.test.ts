/**
 * The iPhone app has its own copies of a few things (theme colours, the shuffle, dates, money). Its
 * tests compare them with ios/GalleryTests/Fixtures/reference.json, so that has to say what this
 * code does now.
 */
import fs from 'node:fs';
import { expect, test } from 'vitest';
import { reference } from '../../ios/scripts/reference.js';

// Versions of Node differ over the comma in “Tue, 8 Dec”.
const plain = (value: unknown) =>
	JSON.parse(JSON.stringify(value).replace(/([A-Z][a-z]{2}), /g, '$1 '));

test('the iPhone app is tested against what this code does (bun ios/scripts/reference.ts)', () => {
	const saved = fs.readFileSync('ios/GalleryTests/Fixtures/reference.json', 'utf8');
	expect(plain(reference)).toEqual(plain(JSON.parse(saved)));
});
