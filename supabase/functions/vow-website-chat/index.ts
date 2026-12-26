import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { normalizeContactEmail } from "./contact-validation.ts";
import { buildWaitlistConfirmationEmail } from "./waitlist-email.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: CORS });

function secret() {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    if (keys.default) return keys.default;
  } catch {}
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
}

const adminDb = () =>
  createClient(Deno.env.get("SUPABASE_URL")!, secret(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });

function clean(value: unknown, max = 4000) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char] || char);
}

type ContactChannel = "general" | "support";

async function dispatchVowEmail(input: Record<string, unknown>) {
  const internalSecret = Deno.env.get("VOW_PUSH_INTERNAL_SECRET")?.trim() || "";
  const supabaseUrl = Deno.env.get("SUPABASE_URL")?.trim() || "";
  if (!internalSecret || !supabaseUrl) return { accepted: false, status: "not_configured" };
  try {
    const response = await fetch(`${supabaseUrl}/functions/v1/vow-email-dispatch`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-vow-internal-secret": internalSecret },
      body: JSON.stringify({ action: "send", ...input }),
    });
    const result = await response.json().catch(() => ({}));
    return {
      accepted: response.ok && result?.status === "accepted",
      status: typeof result?.status === "string" ? result.status : "failed",
      provider_message_id: typeof result?.provider_message_id === "string" ? result.provider_message_id : null,
    };
  } catch {
    return { accepted: false, status: "request_failed" };
  }
}

async function sendContactNotification(input: { id: string; name: string; email: string; subject: string; message: string; channel: ContactChannel }) {
  const isGeneral = input.channel === "general";
  const recipient = isGeneral ? "vowglobalapp@gmail.com" : "support@vowglobal.online";
  const department = isGeneral ? "hello" : "support";
  const label = isGeneral ? "Enquiry" : "Support";
  const safeName = escapeHtml(input.name || "Not provided");
  const safeEmail = escapeHtml(input.email);
  const safeSubject = escapeHtml(input.subject || (isGeneral ? "General enquiry" : "General support"));
  const safeMessage = escapeHtml(input.message).replace(/\n/g, "<br>");
  const topic = input.subject || (isGeneral ? "New enquiry" : "New support request");

  const notification = await dispatchVowEmail({
    event_key: `website-contact-${input.channel}-${input.id}`,
    department,
    email_type: "transactional",
    template_key: "website-contact-notification",
    to: recipient,
    reply_to: input.email,
    subject: `[VOW ${label}] ${topic}`,
    text: `New VOW ${label.toLowerCase()}\nReference: ${input.id}\nName: ${input.name || "Not provided"}\nReply to: ${input.email}\nTopic: ${topic}\n\n${input.message}`,
    html: `<h2>New VOW ${label.toLowerCase()}</h2><p><strong>Reference:</strong> ${escapeHtml(input.id)}</p><p><strong>Name:</strong> ${safeName}</p><p><strong>Reply to:</strong> ${safeEmail}</p><p><strong>Topic:</strong> ${safeSubject}</p><hr><p>${safeMessage}</p>`,
    metadata: { contact_submission_id: input.id, channel: input.channel },
  });

  const greeting = input.name ? `Hi ${input.name},` : "Hi there,";
  const acknowledgement = await dispatchVowEmail({
    event_key: `website-contact-ack-${input.channel}-${input.id}`,
    department,
    email_type: "transactional",
    template_key: "website-contact-acknowledgement",
    to: input.email,
    subject: "We received your message",
    text: `${greeting}\n\nThank you for contacting VOW. We have received your message and our team will review it. If a response is needed, we will reply to this email address.\n\nReference: ${input.id}\n\nThe VOW Team\nhttps://vowglobal.online`,
    html: `<div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:auto;color:#202020;line-height:1.6"><p>${escapeHtml(greeting)}</p><p>Thank you for contacting VOW. We have received your message and our team will review it. If a response is needed, we will reply to this email address.</p><p style="font-size:12px;color:#666">Reference: ${escapeHtml(input.id)}</p><p>The VOW Team<br><a href="https://vowglobal.online">vowglobal.online</a></p></div>`,
    metadata: { contact_submission_id: input.id, channel: input.channel },
  });

  if (!notification.accepted) console.error("contact-email-send-failed", input.channel, notification.status);
  if (!acknowledgement.accepted) console.error("contact-acknowledgement-send-failed", acknowledgement.status);
  return notification.accepted;
}

