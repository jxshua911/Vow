import { createClient } from 'npm:@supabase/supabase-js@2.57.4';
import { buildSupportEmail } from './emailTemplate.ts';

const headers = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });

function publishableKey(): string {
  const legacy = Deno.env.get('SUPABASE_ANON_KEY');
  if (legacy) return legacy;
  try {
    return JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') || '{}').default || '';
  } catch {
    return '';
  }
}

function secretKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}');
    if (keys.default) return keys.default;
  } catch {
    console.warn('[VOW Support] Invalid secret-key environment JSON.');
  }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
}
const clean = (value: unknown, max: number) => typeof value === 'string' ? value.trim().slice(0, max) : '';


async function dispatchVowEmail(input: Record<string, unknown>) {
  const internalSecret = Deno.env.get("VOW_PUSH_INTERNAL_SECRET")?.trim() || "";
  const supabaseUrl = Deno.env.get("SUPABASE_URL")?.trim() || "";
  if (!internalSecret || !supabaseUrl) return { accepted: false, status: "not_configured", provider_message_id: null as string | null };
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
    return { accepted: false, status: "request_failed", provider_message_id: null as string | null };
  }
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers });
  if (request.method !== 'POST') return json({ error: 'Request could not be processed.' }, 405);
  const auth = request.headers.get('Authorization');
  if (!auth?.startsWith('Bearer ')) return json({ error: 'Request could not be processed.' }, 401);
  const url = Deno.env.get('SUPABASE_URL');
  const publicKey = publishableKey();
  if (!url || !publicKey) {
    console.error('[VOW Support] Supabase URL or publishable key is not configured.');
    return json({ error: 'Support is temporarily unavailable. Please try again later.' }, 503);
  }

  const userClient = createClient(url, publicKey, { global: { headers: { Authorization: auth } } });
  const { data: { user }, error: authError } = await userClient.auth.getUser();
  if (authError || !user) return json({ error: 'Request could not be processed.' }, 401);
  const body = await request.json().catch(() => ({}));
  const requestId = clean(body.request_id, 36);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
    return json({ persisted: false, error: 'Please retry your support request.' }, 422);
  }
  const message = clean(body.message, 10000);
  if (!message) return json({ error: 'Please enter a message before submitting.' }, 422);
  const name = clean(body.name, 120) || 'Not provided';
  const issue = clean(body.issue, 120) || 'Support request';
  const submittedEmail = clean(body.email, 254);
  const email = submittedEmail || user.email || '';
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ persisted: false, error: 'Please enter a valid reply email address.' }, 422);
  }
  const serviceKey = secretKey();
  if (!serviceKey) {
    console.error('[VOW Support] Supabase secret key is not configured; request was not persisted.');
    return json({ persisted: false, error: 'Support is temporarily unavailable. Please try again later.' }, 503);
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  // Allow idempotent retries of the same request, but limit new support
  // submissions to one per account per hour.
  const { data: priorRequest, error: priorRequestError } = await admin
    .from('support_submissions')
    .select('id')
    .eq('client_request_id', requestId)
    .maybeSingle();
  if (priorRequestError) {
    console.error('[VOW Support] Could not check support request idempotency.');
    return json({ persisted: false, error: 'We could not check your existing request. Please try again.' }, 500);
  }
  if (!priorRequest) {
    const cutoff = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const { data: recentRequests, error: recentRequestError } = await admin
      .from('support_submissions')
      .select('id')
      .eq('user_id', user.id)
      .gte('created_at', cutoff)
      .limit(1);
    if (recentRequestError) {
      console.error('[VOW Support] Could not check support submission rate limit.');
      return json({ persisted: false, error: 'Support is temporarily unavailable. Please try again.' }, 503);
    }
    if (recentRequests?.length) {
      return json({ persisted: false, error: 'You can send one support request per hour. Please wait before submitting another.' }, 429);
    }
  }

  let submission: { id: string; created_at: string; delivery_status: string; delivery_id: string | null; user_id: string; name: string; email: string; issue: string; message: string } | null = null;
  const inserted = await admin.from('support_submissions').insert({ client_request_id: requestId, user_id: user.id, name, email, issue, message, delivery_status: 'pending' }).select('id, created_at, delivery_status, delivery_id, user_id, name, email, issue, message').single();
  if (!inserted.error && inserted.data) {
    submission = inserted.data;
  } else if (inserted.error?.code === '23505') {
    const existing = await admin.from('support_submissions').select('id, created_at, delivery_status, delivery_id, user_id, name, email, issue, message').eq('client_request_id', requestId).maybeSingle();
    if (existing.error || !existing.data) {
      console.error('[VOW Support] Idempotent submission lookup failed.');
      return json({ persisted: false, error: "We couldn't check your existing request. Please try again." }, 500);
    }
    const prior = existing.data;
    if (prior.user_id !== user.id || prior.name !== name || prior.email !== email || prior.issue !== issue || prior.message !== message) {
      return json({ persisted: false, error: 'This submission key belongs to a different support request. Please refresh the form and try again.' }, 409);
    }
    if (prior.delivery_id && ['accepted', 'delivered', 'delivery_delayed'].includes(prior.delivery_status)) {
      return json({ persisted: true, accepted: true, delivery_status: prior.delivery_status, duplicate: true });
    }
    submission = prior;
  } else {
    console.error('[VOW Support] Support submission insert failed; no email was sent.');
    return json({ persisted: false, error: "We couldn't submit your request. Please try again." }, 500);
  }
  if (!submission) {
    console.error('[VOW Support] Support submission was not available after insert.');
    return json({ persisted: false, error: "We couldn't submit your request. Please try again." }, 500);
  }
  const recordDelivery = async (values: Record<string, unknown>) => {
    const { error } = await admin.from('support_submissions').update(values).eq('id', submission.id);
    if (error) {
      console.error('[VOW Support] Delivery status update failed; database error code:', error.code || 'unknown');
      return false;
    }
    return true;
  };
  const received = new Date(submission.created_at).toISOString();
  const { subject, text: plainText, html } = buildSupportEmail({
    name,
    email,
    issue,
    message,
    submissionId: submission.id,
    receivedAt: received,
  });

  const notification = await dispatchVowEmail({
    event_key: `support-request-${submission.id}`,
    department: "support",
    email_type: "transactional",
    template_key: "support-request-notification",
    to: "support@vowglobal.online",
    reply_to: email || "support@vowglobal.online",
    subject,
    text: plainText,
    html,
    metadata: { support_submission_id: submission.id, user_id: user.id },
  });

  const recorded = await recordDelivery({
    delivery_status: notification.accepted ? "accepted" : "failed",
    delivery_id: notification.provider_message_id,
    delivery_error: notification.accepted ? null : `Shared email dispatch ${notification.status}`,
  });

  const displayName = String(user.user_metadata?.full_name || user.user_metadata?.name || "").trim().slice(0, 80);
  const greeting = displayName ? `Hi ${displayName},` : "Hi there,";
  const acknowledgement = await dispatchVowEmail({
    event_key: `support-request-ack-${submission.id}`,
    department: "support",
    email_type: "transactional",
    template_key: "support-request-acknowledgement",
    to: user.email || email,
    subject: "We received your VOW Support request",
    text: `${greeting}\n\nThank you for contacting VOW Support. Your request has been received and saved. Our team will review it.\n\nReference: ${submission.id}\n\nVOW Support\nhttps://vowglobal.online`,
    html: `<div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:auto;color:#202020;line-height:1.6"><p>${greeting}</p><p>Thank you for contacting VOW Support. Your request has been received and saved. Our team will review it.</p><p style="font-size:12px;color:#666">Reference: ${submission.id}</p><p>VOW Support<br><a href="https://vowglobal.online">vowglobal.online</a></p></div>`,
    metadata: { support_submission_id: submission.id, user_id: user.id },
  });

  if (!notification.accepted) {
    console.error("[VOW Support] Shared email dispatch did not accept the support notification.");
    return json({ accepted: false, persisted: true, delivery_status: notification.status, delivery_configured: notification.status !== "not_configured", status_recorded: recorded });
  }
  if (!acknowledgement.accepted) {
    console.error("[VOW Support] Customer acknowledgement email was not accepted.");
  }
  return json({
    accepted: true,
    persisted: true,
    delivery_status: "accepted",
    status_recorded: recorded,
    acknowledgement_status: acknowledgement.status,
  });
});
