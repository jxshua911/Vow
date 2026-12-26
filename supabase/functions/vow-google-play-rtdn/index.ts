import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { importPKCS8, jwtVerify, createRemoteJWKSet, SignJWT } from "npm:jose@6.1.0";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-goog-authenticated-user-jwt, content-type",
  "Content-Type": "application/json",
};

const PACKAGE_NAME = Deno.env.get("GOOGLE_PLAY_PACKAGE_NAME") ?? "com.vow.app";
const SERVICE_ACCOUNT_JSON = Deno.env.get("GOOGLE_PLAY_SERVICE_ACCOUNT_JSON") ?? "";
const AUDIENCE = Deno.env.get("GOOGLE_PUBSUB_AUDIENCE") ?? "";
const MONTHLY_PRODUCT_ID = Deno.env.get("VOW_PREMIUM_MONTHLY_PRODUCT_ID") ?? "";
const YEARLY_PRODUCT_ID = Deno.env.get("VOW_PREMIUM_YEARLY_PRODUCT_ID") ?? "";
const GOOGLE_KEYS = createRemoteJWKSet(
  new URL("https://www.googleapis.com/oauth2/v3/certs"),
);

type ServiceAccount = { client_email: string; private_key: string; token_uri?: string };

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: cors });
}

async function googleAccessToken(account: ServiceAccount) {
  const now = Math.floor(Date.now() / 1000);
  const audience = account.token_uri ?? "https://oauth2.googleapis.com/token";
  const key = await importPKCS8(account.private_key, "RS256");
  const assertion = await new SignJWT({ scope: "https://www.googleapis.com/auth/androidpublisher" })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(account.client_email)
    .setSubject(account.client_email)
    .setAudience(audience)
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key);

  const response = await fetch(audience, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  if (!response.ok) throw new Error("GOOGLE_OAUTH_FAILED");
  const token = await response.json();
  if (!token.access_token) throw new Error("GOOGLE_ACCESS_TOKEN_MISSING");
  return token.access_token as string;
}

