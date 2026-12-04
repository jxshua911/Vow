import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { getSupabaseConfigError } from './src/lib/supabaseConfig';

export default defineConfig(({ command, mode }) => {
  if (command === 'build') {
    const configError = getSupabaseConfigError(loadEnv(mode, process.cwd(), 'VITE_SUPABASE_'));
    if (configError) {
      throw new Error(`${configError} Vite build stopped before generating an APK that cannot start.`);
    }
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
