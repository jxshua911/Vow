import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";
const corsHeaders = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const NATIVE_REDIRECT = "com.vow.app://calendar-callback";
const WEB_REDIRECT = "https://vowglobal.online/calendar/oauth/callback";
const APP_WEB_REDIRECT = "https://app.vowglobal.online/calendar/oauth/callback";
function allowedWebRedirects(): string[] {
  const allowed = [WEB_REDIRECT, APP_WEB_REDIRECT];
  const configuredWebRedirect = Deno.env.get("GOOGLE_CALENDAR_WEB_REDIRECT_URI")?.trim();
  if (configuredWebRedirect) {
    try {
      const parsed = new URL(configuredWebRedirect);
      if (parsed.protocol === "https:" && parsed.pathname === "/calendar/oauth/callback") {
        allowed.push(parsed.origin + parsed.pathname);
      }
    } catch { /* ignore invalid optional override */ }
  }
  return allowed;
}
const GOOGLE_AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
// Listing calendars requires its own read-only scope; creating/editing events
// remains limited to the event scope rather than granting full calendar access.
const CALENDAR_EVENT_SCOPE = "https://www.googleapis.com/auth/calendar.events";
const CALENDAR_LIST_SCOPE = "https://www.googleapis.com/auth/calendar.calendarlist.readonly";
const CALENDAR_SCOPES = [CALENDAR_EVENT_SCOPE, CALENDAR_LIST_SCOPE] as const;
function hasRequiredCalendarScopes(value: unknown): boolean {
  const granted = new Set(String(value || "").split(/\s+/).filter(Boolean));
  return CALENDAR_SCOPES.every((scope) => granted.has(scope));
}
function json(data: unknown, status = 200) { return new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } }); }
function redirectUrl(base: string, params: Record<string, string>) { const url = new URL(base); for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value); return url.toString(); }
serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const supabaseUrl = Deno.env.get("SUPABASE_URL"); const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY"); const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"); const clientId = Deno.env.get("GOOGLE_CALENDAR_CLIENT_ID"); const clientSecret = Deno.env.get("GOOGLE_CALENDAR_CLIENT_SECRET"); const googleRedirectUri = Deno.env.get("GOOGLE_CALENDAR_REDIRECT_URI");
  const configured = Boolean(supabaseUrl && supabaseAnonKey && serviceRoleKey && clientId && clientSecret && googleRedirectUri);
  try {
    if (req.method === "POST") {
      const body = await req.json().catch(() => ({}));
      if (!configured) return json({ connected: false, available: false, configured: false }, body.action === "status" ? 200 : 503);
      const authHeader = req.headers.get("Authorization"); if (!authHeader) return json({ error: "Missing authorization header" }, 401);
      const userClient = createClient(supabaseUrl!, supabaseAnonKey!, { global: { headers: { Authorization: authHeader } } }); const { data: { user }, error: userError } = await userClient.auth.getUser(); if (userError || !user) return json({ error: "Not authenticated" }, 401);
      const admin = createClient(supabaseUrl!, serviceRoleKey!);
      if (body.action === "status") {
        const { data: connection, error } = await admin
          .from("google_calendar_connections")
          .select("id, access_token, refresh_token, scope")
          .eq("user_id", user.id)
          .maybeSingle();
        if (error) throw error;
        const scope = String(connection?.scope || "");
        const hasScopes = hasRequiredCalendarScopes(scope);
        // An access token alone is not a durable connection: it expires.
        // Without a refresh token, the UI must not report the connection as healthy.
        const canRefresh = Boolean(connection?.refresh_token);
        const connected = Boolean(connection?.id && connection?.access_token && hasScopes && canRefresh);
        return json({
          connected,
          needsReauth: Boolean(connection?.id && (!hasScopes || !canRefresh)),
          available: true,
          configured: true,
        });
      }
      if (body.action === "disconnect") {
        const { error: deleteError } = await admin.from("google_calendar_connections").delete().eq("user_id", user.id);
        if (deleteError) throw deleteError;
        return json({ disconnected: true, connected: false, available: true, configured: true });
      }
      if (body.action !== "start") return json({ error: "Unknown action" }, 400);
      const redirectUri = body.redirectUri; if (redirectUri !== NATIVE_REDIRECT && !allowedWebRedirects().includes(redirectUri)) return json({ error: "Invalid application redirect URI" }, 400);
      const state = crypto.randomUUID(); const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
      const { error: saveError } = await admin.from("google_calendar_connections").upsert({ user_id: user.id, oauth_state: state, oauth_state_expires_at: expiresAt, oauth_redirect_uri: redirectUri, updated_at: new Date().toISOString() }, { onConflict: "user_id" }); if (saveError) throw saveError;
      const authorizationUrl = new URL(GOOGLE_AUTHORIZE_URL); authorizationUrl.search = new URLSearchParams({ client_id: clientId!, redirect_uri: googleRedirectUri!, response_type: "code", access_type: "offline", prompt: "consent", state, scope: CALENDAR_SCOPES.join(" ") }).toString();
      return json({ authorizationUrl: authorizationUrl.toString(), available: true, configured: true });
    }
    if (!configured) return new Response("Google Calendar is not configured.", { status: 503, headers: { "Content-Type": "text/plain" } });
    const admin = createClient(supabaseUrl!, serviceRoleKey!);
    const requestUrl = new URL(req.url);
    const code = requestUrl.searchParams.get("code");
    const state = requestUrl.searchParams.get("state");
    const googleError = requestUrl.searchParams.get("error");
    if (!state) return new Response("Missing OAuth state.", { status: 400, headers: { "Content-Type": "text/plain" } });
    const { data: connection, error: lookupError } = await admin.from("google_calendar_connections")
      .update({ oauth_state: null, oauth_state_expires_at: null, updated_at: new Date().toISOString() })
      .eq("oauth_state", state)
      .gt("oauth_state_expires_at", new Date().toISOString())
      .select("user_id, oauth_redirect_uri, refresh_token, scope")
      .maybeSingle();
    if (lookupError) throw lookupError;
    if (!connection) return new Response("Invalid, expired, or already-used OAuth state. Return to VOW and try connecting again.", { status: 400, headers: { "Content-Type": "text/plain" } });
    const callbackUri = connection.oauth_redirect_uri || NATIVE_REDIRECT;
    const finishWithError = async (message: string) => {
      const { error: clearError } = await admin.from("google_calendar_connections").update({ oauth_state: null, oauth_state_expires_at: null, oauth_redirect_uri: null, updated_at: new Date().toISOString() }).eq("user_id", connection.user_id).is("oauth_state", null).eq("oauth_redirect_uri", callbackUri);
      if (clearError) console.error("[VOW Calendar OAuth] Failed to clear unsuccessful OAuth state:", clearError.message);
      console.warn("[VOW Calendar OAuth] Authorization did not complete:", message);
      return Response.redirect(redirectUrl(callbackUri, { success: "false", error: message }), 302);
    };
    if (googleError) return await finishWithError(googleError === "access_denied" ? "Google Calendar access was cancelled." : "Google Calendar authorization was denied.");
    if (!code) return await finishWithError("Google did not return an authorization code. Please try again.");
    const tokenResponse = await fetch(GOOGLE_TOKEN_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ code, client_id: clientId!, client_secret: clientSecret!, redirect_uri: googleRedirectUri!, grant_type: "authorization_code" }) });
    const tokenData = await tokenResponse.json().catch(() => ({}));
    if (!tokenResponse.ok || !tokenData.access_token) {
      console.error("[VOW Calendar OAuth] Token exchange failed:", tokenResponse.status, tokenData.error || "unknown_error");
      return await finishWithError("Google token exchange failed. Please reconnect Google Calendar.");
    }
    const expiresAt = tokenData.expires_in ? new Date(Date.now() + tokenData.expires_in * 1000).toISOString() : null;
    const { error: saveError } = await admin.from("google_calendar_connections").upsert({ user_id: connection.user_id, access_token: tokenData.access_token, refresh_token: tokenData.refresh_token ?? connection.refresh_token ?? null, expires_at: expiresAt, scope: tokenData.scope ?? connection.scope ?? CALENDAR_SCOPES.join(" "), oauth_state: null, oauth_state_expires_at: null, oauth_redirect_uri: null, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (saveError) throw saveError;
    console.info("[VOW Calendar OAuth] Token exchange and connection save completed.");
    return Response.redirect(redirectUrl(callbackUri, { success: "true" }), 302);
  } catch (error) { console.error("[VOW Calendar OAuth]", error); return json({ error: "Google Calendar connection failed. Please try again.", available: false }, 500); }
});
