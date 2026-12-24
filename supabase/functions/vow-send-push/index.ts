import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { parsePushRequest } from "./pushPayload.ts";

// Internal FCM validation requests are non-delivering and must never prune tokens.

const MAX_REQUEST_BYTES = 16 * 1024;
const MAX_REGISTERED_DEVICES = 100;

function constantTimeEquals(left: string, right: string): boolean {
  const a = new TextEncoder().encode(left);
  const b = new TextEncoder().encode(right);
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let index = 0; index < a.length; index += 1) mismatch |= a[index] ^ b[index];
  return mismatch === 0;
}

function base64Url(input: Uint8Array | string): string {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function pemToDer(pem: string): ArrayBuffer {
  const base64 = pem.replace(/-----BEGIN PRIVATE KEY-----/g, "").replace(/-----END PRIVATE KEY-----/g, "").replace(/\s+/g, "");
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

async function createGoogleAccessToken(serviceAccount: { client_email: string; private_key: string }): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64Url(JSON.stringify({
    iss: serviceAccount.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  }));
  const unsigned = header + "." + claim;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToDer(serviceAccount.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  const assertion = unsigned + "." + base64Url(new Uint8Array(signature));
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  if (!response.ok) throw new Error("Google OAuth token exchange failed");
  const result = await response.json();
  if (typeof result.access_token !== "string" || !result.access_token) {
    throw new Error("Google OAuth token was not returned");
  }
  return result.access_token;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });

  const expectedSecret = Deno.env.get("VOW_PUSH_INTERNAL_SECRET");
  if (!expectedSecret) return Response.json({ error: "Push service is not configured" }, { status: 503 });
  const suppliedSecret = req.headers.get("x-vow-push-secret") ?? "";
  if (!constantTimeEquals(suppliedSecret, expectedSecret)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const contentLength = Number(req.headers.get("content-length") || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BYTES) {
    return Response.json({ error: "Request body too large" }, { status: 413 });
  }

  let rawBody: string;
  try {
    rawBody = await req.text();
  } catch {
    return Response.json({ error: "Could not read request body" }, { status: 400 });
  }
  if (new TextEncoder().encode(rawBody).byteLength > MAX_REQUEST_BYTES) {
    return Response.json({ error: "Request body too large" }, { status: 413 });
  }

  let decoded: unknown;
  try {
    decoded = JSON.parse(rawBody);
  } catch {
    return Response.json({ error: "Invalid request" }, { status: 400 });
  }
  const payload = parsePushRequest(decoded);
  if (!payload) return Response.json({ error: "Invalid notification payload" }, { status: 400 });

  const serviceAccountRaw = Deno.env.get("FIREBASE_SERVICE_ACCOUNT_JSON");
  if (!serviceAccountRaw) return Response.json({ error: "Push service is not configured" }, { status: 503 });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return Response.json({ error: "Push service is not configured" }, { status: 503 });
  }

  try {
    const serviceAccount = JSON.parse(serviceAccountRaw) as {
      project_id: string;
      client_email: string;
      private_key: string;
    };
    if (
      typeof serviceAccount.project_id !== "string" ||
      !/^[a-z0-9-]{4,80}$/.test(serviceAccount.project_id) ||
      typeof serviceAccount.client_email !== "string" ||
      !serviceAccount.client_email.endsWith(".gserviceaccount.com") ||
      typeof serviceAccount.private_key !== "string" ||
      !serviceAccount.private_key.startsWith("-----BEGIN PRIVATE KEY-----")
    ) {
      return Response.json({ error: "Push service credentials are invalid" }, { status: 503 });
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: devices, error: devicesError } = await supabaseAdmin
      .from("vow_push_devices")
      .select("id, token, channel_id")
      .eq("user_id", payload.user_id)
      .limit(MAX_REGISTERED_DEVICES);
    if (devicesError) throw new Error("Unable to load push devices");

    if (!devices?.length) {
      return Response.json({ sent: 0, validated: 0, failed: 0, removed: 0, no_devices: true });
    }

    const accessToken = await createGoogleAccessToken(serviceAccount);
    const results = await Promise.all(devices.map(async (device) => {
      const response = await fetch(
        "https://fcm.googleapis.com/v1/projects/" + serviceAccount.project_id + "/messages:send",
        {
          method: "POST",
          headers: {
            authorization: "Bearer " + accessToken,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            ...(payload.validate_only ? { validate_only: true } : {}),
            message: {
              token: device.token,
              notification: { title: payload.title, body: payload.body },
              data: payload.data ?? {},
              android: {
                priority: "HIGH",
                notification: {
                  channel_id: device.channel_id || "vow-reminders-sound-vibrate-v1",
                  icon: "ic_vow_monochrome",
                },
              },
            },
          }),
        },
      );
      if (response.ok) return { id: device.id, ok: true, remove: false };

      const failure = await response.json().catch(() => null);
      const details = Array.isArray(failure?.error?.details) ? failure.error.details : [];
      const permanentTokenFailure = details.some((item: { errorCode?: string }) => item?.errorCode === "UNREGISTERED");
      console.warn("[VOW] FCM delivery failed for a registered device:", response.status, failure?.error?.status || "UNKNOWN");
      return { id: device.id, ok: false, remove: permanentTokenFailure };
    }));

    const invalidIds = payload.validate_only ? [] : results.filter((result) => result.remove).map((result) => result.id);
    if (invalidIds.length) {
      const { error: removeError } = await supabaseAdmin.from("vow_push_devices").delete().in("id", invalidIds);
      if (removeError) console.warn("[VOW] Could not remove permanently invalid FCM tokens.");
    }

    return Response.json({
      sent: payload.validate_only ? 0 : results.filter((result) => result.ok).length,
      validated: payload.validate_only ? results.filter((result) => result.ok).length : 0,
      failed: results.filter((result) => !result.ok).length,
      removed: invalidIds.length,
      no_devices: false,
    });
  } catch (error) {
    console.error("[VOW] Push send failed:", error instanceof Error ? error.message : "Unknown error");
    return Response.json({ error: "Push delivery failed" }, { status: 502 });
  }
});
