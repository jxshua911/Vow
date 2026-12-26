ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS preferred_language text NOT NULL DEFAULT 'en';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'user_settings_preferred_language_check'
      AND conrelid = 'public.user_settings'::regclass
  ) THEN
    ALTER TABLE public.user_settings
      ADD CONSTRAINT user_settings_preferred_language_check
      CHECK (preferred_language IN ('en', 'sw', 'fr', 'ar', 'es'));
  END IF;
END
$$;
