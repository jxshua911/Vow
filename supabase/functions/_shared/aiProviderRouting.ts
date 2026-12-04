export type AiProvider = "groq" | "mistral" | "nova";

export function providerOrder(keys: Record<AiProvider, boolean>): AiProvider[] {
  return (["groq", "mistral", "nova"] as AiProvider[])
    .filter((provider) => keys[provider]);
}

export function nextConfiguredProvider(
  results: Array<{ provider: AiProvider; ok: boolean }>,
): AiProvider | null {
  if (results.some((result) => result.ok)) return null;
  const failed = new Set(results.filter((result) => !result.ok).map((result) => result.provider));
  const attempts = new Set(results.map((result) => result.provider));
  for (const provider of ["groq", "mistral", "nova"] as AiProvider[]) {
    if (attempts.has(provider) || failed.has(provider)) continue;
    return provider;
  }
  return null;
}
