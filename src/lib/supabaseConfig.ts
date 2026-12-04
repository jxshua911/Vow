export type SupabaseBuildEnvironment = {
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  VITE_SUPABASE_ANON_KEY?: string;
};

export function getSupabaseConfigError(environment: SupabaseBuildEnvironment): string | null {
  const missing: string[] = [];

  if (!environment.VITE_SUPABASE_URL?.trim()) {
    missing.push('VITE_SUPABASE_URL');
  }

  if (!environment.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() && !environment.VITE_SUPABASE_ANON_KEY?.trim()) {
    missing.push('VITE_SUPABASE_PUBLISHABLE_KEY or VITE_SUPABASE_ANON_KEY');
  }

  if (missing.length === 0) return null;

  return `VOW Supabase configuration is missing ${missing.join(' and ')}. Build with the VOW repository's protected Actions secrets; do not use placeholder credentials or share key values.`;
}
