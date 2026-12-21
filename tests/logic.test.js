import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deliveryFee, totals, round2 } from '../src/lib/pricing.js';
import { slugify } from '../src/lib/slug.js';

test('delivery fee is charged below the free-delivery threshold', () => {
  assert.equal(deliveryFee(99.99, { delivery_fee: 5, free_delivery_from: 100 }), 5);
});

test('delivery is free at or above the threshold', () => {
  assert.equal(deliveryFee(100, { delivery_fee: 5, free_delivery_from: 100 }), 0);
});

test('no threshold means the fee is always charged', () => {
  assert.equal(deliveryFee(1000, { delivery_fee: 5 }), 5);
});

test('totals match the database example (2 x 40 + 5 = 85)', () => {
  assert.deepEqual(totals(80, { delivery_fee: 5, free_delivery_from: 100 }), { subtotal: 80, fee: 5, total: 85 });
});

test('rounding avoids float noise', () => {
  assert.equal(round2(0.1 + 0.2), 0.3);
});

test('slugify turns Georgian names into valid slugs', () => {
  const s = slugify('ცილის ფხვნილი 1კგ');
  assert.match(s, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.equal(s, 'tsilis-pkhvnili-1kg');
});

test('slugify handles latin, symbols and empties', () => {
  assert.equal(slugify('  Vitamin C (500mg)! '), 'vitamin-c-500mg');
  assert.equal(slugify(''), '');
});
