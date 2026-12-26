import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function decodeBase64(value: string) {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function constantTimeEqual(a: string, b: string) {
  const aa = new TextEncoder().encode(a);
  const bb = new TextEncoder().encode(b);
  let diff = aa.length ^ bb.length;
  for (let i = 0; i < Math.max(aa.length, bb.length); i++) diff |= (aa[i] || 0) ^ (bb[i] || 0);
  return diff === 0;
}

async function verifySvix(payload: string, request: Request, secret: string) {
  const id = request.headers.get("svix-id") || "";
  const timestamp = request.headers.get("svix-timestamp") || "";
  const signature = request.headers.get("svix-signature") || "";
  if (!id || !timestamp || !signature) return false;
  const timestampNumber = Number(timestamp);
  if (!Number.isFinite(timestampNumber) || Math.abs(Date.now() / 1000 - timestampNumber) > 5 * 60) return false;

  const normalizedSecret = secret.startsWith("whsec_") ? secret.slice(6) : secret;
  let keyBytes: Uint8Array;
  try { keyBytes = decodeBase64(normalizedSecret); } catch { return false; }
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(id + "." + timestamp + "." + payload));
  const expected = btoa(String.fromCharCode(...new Uint8Array(digest)));
  const candidates = signature.split(" ").map((part) => part.split(",")).filter((parts) => parts.length === 2 && parts[0] === "v1").map((parts) => parts[1]);
  return candidates.some((candidate) => constantTimeEqual(candidate, expected));
}

function adminClient() {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("EMAIL_DATABASE_NOT_CONFIGURED");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const webhookSecret = Deno.env.get("RESEND_WEBHOOK_SECRET")?.trim() || "";
  if (!webhookSecret) return json({ error: "Webhook verification is not configured." }, 503);

  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > 256 * 1024) return json({ error: "Payload too large." }, 413);
  if (!(await verifySvix(raw, request, webhookSecret))) return json({ error: "Invalid webhook signature." }, 400);

  let event: Record<string, unknown>;
  try { event = JSON.parse(raw); } catch { return json({ error: "Invalid webhook payload." }, 400); }
  const eventId = request.headers.get("svix-id") || "";
  const eventType = typeof event.type === "string" ? event.type : "";
  const data = event.data && typeof event.data === "object" ? event.data as Record<string, unknown> : {};
  const messageId = typeof data.email_id === "string" ? data.email_id : "";
  if (!eventId || !eventType || !messageId) return json({ error: "Incomplete email event." }, 400);

  try {
    const db = adminClient();
    const inserted = await db.from("vow_email_webhook_events").insert({
      provider_event_id: eventId, event_type: eventType, provider_message_id: messageId, payload: {
        type: eventType, email_id: messageId,
        to: Array.isArray(data.to) ? data.to.slice(0, 10) : [],
        from: typeof data.from === "string" ? data.from.slice(0, 254) : null,
        subject: typeof data.subject === "string" ? data.subject.slice(0, 240) : null,
      },
    }).select("provider_event_id").maybeSingle();

    const duplicate = inserted.error?.code === "23505";
    if (inserted.error && !duplicate) throw new Error("EMAIL_WEBHOOK_LEDGER_WRITE_FAILED");

    const statusByType: Record<string, string> = {
      "email.sent": "accepted",
      "email.delivered": "delivered",
      "email.delivery_delayed": "delivery_delayed",
      "email.bounced": "bounced",
      "email.complained": "complained",
      "email.failed": "failed",
    };
    const newStatus = statusByType[eventType];
    if (!newStatus) return json({ received: true, ignored: true });

    const update: Record<string, unknown> = {
      status: newStatus,
      last_provider_event_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    if (newStatus === "delivered") update.delivered_at = new Date().toISOString();
    if (newStatus === "failed" || newStatus === "bounced" || newStatus === "complained") {
      update.retryable = false;
      update.error_code = eventType.toUpperCase().replace(/[^A-Z0-9]+/g, "_");
      update.error_message = "Delivery status was updated by the email provider.";
    }

    const { data: currentRow, error: currentError } = await db.from("vow_email_events")
      .select("recipient_email,status").eq("provider_message_id", messageId).maybeSingle();
    if (currentError) throw new Error("EMAIL_DELIVERY_STATUS_READ_FAILED");
    // Keep delivery events even for messages sent by Supabase Auth over SMTP;
    // these won't have a row in the internal dispatch ledger.
    const terminalStatuses = new Set(["bounced", "complained", "suppressed"]);
    const shouldApply = Boolean(currentRow)
      && !terminalStatuses.has(String(currentRow?.status))
      && !(currentRow?.status === "delivered" && !["bounced", "complained"].includes(newStatus))
      && !(currentRow?.status === "delivery_delayed" && newStatus === "accepted");
    let emailRow = currentRow;
    if (shouldApply) {
      const { data: updatedRow, error: updateError } = await db.from("vow_email_events")
        .update(update).eq("provider_message_id", messageId)
        .select("recipient_email,status").maybeSingle();
      if (updateError) throw new Error("EMAIL_DELIVERY_STATUS_UPDATE_FAILED");
      emailRow = updatedRow || currentRow;
    }

    const to = Array.isArray(data.to) ? data.to : [];
    const recipient = typeof to[0] === "string" ? to[0].trim().toLowerCase()
      : typeof data.email === "string" ? data.email.trim().toLowerCase()
      : emailRow?.recipient_email || "";

    if (recipient && (eventType === "email.complained" || eventType === "email.bounced")) {
      const incomingReason = eventType === "email.complained" ? "complaint" : "hard_bounce";
      const { data: priorSuppression, error: priorSuppressionError } = await db.from("vow_email_suppressions")
        .select("reason").eq("email", recipient).maybeSingle();
      if (priorSuppressionError) throw new Error("EMAIL_SUPPRESSION_LOOKUP_FAILED");
      const rank: Record<string, number> = { manual_unsubscribe: 1, complaint: 2, hard_bounce: 3, invalid_address: 3 };
      const priorReason = String(priorSuppression?.reason || "");
      const reason = (rank[priorReason] || 0) > (rank[incomingReason] || 0) ? priorReason : incomingReason;
      const { error: suppressionError } = await db.from("vow_email_suppressions").upsert({
        email: recipient, reason, source: "resend", provider_event_id: eventId,
        details: { event_type: eventType, email_id: messageId },
        updated_at: new Date().toISOString(),
      }, { onConflict: "email" });
      if (suppressionError) throw new Error("EMAIL_SUPPRESSION_WRITE_FAILED");
    }

    return json({ received: true, duplicate, status: newStatus, matched: Boolean(emailRow) });
  } catch (error) {
    console.error("[VOW Email Webhook] Event processing failed:", error instanceof Error ? error.message : "unknown");
    return json({ error: "Could not process email event." }, 500);
  }
});
