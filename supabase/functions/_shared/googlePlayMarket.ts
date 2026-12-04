export type GooglePlayMarketTier = "standard" | "moderate" | "accessible" | "entry";

type MarketLookupResult = {
  marketTier: unknown;
  error?: unknown;
};

function isMarketTier(value: unknown): value is GooglePlayMarketTier {
  return value === "standard" || value === "moderate" || value === "accessible" || value === "entry";
}

export async function tierForCountry(
  playRegionCode: unknown,
  lookup: (countryCode: string) => Promise<MarketLookupResult>,
): Promise<{ countryCode: string; marketTier: GooglePlayMarketTier }> {
  if (typeof playRegionCode !== "string" || !/^[A-Z]{2}$/i.test(playRegionCode)) {
    throw new Error("GOOGLE_PLAY_REGION_UNAVAILABLE");
  }

  const countryCode = playRegionCode.toUpperCase();
  const result = await lookup(countryCode);
  if (result.error) throw new Error("GOOGLE_PLAY_MARKET_LOOKUP_FAILED");
  if (!isMarketTier(result.marketTier)) {
    throw new Error(`GOOGLE_PLAY_MARKET_UNMAPPED:${countryCode}`);
  }

  return { countryCode, marketTier: result.marketTier };
}
