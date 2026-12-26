import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const DEPARTMENTS = {
  hello: { from: "VOW Team <hello@vowglobal.online>", replyTo: "hello@vowglobal.online" },
  support: { from: "VOW Support <support@vowglobal.online>", replyTo: "support@vowglobal.online" },
  premium: { from: "VOW Premium <premium@vowglobal.online>", replyTo: "premium@vowglobal.online" },
} as const;

type Department = keyof typeof DEPARTMENTS;
type EmailRow = {
  id: string; event_key: string; department: Department; email_type: "transactional" | "marketing";
  template_key: string; recipient_email: string; sender_email: string; reply_to: string | null;
  subject: string; text_body: string; html_body: string; status: string; attempts: number;
  max_attempts: number; retryable: boolean; provider_message_id: string | null; last_attempt_at: string | null;
  next_attempt_at: string | null; metadata: Record<string, unknown>;
};

function constantTimeEqual(a: string, b: string) {
  const aa = new TextEncoder().encode(a);
  const bb = new TextEncoder().encode(b);
  let diff = aa.length ^ bb.length;
  for (let i = 0; i < Math.max(aa.length, bb.length); i++) diff |= (aa[i] || 0) ^ (bb[i] || 0);
  return diff === 0;
}

function validEmail(value: string) {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function adminClient() {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("EMAIL_DATABASE_NOT_CONFIGURED");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function idempotencyKey(eventKey: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(eventKey));
  const hex = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
  return "vow-email-" + hex;
}

async function deliver(db: ReturnType<typeof adminClient>, row: EmailRow) {
  const terminal = ["accepted", "delivered", "delivery_delayed", "bounced", "complained", "suppressed"];
  if (terminal.includes(row.status)) return { ok: row.status === "accepted" || row.status === "delivered", status: row.status, duplicate: true, provider_message_id: row.provider_message_id };
  if (row.status === "failed" && row.retryable === false) return { ok: false, status: "failed", retryable: false, duplicate: true };
  const now = Date.now();
  const lastAttempt = row.last_attempt_at ? Date.parse(row.last_attempt_at) : Number.NaN;
  if (row.status === "sending" && (!Number.isFinite(lastAttempt) || now - lastAttempt < 10 * 60 * 1000)) {
    return { ok: false, status: "sending", in_progress: true };
  }
  if (row.status === "failed" && row.next_attempt_at && Date.parse(row.next_attempt_at) > now) {
    return { ok: false, status: "failed", retry_scheduled: true };
  }
  if (row.attempts >= row.max_attempts) return { ok: false, status: "failed", attempts_exhausted: true };

  const suppression = await db.from("vow_email_suppressions")
    .select("reason").eq("email", row.recipient_email.toLowerCase()).maybeSingle();
  if (suppression.error) throw new Error("EMAIL_SUPPRESSION_LOOKUP_FAILED");
  const blocksAll = ["hard_bounce", "invalid_address"].includes(String(suppression.data?.reason || ""));
  const blocksMarketing = ["complaint", "manual_unsubscribe"].includes(String(suppression.data?.reason || ""));
  if (blocksAll || (row.email_type === "marketing" && blocksMarketing)) {
    await db.from("vow_email_events").update({ status: "suppressed", error_code: "RECIPIENT_SUPPRESSED", error_message: "Recipient is on the VOW suppression list.", updated_at: new Date().toISOString() }).eq("id", row.id);
    return { ok: false, status: "suppressed" };
  }

  const attemptNumber = Number(row.attempts || 0) + 1;
  const claimed = await db.from("vow_email_events").update({
    status: "sending", attempts: attemptNumber, last_attempt_at: new Date(now).toISOString(),
    next_attempt_at: null, error_code: null, error_message: null, updated_at: new Date().toISOString(),
  }).eq("id", row.id).eq("status", row.status).eq("attempts", row.attempts).select("*").maybeSingle();

  if (claimed.error) throw new Error("EMAIL_SEND_CLAIM_FAILED");
  if (!claimed.data) return { ok: false, status: "sending", in_progress: true };

  const resendKey = Deno.env.get("RESEND_API_KEY")?.trim();
  if (!resendKey) {
    const next = attemptNumber < row.max_attempts ? new Date(Date.now() + 5 * 60 * 1000).toISOString() : null;
    await db.from("vow_email_events").update({
      status: "failed", retryable: true, error_code: "RESEND_NOT_CONFIGURED", error_message: "Resend API key is not configured.",
      next_attempt_at: next, updated_at: new Date().toISOString(),
    }).eq("id", row.id);
    return { ok: false, status: "failed" };
  }

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": await idempotencyKey(row.event_key),
      },
      body: JSON.stringify({
        from: row.sender_email,
        to: [row.recipient_email],
        reply_to: row.reply_to || DEPARTMENTS[row.department].replyTo,
        subject: row.subject,
        text: row.text_body,
        html: row.html_body,
        tags: [
          { name: "vow_department", value: row.department },
          { name: "vow_template", value: row.template_key.slice(0, 64).replace(/[^a-zA-Z0-9_-]/g, "-") },
        ],
      }),
    });
    const result = await response.json().catch(() => ({}));
    const messageId = typeof result?.id === "string" ? result.id.trim() : "";
    if (!response.ok || !messageId) {
      const retryable = response.status === 429 || response.status >= 500;
      const next = retryable && attemptNumber < row.max_attempts ? new Date(Date.now() + 5 * 60 * 1000).toISOString() : null;
      await db.from("vow_email_events").update({
        status: "failed", retryable, error_code: "RESEND_HTTP_" + response.status,
        error_message: "Email provider did not accept the message.",
        next_attempt_at: next, updated_at: new Date().toISOString(),
      }).eq("id", row.id);
      console.error("[VOW Email] Provider rejected message; HTTP", response.status);
      return { ok: false, status: "failed" };
    }
    const acceptedAt = new Date().toISOString();
    const safeMetadata = { ...(row.metadata || {}) };
    delete safeMetadata.unsubscribe_url;
    const { error: updateError } = await db.from("vow_email_events").update({
      status: "accepted", retryable: false, provider_message_id: messageId, accepted_at: acceptedAt,
      text_body: "", html_body: "", metadata: safeMetadata,
      error_code: null, error_message: null, updated_at: acceptedAt,
    }).eq("id", row.id);
    if (updateError) {
      console.error("[VOW Email] Provider accepted message but ledger update failed.");
      return { ok: true, status: "accepted", provider_message_id: messageId, ledger_update_failed: true };
    }

    // Reconcile any Resend webhook that arrived before the provider message ID
    // was stored (including messages emitted by Supabase Auth over SMTP).
    let deliveryStatus = "accepted";
    const { data: priorWebhookEvents, error: webhookLookupError } = await db.from("vow_email_webhook_events")
      .select("event_type").eq("provider_message_id", messageId);
    if (webhookLookupError) {
      console.warn("[VOW Email] Could not reconcile early delivery webhook.");
    } else {
      const statusRank: Record<string, { status: string; rank: number }> = {
        "email.sent": { status: "accepted", rank: 1 },
        "email.delivery_delayed": { status: "delivery_delayed", rank: 2 },
        "email.failed": { status: "failed", rank: 3 },
        "email.delivered": { status: "delivered", rank: 4 },
        "email.bounced": { status: "bounced", rank: 5 },
        "email.complained": { status: "complained", rank: 6 },
      };
      let selected: { status: string; rank: number } | null = null;
      for (const webhookEvent of priorWebhookEvents || []) {
        const candidate = statusRank[String(webhookEvent.event_type)];
        if (candidate && (!selected || candidate.rank > selected.rank)) selected = candidate;
      }
      if (selected && selected.status !== "accepted") {
        const update: Record<string, unknown> = { status: selected.status, retryable: false, last_provider_event_at: new Date().toISOString(), updated_at: new Date().toISOString() };
        if (selected.status === "delivered") update.delivered_at = new Date().toISOString();
        if (["failed", "bounced", "complained"].includes(selected.status)) {
          update.error_code = "RESEND_" + selected.status.toUpperCase();
          update.error_message = "Delivery status was reported by the email provider.";
        }
        const { error: reconciliationError } = await db.from("vow_email_events").update(update).eq("id", row.id);
        if (reconciliationError) console.warn("[VOW Email] Could not reconcile early delivery webhook.");
        else deliveryStatus = selected.status;
      }
    }
    return { ok: true, status: "accepted", delivery_status: deliveryStatus, provider_message_id: messageId };
  } catch {
    const next = attemptNumber < row.max_attempts ? new Date(Date.now() + 5 * 60 * 1000).toISOString() : null;
    await db.from("vow_email_events").update({
      status: "failed", retryable: true, error_code: "RESEND_REQUEST_FAILED",
      error_message: "The email provider request could not be completed.",
      next_attempt_at: next, updated_at: new Date().toISOString(),
    }).eq("id", row.id);
    return { ok: false, status: "failed" };
  }
}

