import { createClient } from '@supabase/supabase-js';
import { getSupabaseConfigError } from './supabaseConfig';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
const supabaseKey = supabasePublishableKey || supabaseAnonKey;

const configError = getSupabaseConfigError({
  VITE_SUPABASE_URL: supabaseUrl,
  VITE_SUPABASE_PUBLISHABLE_KEY: supabasePublishableKey,
  VITE_SUPABASE_ANON_KEY: supabaseAnonKey,
});

if (configError || !supabaseUrl || !supabaseKey) {
  throw new Error(configError ?? 'VOW Supabase configuration is invalid.');
}

export const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    flowType: 'pkce',
  },
});
