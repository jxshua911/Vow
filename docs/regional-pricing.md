# VOW regional Premium pricing

## Approved monthly reference tiers

| World Bank income group | Tier | USD reference |
| --- | --- | ---: |
| Low income | Entry | $2.99 |
| Lower-middle income | Accessible | $4.99 |
| Upper-middle income | Moderate | $5.99 |
| High income | Standard | $6.99 |

The prices are monthly reference amounts. The approved product uses the exact cents values: 299, 499, 599 and 699.

## Country/economy classification

VOW uses the World Bank's current four-way income classification, based on GNI per capita using the Atlas method. The country/economy list is generated from the World Bank's current API by:

`node scripts/generate-regional-pricing.mjs`

This creates `regional-pricing-countries.json` at the repository root. It includes separately classified economies/territories with valid ISO alpha-2 codes and excludes World Bank aggregate rows. Re-run the generator when the World Bank updates its annual classifications; review changes before updating store prices.

Source: https://datahelpdesk.worldbank.org/knowledgebase/articles/906519-world-bank-country-and-lending-groups

## Google Play implementation boundary

Google Play Billing is authoritative for Android purchase availability and localized prices. The app must display the `priceString` returned by the Play catalogue; it must not calculate a checkout price from IP geolocation, device locale, or a client-side country map.

For each country available in the Play Console product catalogue, configure the monthly base plan's local price to the corresponding approved tier, using the USD reference amount as the pricing anchor and reviewing Play's local-currency rounding/tax treatment. Do not assume automatic currency conversion implements the four income tiers: verify the saved country-level prices in Play Console.

The regional country map is a configuration aid, not a payment entitlement or security boundary. Do not allow users to select a cheaper country manually. Store-country eligibility and the Play purchase token remain authoritative.

Web checkout is not part of this regional rollout. Do not silently apply Android country tiers to Stripe checkout.

## Unclassified locations

If the World Bank API does not provide a supported income group or a valid alpha-2 code, the generator omits that entry for manual review. Never silently assign an unknown economy to the cheapest tier.
