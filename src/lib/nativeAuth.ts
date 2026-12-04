import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { supabase } from './supabase';
import { PASSWORD_RECOVERY_STORAGE_KEY } from './passwordRecovery';

export const NATIVE_OAUTH_REDIRECT = 'com.vow.app://callback';
export const NATIVE_CALENDAR_REDIRECT = 'com.vow.app://calendar-callback';
export const WEB_CALENDAR_REDIRECT = 'https://vowglobal.online/calendar/oauth/callback';

export async function initNativeAuthListener() {
  const handledUrls = new Set<string>();
  const handleUrl = async (url: string) => {
    if (handledUrls.has(url)) return;
    handledUrls.add(url);
    try {
      const urlObj = new URL(url);
      const isOAuthCallback =
        urlObj.protocol === 'com.vow.app:' &&
        urlObj.hostname === 'callback' &&
        urlObj.pathname === '';
      const isCalendarCallback =
        urlObj.protocol === 'com.vow.app:' &&
        urlObj.hostname === 'calendar-callback' &&
        urlObj.pathname === '';

      if (!isOAuthCallback && !isCalendarCallback) return;

      if (isCalendarCallback) {
        await Browser.close().catch(() => undefined);
        const success = urlObj.searchParams.get('success') === 'true';
        const error = urlObj.searchParams.get('error');
        if (success) {
          window.dispatchEvent(new CustomEvent('vow:google-calendar-connected'));
        } else {
          window.dispatchEvent(new CustomEvent('vow:google-calendar-error', {
            detail: error || 'Google Calendar connection failed.',
          }));
        }
        return;
      }

      await Browser.close().catch(() => undefined);

      // Supabase may return OAuth errors on the callback instead of a code.
      const callbackError = urlObj.searchParams.get('error_description') || urlObj.searchParams.get('error');
      if (callbackError) {
        console.error('[VOW OAuth] Provider returned an error:', callbackError);
        window.dispatchEvent(new CustomEvent('vow:oauth-error', { detail: callbackError }));
        return;
      }

      const code = urlObj.searchParams.get('code');
      if (!code) {
        console.error('[VOW OAuth] Callback received without authorization code.');
        window.dispatchEvent(new CustomEvent('vow:oauth-error', {
          detail: 'Google sign-in returned an incomplete callback. Please try again.',
        }));
        return;
      }

      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) {
        console.error('[VOW OAuth] Failed to exchange code for session:', error);
        window.dispatchEvent(new CustomEvent('vow:oauth-error', { detail: error.message }));
        return;
      }

      if (urlObj.searchParams.get('type') === 'recovery') {
        try {
          window.sessionStorage.setItem(PASSWORD_RECOVERY_STORAGE_KEY, 'true');
        } catch {
          // The auth event is also dispatched for an already-mounted app.
        }
        window.dispatchEvent(new CustomEvent('vow:password-recovery'));
      }
      console.log('[VOW OAuth] Session established successfully.');
      window.dispatchEvent(new CustomEvent('vow:oauth-success'));
    } catch (error) {
      console.error('[VOW OAuth] Callback handling failed:', error);
      window.dispatchEvent(new CustomEvent('vow:oauth-error', {
        detail: error instanceof Error ? error.message : 'Google sign-in failed. Please try again.',
      }));
    }
  };
  const listener = await App.addListener('appUrlOpen', ({ url }) => { void handleUrl(url); });
  // Android may launch VOW cold from the OAuth deep link without firing appUrlOpen.
  try {
    const launch = await App.getLaunchUrl();
    if (launch?.url) await handleUrl(launch.url);
  } catch (error) {
    console.warn('[VOW OAuth] Could not inspect launch URL:', error);
  }
  return listener;
}