type WaitlistRecord = {
  id: string;
  email: string;
  created_at: string;
  email_status: "pending" | "sending" | "accepted" | "failed" | "skipped";
  email_attempts: number;
  email_last_attempt_at: string | null;
};

type WaitlistDelivery = {
  email_status: "pending" | "sending" | "accepted" | "failed" | "skipped";
  accepted: boolean;
};

async function sendWaitlistConfirmation(row: WaitlistRecord): Promise<WaitlistDelivery> {
  const db = adminDb();
  const currentStatus = row.email_status || "pending";
  const attempts = Number(row.email_attempts || 0);
  const lastAttempt = row.email_last_attempt_at ? Date.parse(row.email_last_attempt_at) : Number.NaN;
  const now = Date.now();

  if (currentStatus === "accepted") return { email_status: "accepted", accepted: true };
  if (currentStatus === "skipped") return { email_status: "skipped", accepted: false };
  if (attempts >= 3) return { email_status: "failed", accepted: false };
  if (currentStatus === "sending" && Number.isFinite(lastAttempt) && now - lastAttempt < 10 * 60 * 1000) {
    return { email_status: "sending", accepted: false };
  }
  if (currentStatus === "failed" && Number.isFinite(lastAttempt) && now - lastAttempt < 5 * 60 * 1000) {
    return { email_status: "failed", accepted: false };
  }

  // Compare-and-set claim: only one concurrent request can move this row into sending.
  const claim = await db.from("vow_waitlist")
    .update({
      email_status: "sending",
      email_attempts: attempts + 1,
      email_last_attempt_at: new Date(now).toISOString(),
      email_error: null,
    })
    .eq("id", row.id)
    .eq("email_status", currentStatus)
    .eq("email_attempts", attempts)
    .select("id")
    .maybeSingle();

  if (claim.error || !claim.data) {
    if (claim.error) console.error("[VOW Waitlist Email] Could not claim email delivery; database code:", claim.error.code || "unknown");
    return { email_status: "sending", accepted: false };
  }

  const markFailed = async (reason: string): Promise<WaitlistDelivery> => {
    const { error } = await db.from("vow_waitlist")
      .update({ email_status: "failed", email_error: reason })
      .eq("id", row.id);
    if (error) console.error("[VOW Waitlist Email] Could not record failed delivery; database code:", error.code || "unknown");
    return { email_status: "failed", accepted: false };
  };

  const { subject, text, html } = buildWaitlistConfirmationEmail();
  const delivery = await dispatchVowEmail({
    event_key: `waitlist-confirmation-${row.id}`,
    department: "hello",
    email_type: "transactional",
    template_key: "waitlist-confirmation",
    to: row.email,
    subject,
    text,
    html,
    metadata: { waitlist_id: row.id },
  });
  if (!delivery.accepted || !delivery.provider_message_id) {
    return await markFailed(`Shared email dispatch ${delivery.status}`);
  }

  const acceptedAt = new Date().toISOString();
  const { error: recordError } = await db.from("vow_waitlist").update({
    email_status: "accepted",
    email_provider_message_id: delivery.provider_message_id,
    email_accepted_at: acceptedAt,
    email_error: null,
  }).eq("id", row.id);

  if (recordError) {
    console.error("[VOW Waitlist Email] Provider accepted the message but the status update failed; database code:", recordError.code || "unknown");
  }
  return { email_status: "accepted", accepted: true };
}

