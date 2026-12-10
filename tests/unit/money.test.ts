import { describe, expect, test } from 'vitest';
import {
	discountAmount,
	formatHours,
	formatMoney,
	formatPercent,
	formatQuantity,
	invoiceTotal,
	itemsTotal,
	lineAmount,
	moneyInput,
	parseMoney
} from '#lib/money.js';

describe('formatMoney', () => {
	test('formats pence as pounds', () => {
		expect(formatMoney(125050)).toBe('£1,250.50');
		expect(formatMoney(0)).toBe('£0.00');
		expect(formatMoney(-500)).toBe('-£5.00');
	});

	test('treats a missing amount as zero', () => {
		expect(formatMoney(NaN)).toBe('£0.00');
	});
});

describe('parseMoney', () => {
	test.each([
		['£1,250.50', 125050],
		['1250.5', 125050],
		['60', 6000],
		[' 60 ', 6000],
		['.5', 50],
		['-12.34', -1234],
		['0', 0]
	])('%s → %d pence', (input, pence) => {
		expect(parseMoney(input)).toBe(pence);
	});

	test.each(['', 'abc', '1.2.3', '12a', '--1', null, undefined])('rejects %s', (input) => {
		expect(parseMoney(input)).toBeNull();
	});

	test('accepts numbers as pounds', () => {
		expect(parseMoney(12.5)).toBe(1250);
		expect(parseMoney(Infinity)).toBeNull();
	});

	test('rounds to the nearest penny', () => {
		expect(parseMoney('10.999')).toBe(1100);
	});
});

test('moneyInput gives two decimal places', () => {
	expect(moneyInput(6000)).toBe('60.00');
	expect(moneyInput(5)).toBe('0.05');
});

describe('line items and totals', () => {
	test('a line is quantity × rate, rounded to the penny', () => {
		expect(lineAmount({ quantity: 2.5, rate: 4000 })).toBe(10000);
		expect(lineAmount({ quantity: 1 / 3, rate: 100 })).toBe(33);
	});

	test('totals add the lines', () => {
		expect(
			itemsTotal([
				{ quantity: 1, rate: 10000 },
				{ quantity: 3, rate: 1500 }
			])
		).toBe(14500);
		expect(itemsTotal([])).toBe(0);
	});

	test('a percentage discount comes off the subtotal', () => {
		expect(discountAmount(20000, { kind: 'percent', value: 10 })).toBe(2000);
		expect(invoiceTotal([{ quantity: 2, rate: 10000 }], { kind: 'percent', value: 12.5 })).toBe(
			17500
		);
	});

	test('a fixed discount never takes the total below zero', () => {
		expect(discountAmount(5000, { kind: 'amount', value: 8000 })).toBe(5000);
		expect(invoiceTotal([{ quantity: 1, rate: 5000 }], { kind: 'amount', value: 8000 })).toBe(0);
	});

	test('no discount on an empty or negative subtotal', () => {
		expect(discountAmount(0, { kind: 'percent', value: 50 })).toBe(0);
		expect(discountAmount(-100, { kind: 'amount', value: 50 })).toBe(0);
		expect(discountAmount(1000, null)).toBe(0);
	});
});

test('formatPercent, formatQuantity and formatHours', () => {
	expect(formatPercent(10)).toBe('10%');
	expect(formatPercent(12.5)).toBe('12.5%');
	expect(formatQuantity(2.5)).toBe('2.5');
	expect(formatQuantity(1.23456)).toBe('1.235');
	expect(formatQuantity(NaN)).toBe('0');
	expect(formatHours(0)).toBe('—');
	expect(formatHours(0.5)).toBe('30m');
	expect(formatHours(2)).toBe('2h');
	expect(formatHours(2.5)).toBe('2h 30m');
});