async function send(db: ReturnType<typeof adminClient>, input: Record<string, unknown>) {
  const eventKey = typeof input.event_key === "string" ? input.event_key.trim() : "";
  const department = input.department as Department;
  const emailType = input.email_type === "marketing" ? "marketing" : "transactional";
  const templateKey = typeof input.template_key === "string" ? input.template_key.trim() : "";
  const recipient = typeof input.to === "string" ? input.to.trim().toLowerCase() : "";
  const subject = typeof input.subject === "string" ? input.subject.trim() : "";
  const textBody = typeof input.text === "string" ? input.text : "";
  const htmlBody = typeof input.html === "string" ? input.html : "";
  const replyTo = typeof input.reply_to === "string" && input.reply_to.trim() ? input.reply_to.trim().toLowerCase() : DEPARTMENTS[department]?.replyTo;

  if (!eventKey || eventKey.length > 240 || !Object.hasOwn(DEPARTMENTS, department)
      || !templateKey || templateKey.length > 80 || !validEmail(recipient)
      || !subject || subject.length > 240 || !textBody || textBody.length > 50000
      || !htmlBody || htmlBody.length > 100000 || !validEmail(replyTo)) {
    return json({ error: "Invalid email event." }, 400);
  }

  if (emailType === "marketing") {
    const { data: consent, error: consentError } = await db.from("vow_email_marketing_consents")
      .select("consented_at,revoked_at")
      .eq("email", recipient)
      .maybeSingle();
    if (consentError) throw new Error("EMAIL_MARKETING_CONSENT_LOOKUP_FAILED");
    if (!consent || consent.revoked_at) {
      return json({ error: "Explicit marketing consent is required for this recipient.", status: "suppressed", reason: "marketing_consent_required" }, 403);
    }
  }

  let outboundText = textBody;
  let outboundHtml = htmlBody;
  const metadata = input.metadata && typeof input.metadata === "object" ? { ...(input.metadata as Record<string, unknown>) } : {};
  let unsubscribeToken = "";
  let unsubscribeHash = "";
  let unsubscribeUrl = "";
  if (emailType === "marketing") {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    unsubscribeToken = Array.from(bytes).map((byte) => byte.toString(16).padStart(2, "0")).join("");
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(unsubscribeToken));
    unsubscribeHash = Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
    unsubscribeUrl = (Deno.env.get("VOW_EMAIL_UNSUBSCRIBE_URL") || "https://vqsrdausvmfjayffxiuh.supabase.co/functions/v1/vow-email-unsubscribe") + "?token=" + encodeURIComponent(unsubscribeToken);
    outboundText += "\\n\\nYou are receiving this email because you opted in to VOW updates. Unsubscribe: " + unsubscribeUrl;
    outboundHtml += '<hr style="border:0;border-top:1px solid #e5e5e5;margin:28px 0 16px"><p style="font-size:12px;color:#777">You are receiving this email because you opted in to VOW updates. <a href="' + unsubscribeUrl + '">Unsubscribe</a>.</p>';
    metadata.unsubscribe_url = unsubscribeUrl;
  }

  const { data: inserted, error: insertError } = await db.from("vow_email_events").insert({
    event_key: eventKey, department, email_type: emailType, template_key: templateKey,
    recipient_email: recipient, sender_email: DEPARTMENTS[department].from, reply_to: replyTo,
    subject, text_body: outboundText, html_body: outboundHtml, status: "pending",
    attempts: 0, max_attempts: 3, metadata,
  }).select("*").maybeSingle();

  let row = inserted as EmailRow | null;
  if (insertError?.code === "23505") {
    const existing = await db.from("vow_email_events").select("*").eq("event_key", eventKey).maybeSingle();
    if (existing.error || !existing.data) throw new Error("EMAIL_EVENT_LOOKUP_FAILED");
    row = existing.data as EmailRow;
    if (row.recipient_email !== recipient || row.department !== department || row.template_key !== templateKey) {
      return json({ error: "Email idempotency key is already used by a different message." }, 409);
    }
  } else if (insertError) {
    throw new Error("EMAIL_EVENT_CREATE_FAILED");
  }
  if (!row) throw new Error("EMAIL_EVENT_CREATE_FAILED");

  if (inserted && emailType === "marketing") {
    const { error: tokenError } = await db.from("vow_email_unsubscribe_tokens").insert({
      event_key: eventKey, recipient_email: recipient, token_hash: unsubscribeHash,
    });
    if (tokenError) {
      await db.from("vow_email_events").update({
        status: "failed", error_code: "UNSUBSCRIBE_TOKEN_CREATE_FAILED",
        error_message: "The marketing unsubscribe token could not be created.",
        next_attempt_at: null, updated_at: new Date().toISOString(),
      }).eq("id", row.id);
      throw new Error("EMAIL_UNSUBSCRIBE_TOKEN_CREATE_FAILED");
    }
  }
  const delivery = await deliver(db, row);
  return json({ ...delivery, event_key: eventKey });
}

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const expected = Deno.env.get("VOW_PUSH_INTERNAL_SECRET")?.trim() || "";
  const provided = request.headers.get("x-vow-internal-secret")?.trim() || "";
  if (!constantTimeEqual(provided, expected)) return json({ error: "Not authorized." }, 403);

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return json({ error: "Invalid JSON." }, 400); }
  try {
    const db = adminClient();
    if (body.action === "retry") {
      const { data, error } = await db.from("vow_email_events")
        .select("*").in("status", ["pending", "failed", "sending"]).eq("retryable", true)
        .lt("attempts", 3).or("next_attempt_at.is.null,next_attempt_at.lte." + new Date().toISOString())
        .order("created_at", { ascending: true }).limit(25);
      if (error) throw new Error("EMAIL_RETRY_QUEUE_READ_FAILED");
      let accepted = 0; let failed = 0; let suppressed = 0;
      for (const row of (data || []) as EmailRow[]) {
        const result = await deliver(db, row);
        if (result.status === "accepted" || result.status === "delivered") accepted++;
        else if (result.status === "failed") failed++;
        else if (result.status === "suppressed") suppressed++;
      }
      return json({ ok: true, scanned: data?.length || 0, accepted, failed, suppressed });
    }
    if (body.action !== "send") return json({ error: "Unsupported action." }, 400);
    return await send(db, body);
  } catch (error) {
    console.error("[VOW Email] Dispatch failed:", error instanceof Error ? error.message : "unknown");
    return json({ error: "Email dispatch failed." }, 500);
  }
});
