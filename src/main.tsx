import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';

const root = document.getElementById('root');

async function hideNativeSplashAfterStartupError() {
  try {
    const { Capacitor } = await import('@capacitor/core');
    if (!Capacitor.isNativePlatform()) return;

    const { SplashScreen } = await import('@capacitor/splash-screen');
    await SplashScreen.hide();
  } catch (error) {
    console.error('[VOW] Could not dismiss the native splash after startup failed:', error);
  }
}

function showBootError(error: unknown) {
  void hideNativeSplashAfterStartupError();
  if (!root) return;
  const message = error instanceof Error ? error.message : String(error ?? 'Unknown startup error');
  root.innerHTML = `
    <main role="alert" style="min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#F7F7F5;color:#111;font-family:Inter,system-ui,sans-serif;text-align:center">
      <div style="max-width:520px">
        <div style="font-size:14px;letter-spacing:.12em;text-transform:uppercase;margin-bottom:16px">VOW</div>
        <h1 style="font-size:24px;margin:0 0 10px">VOW could not start</h1>
        <p style="font-size:14px;line-height:1.6;color:#6B6B6B;margin:0 0 16px">Startup stopped before VOW was ready. Follow the diagnostic below. If it names build-time configuration, install a build made with the VOW repository's protected Actions secrets; restarting this APK will not fix missing configuration.</p>
        <code style="display:block;padding:12px;background:#E8E8E4;border-radius:8px;font-size:12px;line-height:1.5;word-break:break-word;text-align:left">${message.replace(/[&<>"']/g, (char) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[char] || char)}</code>
      </div>
    </main>`;
}

async function bootstrap() {
  try {
    const [{ default: App }, { Capacitor }] = await Promise.all([
      import('./App.tsx'),
      import('@capacitor/core'),
    ]);
    const { initNativeAuthListener } = await import('./lib/nativeAuth');
    const { installGlobalErrorTelemetry, track } = await import('./lib/telemetry');

    if (Capacitor.isNativePlatform()) {
      void initNativeAuthListener();
    } else if (window.location.pathname === '/calendar/oauth/callback') {
      // The OAuth callback is a redirect-only URL; preserve its result, then let
      // the normal SPA boot so Calendar can verify the persisted server state.
      const params = new URLSearchParams(window.location.search);
      try {
        localStorage.setItem('vow:google-calendar-oauth-result', JSON.stringify({
          success: params.get('success') === 'true',
          error: params.get('error') || null,
          receivedAt: Date.now(),
        }));
      } catch (error) {
        console.warn('[VOW Calendar OAuth] Could not persist callback result:', error);
      }
      window.history.replaceState({}, '', '/');
    }

    installGlobalErrorTelemetry();
    void track('app_opened', { source: 'startup' });

    if (!root) throw new Error('VOW startup error: root element was not found.');

    createRoot(root).render(
      <StrictMode>
        <App />
      </StrictMode>
    );
  } catch (error) {
    console.error('[VOW] Startup failed:', error);
    showBootError(error);
  }
}

void bootstrap();
