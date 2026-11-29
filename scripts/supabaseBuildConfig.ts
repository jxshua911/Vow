export type SupabaseBuildEnvironment = Record<string, string | undefined>;

export function validateSupabaseBuildConfig(env: SupabaseBuildEnvironment): string[] {
  const missing: string[] = [];

  if (!env.VITE_SUPABASE_URL?.trim()) {
    missing.push('VITE_SUPABASE_URL');
  }

  if (
    !env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() &&
    !env.VITE_SUPABASE_ANON_KEY?.trim()
  ) {
    missing.push('VITE_SUPABASE_PUBLISHABLE_KEY or VITE_SUPABASE_ANON_KEY');
  }

  return missing;
}