function clientAddress(req: Request) {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || "";
}

async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function consumeRateLimit(scope: string, identity: string, limit: number, windowSeconds = 60) {
  try {
    const pepper = Deno.env.get("CHAT_RATE_LIMIT_SECRET") || secret();
    const digest = await sha256Hex(pepper + ":" + scope + ":" + identity);
    const { data, error } = await adminDb().schema("website").rpc("consume_chat_rate_limit", {
      p_key: scope + ":" + digest,
      p_limit: limit,
      p_window_seconds: windowSeconds,
    });
    if (error) {
      // Fail open: a missing/broken limiter must not take the public waitlist down.
      console.error("rate-limit-error", error.message);
      return true;
    }
    return data === true;
  } catch (err) {
    // Fail open: rate limiting is protective, not a prerequisite for waitlist access.
    console.error("rate-limit-exception", err instanceof Error ? err.message : String(err));
    return true;
  }
}

async function enforceVisitorRateLimit(req: Request, sessionId?: string, limit = 12) {
  const ip = clientAddress(req);
  if (ip && !(await consumeRateLimit("ip", ip, limit))) return false;
  if (sessionId && !(await consumeRateLimit("session", sessionId, 8))) return false;
  return true;
}

function safeSecretMatch(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = new TextEncoder().encode(provided);
  const b = new TextEncoder().encode(expected);
  let difference = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index++) {
    difference |= (a[index] || 0) ^ (b[index] || 0);
  }
  return difference === 0;
}

function adminEmails() {
  return (Deno.env.get("VOW_WEBSITE_ADMIN_EMAILS") || "vowglobalapp@gmail.com")
    .split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
}