async function verifyPubSub(req: Request) {
  if (!AUDIENCE) throw new Error("GOOGLE_PUBSUB_AUDIENCE_NOT_CONFIGURED");
  const auth = req.headers.get("Authorization");
  if (!auth?.startsWith("Bearer ")) throw new Error("PUBSUB_AUTH_MISSING");

  await jwtVerify(auth.slice(7), GOOGLE_KEYS, {
    issuer: ["https://accounts.google.com", "accounts.google.com"],
    audience: AUDIENCE,
  });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "METHOD_NOT_ALLOWED" });
  try {
    await verifyPubSub(req);
  } catch {
    return json(401, { error: "PUBSUB_AUTH_INVALID" });
  }

  if (!SERVICE_ACCOUNT_JSON || !MONTHLY_PRODUCT_ID) {
    return json(503, { error: "GOOGLE_PLAY_NOT_CONFIGURED" });
  }

  let envelope: {
    message?: { messageId?: string; data?: string };
  };
  try { envelope = await req.json(); } catch { return json(400, { error: "INVALID_JSON" }); }

  const message = envelope.message;
  const messageId = message?.messageId;
  if (!messageId || !message?.data) return json(400, { error: "INVALID_PUBSUB_MESSAGE" });

  const serviceClient = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const { data: inserted, error: insertError } = await serviceClient
    .from("vow_google_play_notifications")
    .insert({
      message_id: messageId,
      package_name: PACKAGE_NAME,
    })
    .select("message_id")
    .maybeSingle();

  if (insertError?.code === "23505") {
    const { data: existing, error: existingError } = await serviceClient
      .from("vow_google_play_notifications")
      .select("message_id, processed_at")
      .eq("message_id", messageId)
      .maybeSingle();

    if (existingError) return json(500, { error: "NOTIFICATION_LEDGER_CHECK_FAILED" });
    if (existing?.processed_at) return json(204, {});
    return json(500, { error: "NOTIFICATION_PROCESSING_IN_PROGRESS" });
  }

  if (insertError || !inserted) return json(500, { error: "NOTIFICATION_LEDGER_FAILED" });

  try {
    const decoded = JSON.parse(atob(message.data));
    if (decoded.packageName !== PACKAGE_NAME) throw new Error("PACKAGE_MISMATCH");

    const notification = decoded.subscriptionNotification;
    if (!notification?.purchaseToken) {
      await serviceClient.from("vow_google_play_notifications")
        .update({ processed_at: new Date().toISOString() })
        .eq("message_id", messageId);
      return json(204, {});
    }

    const purchaseToken = notification.purchaseToken as string;
    const accessToken = await googleAccessToken(JSON.parse(SERVICE_ACCOUNT_JSON) as ServiceAccount);
    const endpoint = "https://androidpublisher.googleapis.com/androidpublisher/v3/applications/"
      + encodeURIComponent(PACKAGE_NAME) + "/purchases/subscriptionsv2/tokens/"
      + encodeURIComponent(purchaseToken);
    const googleResponse = await fetch(endpoint, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!googleResponse.ok) throw new Error("GOOGLE_PURCHASE_LOOKUP_FAILED");

    const purchase = await googleResponse.json();
    if ((purchase.packageName ?? PACKAGE_NAME) !== PACKAGE_NAME) throw new Error("PACKAGE_MISMATCH");
    const lineItem = Array.isArray(purchase.lineItems)
      ? purchase.lineItems.find((item: { productId?: string }) =>
          item.productId === MONTHLY_PRODUCT_ID || (Boolean(YEARLY_PRODUCT_ID) && item.productId === YEARLY_PRODUCT_ID))
      : null;
    if (!lineItem) throw new Error("PRODUCT_NOT_ALLOWED");

    const productId = lineItem.productId as string;
    const billingPeriod = YEARLY_PRODUCT_ID && productId === YEARLY_PRODUCT_ID ? "yearly" : "monthly";
    const state = purchase.subscriptionState;
    const expiry = lineItem.expiryTime ? new Date(lineItem.expiryTime) : null;
    const activeStates = new Set(["SUBSCRIPTION_STATE_ACTIVE", "SUBSCRIPTION_STATE_IN_GRACE_PERIOD"]);
    const pendingStates = new Set(["SUBSCRIPTION_STATE_PENDING", "SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED"]);
    const active = activeStates.has(state) && (!expiry || expiry.getTime() > Date.now());
    const status = active
      ? (state === "SUBSCRIPTION_STATE_IN_GRACE_PERIOD" ? "grace" : "active")
      : pendingStates.has(state) ? "pending" : "expired";

    const { data: record } = await serviceClient
      .from("vow_subscription_records")
      .select("user_id")
      .eq("provider", "google_play")
      .eq("provider_purchase_id", purchaseToken)
      .maybeSingle();

    if (!record?.user_id) throw new Error("PURCHASE_NOT_LINKED");

    const { error: writeError } = await serviceClient.rpc("vow_set_subscription_record", {
      p_user_id: record.user_id,
      p_provider: "google_play",
      p_product_id: productId,
      p_billing_period: billingPeriod,
      p_provider_purchase_id: purchaseToken,
      p_provider_event_id: messageId,
      p_status: status,
      p_purchased_at: purchase.startTime ?? null,
      p_current_period_end: lineItem.expiryTime ?? null,
      p_auto_renewing: lineItem.autoRenewingPlan?.autoRenewEnabled ?? null,
    });
    if (writeError) throw new Error("SUBSCRIPTION_STATE_WRITE_FAILED");

    const notificationType = Number(notification.notificationType);
    const lifecycleMessages: Record<number, { template: string; subject: string; paragraphs: string[] }> = {
      4: { template: "premium-activation", subject: "Your VOW Premium access is active", paragraphs: ["Your VOW Premium subscription is now active.", "Open VOW and visit your dashboard to start planning with your Premium benefits."] },
      2: { template: "premium-renewal-confirmation", subject: "Your VOW Premium subscription has renewed", paragraphs: ["Your VOW Premium subscription has renewed successfully.", "Thank you for continuing with VOW."] },
      1: { template: "premium-payment-recovered", subject: "Your VOW Premium subscription is back on track", paragraphs: ["Your subscription payment issue has been resolved and your VOW Premium access is active again.", "You can continue planning in VOW."] },
      3: { template: "premium-cancellation-scheduled", subject: "Your VOW Premium cancellation is scheduled", paragraphs: ["Your subscription is set not to renew.", "Your Premium access remains available until the end of the current billing period. You can check the date in VOW under My Account."] },
      5: { template: "premium-payment-on-hold", subject: "Action needed: your VOW Premium payment is on hold", paragraphs: ["Google Play reports that your VOW Premium subscription is on hold.", "Please review your payment method and billing details in Google Play to restore your subscription."] },
      6: { template: "premium-payment-grace-period", subject: "Please check your VOW Premium payment", paragraphs: ["Google Play reports a payment issue with your VOW Premium subscription.", "Your subscription may currently be in its grace period. Please update your payment method in Google Play to avoid losing Premium access."] },
      7: { template: "premium-subscription-restarted", subject: "Your VOW Premium subscription has restarted", paragraphs: ["Your VOW Premium subscription has restarted successfully.", "Your Premium benefits are available again in VOW."] },
      12: { template: "premium-subscription-revoked", subject: "Your VOW Premium subscription has ended", paragraphs: ["Your VOW Premium subscription has been revoked and is no longer active.", "Your account can continue using VOW on the available Free plan."] },
      13: { template: "premium-subscription-expired", subject: "Your VOW Premium subscription has expired", paragraphs: ["Your VOW Premium subscription has expired.", "Your account can continue using VOW on the available Free plan. You can review your plan in My Account."] },
    };

    // The Play Developer API response above is the source of truth for the
    // current subscription state. Email delivery is queued separately and
    // cannot block acknowledgement of a successfully processed RTDN event.
    const emailTemplate = lifecycleMessages[notificationType];
    if (emailTemplate && record.user_id) {
      const { data: userResult, error: userError } = await serviceClient.auth.admin.getUserById(record.user_id);
      const recipient = userResult?.user?.email;
      if (!userError && recipient) {
        const rawName = userResult.user.user_metadata?.full_name || userResult.user.user_metadata?.name || "";
        const displayName = String(rawName).trim().slice(0, 80);
        const greeting = displayName ? "Hi " + displayName + "," : "Hi there,";
        const textBody = [greeting, "", ...emailTemplate.paragraphs, "", "VOW Premium", "https://vowglobal.online"].join("\\n");
        const safe = (value: string) => value.replace(/[&<>"']/g, (character) => ({
          "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
        }[character] || character));
        const htmlBody = '<div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:auto;color:#202020;line-height:1.6"><p>' + safe(greeting) + "</p>" + emailTemplate.paragraphs.map((p) => "<p>" + safe(p) + "</p>").join("") + '<p>VOW Premium<br><a href="https://vowglobal.online">vowglobal.online</a></p></div>';
        const internalSecret = Deno.env.get("VOW_PUSH_INTERNAL_SECRET")?.trim() || "";
        const supabaseUrl = Deno.env.get("SUPABASE_URL")?.trim() || "";
        if (internalSecret && supabaseUrl) {
          try {
            const emailResponse = await fetch(supabaseUrl + "/functions/v1/vow-email-dispatch", {
              method: "POST",
              headers: { "Content-Type": "application/json", "x-vow-internal-secret": internalSecret },
              body: JSON.stringify({
                action: "send",
                event_key: "premium-google-play-" + messageId,
                department: "premium",
                email_type: "transactional",
                template_key: emailTemplate.template,
                to: recipient,
                reply_to: "premium@vowglobal.online",
                subject: emailTemplate.subject,
                text: textBody,
                html: htmlBody,
                metadata: { user_id: record.user_id, google_play_message_id: messageId, notification_type: notificationType, product_id: productId, subscription_status: status, current_period_end: lineItem.expiryTime ?? null },
              }),
            });
            const emailResult = await emailResponse.json().catch(() => ({}));
            if (!emailResponse.ok || emailResult?.status !== "accepted") {
              console.warn("[VOW Google Play] Premium email is queued or failed; subscription state has still been processed.");
            }
          } catch {
            console.warn("[VOW Google Play] Premium email dispatch was unavailable; subscription state has still been processed.");
          }
        } else {
          console.warn("[VOW Google Play] Email dispatch is not configured.");
        }
      }
    }

    await serviceClient.from("vow_google_play_notifications")
      .update({
        purchase_token: purchaseToken,
        notification_type: notificationType,
        event_time: decoded.eventTimeMillis
          ? new Date(Number(decoded.eventTimeMillis)).toISOString()
          : null,
        processed_at: new Date().toISOString(),
      })
      .eq("message_id", messageId);

    return json(204, {});
  } catch (error) {
    await serviceClient.from("vow_google_play_notifications")
      .delete()
      .eq("message_id", messageId);
    return json(500, {
      error: error instanceof Error ? error.message : "RTDN_PROCESSING_FAILED",
    });
  }
});