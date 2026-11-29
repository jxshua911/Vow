import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { validateSupabaseBuildConfig } from './scripts/supabaseBuildConfig.ts';

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
  const missing = validateSupabaseBuildConfig(env);

  if (missing.length > 0) {
    throw new Error(
      `VOW build configuration error: set ${missing.join(' and ')} before building. ` +
        'Use an ignored .env.local file for local builds or configure the required CI secrets.',
    );
  }

  return {
    // Capacitor serves the built web app from a local file:// / capacitor:// origin.
    // Relative asset URLs are required; an absolute "/" base can point the WebView
    // at the device root instead of the bundled dist/ assets.
    base: './',
    plugins: [react()],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
  };
});