async function requireAdmin(req: Request) {
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) throw new Error("ADMIN_AUTH_REQUIRED");
  const token = auth.slice(7);
  const { data, error } = await adminDb().auth.getUser(token);
  const email = data.user?.email?.toLowerCase() || "";
  if (error || !email || !adminEmails().includes(email)) throw new Error("ADMIN_FORBIDDEN");
  return email;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  try {
    const body = await req.json();
    const action = clean(body?.action, 40);
    if (["message", "messages", "admin_list", "admin_messages", "takeover", "release", "admin_reply", "close"].includes(action)) {
      return json({ error: "The VOW website chat assistant has been discontinued." }, 410);
    }

    if (action === "waitlist_retry") {
      const expected = Deno.env.get("VOW_PUSH_INTERNAL_SECRET")?.trim() || "";
      const provided = req.headers.get("x-vow-internal-secret")?.trim() || "";
      if (!safeSecretMatch(provided, expected)) return json({ error: "Not authorized." }, 403);

      const db = adminDb();
      const { data, error } = await db.from("vow_waitlist")
        .select("id, email, created_at, email_status, email_attempts, email_last_attempt_at")
        .in("email_status", ["pending", "failed", "sending"])
        .lt("email_attempts", 3)
        .order("created_at", { ascending: true })
        .limit(100);
      if (error) throw error;

      const now = Date.now();
      const eligible = (data || []).filter((row) => {
        const lastAttempt = row.email_last_attempt_at ? Date.parse(row.email_last_attempt_at) : Number.NaN;
        if (row.email_status === "pending") return true;
        if (row.email_status === "failed") return !Number.isFinite(lastAttempt) || now - lastAttempt >= 5 * 60 * 1000;
        if (row.email_status === "sending") return !Number.isFinite(lastAttempt) || now - lastAttempt >= 10 * 60 * 1000;
        return false;
      }).slice(0, 25);

      let accepted = 0;
      let failed = 0;
      for (const row of eligible) {
        const result = await sendWaitlistConfirmation(row as WaitlistRecord);
        if (result.email_status === "accepted") accepted++;
        else if (result.email_status === "failed") failed++;
      }

      return json({ ok: true, scanned: data?.length || 0, processed: eligible.length, accepted, failed });
    }

    if (action === "waitlist") {
      const email = clean(body?.email, 240).toLowerCase();
      const honeypot = clean(body?.website, 120);
      if (honeypot) return json({ ok: true });
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return json({ error: "Please enter a valid email address." }, 400);
      }
      if (!(await enforceVisitorRateLimit(req, undefined, 3))) {
        return json({ error: "Too many requests. Please try again in a moment." }, 429);
      }

      const db = adminDb();
      let row: WaitlistRecord | null = null;
      let duplicate = false;

      const existing = await db.from("vow_waitlist")
        .select("id, email, created_at, email_status, email_attempts, email_last_attempt_at")
        .eq("email", email)
        .maybeSingle();
      if (existing.error) throw existing.error;

      if (existing.data) {
        row = existing.data as WaitlistRecord;
        duplicate = true;
      } else {
        const inserted = await db.from("vow_waitlist")
          .insert({
            email,
            source: clean(body?.source, 80) || "website-home",
            email_status: "pending",
            email_attempts: 0,
          })
          .select("id, email, created_at, email_status, email_attempts, email_last_attempt_at")
          .single();

        if (inserted.error?.code === "23505") {
          const raced = await db.from("vow_waitlist")
            .select("id, email, created_at, email_status, email_attempts, email_last_attempt_at")
            .eq("email", email)
            .maybeSingle();
          if (raced.error || !raced.data) throw raced.error || new Error("Waitlist registration could not be retrieved.");
          row = raced.data as WaitlistRecord;
          duplicate = true;
        } else if (inserted.error) {
          throw inserted.error;
        } else {
          row = inserted.data as WaitlistRecord;
        }
      }

      if (!row) throw new Error("Waitlist registration could not be retrieved.");
      const delivery = await sendWaitlistConfirmation(row);

      return json({
        ok: true,
        duplicate,
        submission: { id: row.id, created_at: row.created_at },
        email_status: delivery.email_status,
        email_accepted: delivery.accepted,
      });
    }

    if (action === "contact") {
      const name = clean(body?.name, 120);
      const email = normalizeContactEmail(body?.email);
      const subject = clean(body?.subject, 240);
      const message = clean(body?.message, 6000);
      const honeypot = clean(body?.website, 120);
      if (honeypot) return json({ ok: true });
      if (!email) return json({ error: "Please enter a valid email address." }, 400);
      if (!message) return json({ error: "Email and message are required." }, 400);
      if (!(await enforceVisitorRateLimit(req, undefined, 5))) {
        return json({ error: "Too many requests. Please try again in a moment." }, 429);
      }

      const { data, error } = await adminDb()
        .schema("website").from("contact_submissions")
        .insert({ name: name || null, email, subject: subject || null, message })
        .select("id, created_at")
        .single();
      if (error) throw error;

      const channel: ContactChannel = body?.channel === "general" ? "general" : "support";
      let emailSent = false;
      try {
        emailSent = await sendContactNotification({
          id: data.id,
          name,
          email,
          subject: subject || (channel === "general" ? "General enquiry" : "General support"),
          message,
          channel,
        });
      } catch (sendError) {
        console.error("contact-email-exception", sendError instanceof Error ? sendError.message : String(sendError));
      }
      return json({ ok: true, submission: data, email_sent: emailSent });
    }

    const adminEmail = await requireAdmin(req);
    const db = adminDb();

    if (action === "admin_contacts") {
      const { data, error } = await db
        .schema("website").from("contact_submissions")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      return json({ contacts: data || [] });
    }

    return json({ error: "Unknown action." }, 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message === "ADMIN_AUTH_REQUIRED") return json({ error: "Admin sign-in required." }, 401);
    if (message === "ADMIN_FORBIDDEN") return json({ error: "You are not authorised for the VOW admin console." }, 403);
    console.error("vow-website-chat", message);
    return json({ error: "VOW AI could not complete that request right now." }, 500);
  }
});
