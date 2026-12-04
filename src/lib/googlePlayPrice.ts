export function getGooglePlayPriceLabel(
  priceString: string | null | undefined,
  loading: boolean,
  isNative: boolean,
): string {
  const localizedPrice = priceString?.trim();
  if (localizedPrice) return localizedPrice;
  if (!isNative) return 'See price on Android';
  return loading ? 'Loading Google Play price…' : 'Price unavailable';
}

export function hasGooglePlayPrice(priceString: string | null | undefined): boolean {
  return Boolean(priceString?.trim());
}
