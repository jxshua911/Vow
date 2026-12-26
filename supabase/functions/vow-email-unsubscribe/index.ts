import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const pageHeaders = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store, max-age=0",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};

function page(title: string, message: string, token?: string, success = false) {
  const button = token && !success
    ? '<form method="POST"><input type="hidden" name="token" value="' + token + '"><button type="submit">Unsubscribe from VOW updates</button></form>'
    : "";
  const html = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + title + ' · VOW</title><body style="margin:0;background:#f7f7f5;color:#172033;font:16px/1.6 Arial,Helvetica,sans-serif"><main style="max-width:560px;margin:12vh auto;padding:32px 24px;background:white;border-radius:16px"><div style="font-weight:700;letter-spacing:.08em;color:#493f91">VOW</div><h1 style="font-size:24px">' + title + '</h1><p>' + message + '</p>' + button + '<p style="margin-top:28px;font-size:12px;color:#777">VOW · <a href="https://vowglobal.online">vowglobal.online</a></p></main><style>button{border:0;border-radius:8px;padding:13px 18px;background:#37306f;color:white;font-weight:600;font-size:15px;cursor:pointer}</style></body></html>';
  return new Response(html, { status: 200, headers: pageHeaders });
}

function adminClient() {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("EMAIL_DATABASE_NOT_CONFIGURED");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function hashToken(token: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (request: Request) => {
  if (!["GET", "POST"].includes(request.method)) return new Response("Method not allowed.", { status: 405 });
  const url = new URL(request.url);
  let token = url.searchParams.get("token") || "";
  if (request.method === "POST") {
    const contentType = request.headers.get("content-type") || "";
    if (contentType.includes("application/x-www-form-urlencoded")) {
      const form = new URLSearchParams(await request.text());
      token = token || form.get("token") || "";
    } else if (contentType.includes("application/json")) {
      const body = await request.json().catch(() => ({}));
      token = token || (typeof body?.token === "string" ? body.token : "");
    }
  }
  if (!/^[a-f0-9]{64}$/i.test(token)) {
    return new Response("This unsubscribe link is invalid or incomplete.", { status: 400, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  }

  try {
    const db = adminClient();
    const tokenHash = await hashToken(token);
    const { data: stored, error } = await db.from("vow_email_unsubscribe_tokens")
      .select("event_key,recipient_email,used_at")
      .eq("token_hash", tokenHash)
      .maybeSingle();
    if (error || !stored) return page("Link unavailable", "This unsubscribe link is invalid or has expired.");

    if (request.method === "GET") {
      if (stored.used_at) return page("You're unsubscribed", "You will no longer receive VOW marketing updates at this address.", undefined, true);
      return page("Manage email preferences", "You can stop receiving VOW marketing updates. Important account, security and billing messages will still be sent when necessary.", token);
    }

    const { data: existing, error: existingError } = await db.from("vow_email_suppressions")
      .select("reason").eq("email", stored.recipient_email.toLowerCase()).maybeSingle();
    if (existingError) throw new Error("EMAIL_SUPPRESSION_LOOKUP_FAILED");
    if (!existing || existing.reason === "manual_unsubscribe") {
      const { error: suppressionError } = await db.from("vow_email_suppressions").upsert({
        email: stored.recipient_email.toLowerCase(),
        reason: "manual_unsubscribe",
        source: "unsubscribe_link",
        provider_event_id: null,
        details: { event_key: stored.event_key },
        updated_at: new Date().toISOString(),
      }, { onConflict: "email" });
      if (suppressionError) throw new Error("EMAIL_SUPPRESSION_WRITE_FAILED");
    }

    const { error: consentUpdateError } = await db.from("vow_email_marketing_consents")
      .update({ revoked_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("email", stored.recipient_email.toLowerCase())
      .is("revoked_at", null);
    if (consentUpdateError) throw new Error("EMAIL_MARKETING_CONSENT_REVOKE_FAILED");

    const { error: tokenUpdateError } = await db.from("vow_email_unsubscribe_tokens")
      .update({ used_at: new Date().toISOString() })
      .eq("token_hash", tokenHash)
      .is("used_at", null);
    if (tokenUpdateError) throw new Error("EMAIL_UNSUBSCRIBE_TOKEN_UPDATE_FAILED");
    return page("You're unsubscribed", "You will no longer receive VOW marketing updates at this address. Important account, security and billing messages will still be sent when necessary.", undefined, true);
  } catch {
    console.error("[VOW Email Unsubscribe] Request could not be processed.");
    return new Response("We could not update your email preferences. Please contact hello@vowglobal.online.", { status: 500, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  }
});
