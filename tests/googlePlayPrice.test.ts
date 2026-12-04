import test from 'node:test';
import assert from 'node:assert/strict';
import { getGooglePlayPriceLabel, hasGooglePlayPrice } from '../src/lib/googlePlayPrice.ts';

test('shows the localized Google Play price without replacing it with a guessed amount', () => {
  assert.equal(getGooglePlayPriceLabel('RM 23.90', false, true), 'RM 23.90');
  assert.equal(getGooglePlayPriceLabel('€5,99', false, true), '€5,99');
});

test('distinguishes loading from unavailable Android pricing', () => {
  assert.equal(getGooglePlayPriceLabel(null, true, true), 'Loading Google Play price…');
  assert.equal(getGooglePlayPriceLabel('', false, true), 'Price unavailable');
  assert.equal(getGooglePlayPriceLabel(undefined, false, false), 'See price on Android');
});

test('an absent or whitespace-only localized price cannot enable checkout', () => {
  assert.equal(hasGooglePlayPrice('RM 23.90'), true);
  assert.equal(hasGooglePlayPrice(''), false);
  assert.equal(hasGooglePlayPrice('   '), false);
  assert.equal(hasGooglePlayPrice(null), false);
});
