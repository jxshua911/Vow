#!/usr/bin/env node
/**
 * Generate VOW's country-to-price-tier reference from the World Bank's
 * current country/economy classification API.
 *
 * Source: https://api.worldbank.org/v2/country?format=json&per_page=400
 * Classification method: World Bank GNI-per-capita income group.
 *
 * IMPORTANT: This file is an operations aid for configuring Google Play
 * country prices. Google Play remains the purchase-price authority; the app
 * must display the localized priceString returned by Play Billing and must
 * never infer a purchase price from IP address, device locale, or this file.
 *
 * Run: node scripts/generate-regional-pricing.mjs
 */
import { writeFile } from 'node:fs/promises';

const endpoint = 'https://api.worldbank.org/v2/country?format=json&per_page=400';
const priceByIncome = {
  LIC: { incomeGroup: 'low-income', tier: 'entry', priceUsd: '2.99', priceMicros: 2990000 },
  LMC: { incomeGroup: 'lower-middle-income', tier: 'accessible', priceUsd: '4.99', priceMicros: 4990000 },
  UMC: { incomeGroup: 'upper-middle-income', tier: 'moderate', priceUsd: '5.99', priceMicros: 5990000 },
  HIC: { incomeGroup: 'high-income', tier: 'standard', priceUsd: '6.99', priceMicros: 6990000 },
};

const response = await fetch(endpoint, { headers: { accept: 'application/json' } });
if (!response.ok) throw new Error(`World Bank API returned HTTP ${response.status}`);
const payload = await response.json();
if (!Array.isArray(payload) || !Array.isArray(payload[1])) {
  throw new Error('Unexpected World Bank country API response');
}

const economies = payload[1]
  .filter((item) => item.region?.id !== 'NA')
  .filter((item) => /^[A-Z]{2}$/.test(item.iso2Code || ''))
  .filter((item) => priceByIncome[item.incomeLevel?.id])
  .map((item) => ({
    countryCode: item.iso2Code,
    worldBankCode: item.id,
    country: item.name,
    ...priceByIncome[item.incomeLevel.id],
  }))
  .sort((a, b) => a.country.localeCompare(b.country));

const byTier = Object.fromEntries(
  Object.entries(priceByIncome).map(([code, tier]) => [
    tier.tier,
    economies.filter((economy) => economy.tier === tier.tier).map((economy) => economy.countryCode),
  ]),
);

const output = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  source: endpoint,
  methodology: 'World Bank current income group classification (GNI per capita, Atlas method)',
  currencyBasis: 'USD reference price; Google Play applies configured local-currency prices',
  tiers: {
    entry: { incomeGroup: 'low-income', referenceMonthlyUsd: '2.99' },
    accessible: { incomeGroup: 'lower-middle-income', referenceMonthlyUsd: '4.99' },
    moderate: { incomeGroup: 'upper-middle-income', referenceMonthlyUsd: '5.99' },
    standard: { incomeGroup: 'high-income', referenceMonthlyUsd: '6.99' },
  },
  economyCount: economies.length,
  economies,
  countryCodesByTier: byTier,
};

await writeFile(new URL('../regional-pricing-countries.json', import.meta.url), JSON.stringify(output, null, 2) + '\n');
console.log(`Wrote ${economies.length} classified economies to regional-pricing-countries.json`);
