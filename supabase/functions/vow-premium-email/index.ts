import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[c] || c));

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return json({ error: "Sign in to continue." }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")
    || (() => {
      try { return JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}").default || ""; }
      catch { return ""; }
    })();
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const resendKey = Deno.env.get("RESEND_API_KEY")?.trim();
  if (!supabaseUrl || !anonKey || !serviceKey || !resendKey) {
    console.error("[VOW Premium Email] Required server configuration is missing.");
    return json({ error: "Premium email delivery is not configured." }, 503);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: { user }, error: authError } = await userClient.auth.getUser();
  if (authError || !user?.email) return json({ error: "A valid signed-in account is required." }, 401);

  const db = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: entitlement, error: entitlementError } = await db.from("vow_user_entitlements")
    .select("plan,status,provider,updated_at")
    .eq("user_id", user.id)
    .maybeSingle();
  if (entitlementError) return json({ error: "We could not verify Premium access." }, 503);
  // Store-backed purchases already send through the verified provider event
  // pipeline. This endpoint handles explicit manual Premium grants only.
  if (entitlement?.plan !== "premium" || entitlement?.status !== "active" || entitlement?.provider !== "manual") {
    return json({ sent: false, skipped: true });
  }

  const activationVersion = entitlement.updated_at || "current";
  const eventKey = `manual-premium:${user.id}:${activationVersion}`;
  const { error: insertError } = await db.from("vow_payment_events").upsert({
    user_id: user.id,
    provider: "manual",
    provider_event_id: eventKey,
    event_type: "premium_confirmation_email",
    amount_minor: null,
    currency: null,
    status: "pending",
    metadata: { activation_updated_at: activationVersion },
  }, { onConflict: "provider,provider_event_id", ignoreDuplicates: true });
  if (insertError) return json({ error: "Email delivery could not be queued." }, 503);

  const { data: emailEvent, error: eventError } = await db.from("vow_payment_events")
    .select("status,metadata")
    .eq("provider", "manual")
    .eq("provider_event_id", eventKey)
    .maybeSingle();
  if (eventError || !emailEvent) return json({ error: "Email delivery could not be checked." }, 503);
  if (emailEvent.status === "sent") return json({ sent: true, duplicate: true });
  if (!["pending", "failed"].includes(String(emailEvent.status))) {
    return json({ sent: false, skipped: true });
  }

  const displayNameRaw = user.user_metadata?.full_name || user.user_metadata?.name || user.email.split("@")[0];
  const displayName = String(displayNameRaw).trim().slice(0, 100) || "there";
  const from = (Deno.env.get("VOW_PREMIUM_FROM_EMAIL") || "VOW Premium <premium@vowglobal.online>").trim();
  const text = [
    `Hi ${displayName},`, "",
    "Your VOW Premium is now active.",
    "You’re all set. Make a plan, take the next step, and keep your VOW.",
    "",
    "Thanks for being part of VOW.",
    "The VOW Team",
    "https://vowglobal.online",
  ].join("\n");
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:auto;color:#202020;line-height:1.6"><p>Hi ${escapeHtml(displayName)},</p><p><strong>Your VOW Premium is now active.</strong></p><p>You’re all set. Make a plan, take the next step, and keep your VOW.</p><p>Thanks for being part of VOW.<br>The VOW Team</p><p><a href="https://vowglobal.online">vowglobal.online</a></p></div>`;

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `vow-premium-manual-${user.id}-${activationVersion}`,
      },
      body: JSON.stringify({
        from,
        to: [user.email],
        subject: "Your VOW Premium is now active",
        text,
        html,
        tags: [{ name: "category", value: "premium-activation" }],
      }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || typeof result?.id !== "string") {
      await db.from("vow_payment_events").update({
        status: "failed",
        metadata: { ...(emailEvent.metadata || {}), provider_http_status: response.status },
      }).eq("provider", "manual").eq("provider_event_id", eventKey);
      return json({ error: "Email delivery failed. Premium remains active." }, 502);
    }

    const { error: updateError } = await db.from("vow_payment_events").update({
      status: "sent",
      metadata: { ...(emailEvent.metadata || {}), resend_message_id: result.id },
    }).eq("provider", "manual").eq("provider_event_id", eventKey);
    if (updateError) return json({ error: "Email status could not be recorded." }, 503);
    return json({ sent: true });
  } catch {
    await db.from("vow_payment_events").update({ status: "failed" })
      .eq("provider", "manual").eq("provider_event_id", eventKey);
    return json({ error: "Email delivery is temporarily unavailable." }, 502);
  }
});
