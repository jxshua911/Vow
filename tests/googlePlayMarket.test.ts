import test from 'node:test';
import assert from 'node:assert/strict';
import { tierForCountry } from '../supabase/functions/_shared/googlePlayMarket.ts';

test('uses only a valid Google Play region code and normalizes its case', async () => {
  let lookedUp = '';
  const result = await tierForCountry('my', async (countryCode) => {
    lookedUp = countryCode;
    return { marketTier: 'accessible' };
  });
  assert.equal(lookedUp, 'MY');
  assert.deepEqual(result, { countryCode: 'MY', marketTier: 'accessible' });
});

test('rejects a missing or malformed Play region without attempting a lookup', async () => {
  let lookupCalled = false;
  const lookup = async () => {
    lookupCalled = true;
    return { marketTier: 'standard' };
  };
  await assert.rejects(tierForCountry(null, lookup), /GOOGLE_PLAY_REGION_UNAVAILABLE/);
  await assert.rejects(tierForCountry('USA', lookup), /GOOGLE_PLAY_REGION_UNAVAILABLE/);
  await assert.rejects(tierForCountry('U1', lookup), /GOOGLE_PLAY_REGION_UNAVAILABLE/);
  assert.equal(lookupCalled, false);
});

test('rejects countries that are not enabled in the server-owned market catalog', async () => {
  await assert.rejects(
    tierForCountry('ZZ', async () => ({ marketTier: null })),
    /GOOGLE_PLAY_MARKET_UNMAPPED:ZZ/,
  );
  await assert.rejects(
    tierForCountry('US', async () => ({ marketTier: 'unapproved' })),
    /GOOGLE_PLAY_MARKET_UNMAPPED:US/,
  );
});

test('fails closed when the server market lookup fails', async () => {
  await assert.rejects(
    tierForCountry('US', async () => ({ marketTier: 'standard', error: new Error('lookup unavailable') })),
    /GOOGLE_PLAY_MARKET_LOOKUP_FAILED/,
  );
});
