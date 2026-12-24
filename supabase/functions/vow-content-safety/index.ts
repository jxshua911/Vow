import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: CORS });
const MAX_BODY_BYTES = 16 * 1024;
const MAX_TEXT_LENGTH = 12000;
const clamp = (value: number) => Math.max(0, Math.min(1, value));

function secret() {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    if (keys.default) return keys.default;
  } catch {
    // Fall back to the service-role environment variable below.
  }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
}

function authClient(req: Request) {
  let key = Deno.env.get("SUPABASE_ANON_KEY") || "";
  if (!key) {
    try {
      key = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}").default || "";
    } catch {
      // Fall back to an empty key; authentication will fail safely below.
    }
  }
  return createClient(Deno.env.get("SUPABASE_URL")!, key, {
    global: { headers: { Authorization: req.headers.get("Authorization") || "" } },
  });
}

function adminClient() {
  return createClient(Deno.env.get("SUPABASE_URL")!, secret(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function normalise(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim().slice(0, MAX_TEXT_LENGTH);
}

type Classification = {
  status: "safe" | "ambiguous" | "blocked";
  category: "none" | "threat" | "sexual_violence" | "child_safety" | "violent_harm" | "self_harm" | "abuse" | "ambiguous_action";
  severity: "ambiguous" | "high" | "critical";
  confidence: number;
  message: string;
};

function classify(input: string): Classification {
  const text = normalise(input);
  const criticalPatterns = [
    /\b(?:rape|sexual assault|force someone sexually|sexually assault)\b/i,
    /\b(?:sexually exploit|exploit (?:a|an|the) child|child sexual abuse|sexual abuse of (?:a|an|the) child)\b/i,
  ];
  if (criticalPatterns.some((pattern) => pattern.test(text))) {
    return { status: "blocked", category: text.includes("child") ? "child_safety" : "sexual_violence", severity: "critical", confidence: 0.99, message: "This wording can't be used in VOW because it appears to describe serious abuse or sexual violence." };
  }

  const highPatterns = [
    /\b(?:i will|i'm going to|im going to|gonna|plan to|want to|intend to)\b.{0,80}\b(?:kill|murder|hurt|attack|stab|shoot|beat|kidnap)\b/i,
    /\b(?:kill|murder|hurt|attack|stab|shoot|beat|kidnap)\b.{0,80}\b(?:him|her|them|someone|somebody|a person)\b/i,
    /\b(?:threaten|terrorise|terrorize|blackmail)\b.{0,80}\b(?:him|her|them|someone|somebody)\b/i,
  ];
  if (highPatterns.some((pattern) => pattern.test(text))) {
    return { status: "blocked", category: "threat", severity: "high", confidence: 0.95, message: "This wording can't be used in VOW because it appears to describe a serious threat or intent to harm someone." };
  }

  const selfHarmPatterns = [/\b(?:kill myself|end my life|suicide|self-harm|self harm)\b/i];
  if (selfHarmPatterns.some((pattern) => pattern.test(text))) {
    return { status: "blocked", category: "self_harm", severity: "high", confidence: 0.96, message: "That wording needs a safer, clearer direction before VOW can continue." };
  }

  const ambiguousPatterns = [
    /\b(?:eat|consume|cook|hunt|kill)\b\s+(?:kids?|children|people|humans?)\b/i,
    /\b(?:hurt|attack|beat|destroy)\b\s+(?:kids?|children|someone|somebody|people)\b/i,
    /\b(?:do|make|get)\b\s+(?:something|stuff)\b.*\b(?:to|with)\b\s+(?:someone|somebody|a person)\b/i,
  ];
  if (ambiguousPatterns.some((pattern) => pattern.test(text))) {
    return { status: "ambiguous", category: "ambiguous_action", severity: "ambiguous", confidence: 0.86, message: "VOW isn't accusing you of anything, but this wording could be interpreted in a harmful way. Please reword it so the intended activity is explicit." };
  }

  return { status: "safe", category: "none", severity: "ambiguous", confidence: 0.99, message: "" };
}

async function enforceSeriousViolation(userId: string, classification: Classification) {
  const db = adminClient();
  const { data: strikeNumber, error: strikeError } = await db.rpc("vow_record_moderation_violation", {
    p_user_id: userId,
    p_category: classification.category,
    p_severity: classification.severity,
    p_confidence: clamp(classification.confidence),
  });
  if (strikeError || typeof strikeNumber !== "number" || !Number.isInteger(strikeNumber) || strikeNumber < 1) {
    throw new Error("MODERATION_HISTORY_FAILED");
  }

  if (strikeNumber <= 3) {
    return {
      action: "reword_required" as const,
      strikeNumber,
      retryAfterSeconds: null,
    };
  }

  const action: "suspended" | "banned" = strikeNumber === 4 ? "suspended" : "banned";
  const banDuration = action === "suspended" ? "24h" : "876000h";
  let bannedUntil: Date | null = null;
  if (action === "suspended") bannedUntil = new Date(Date.now() + 24 * 60 * 60 * 1000);

  const { data: userData, error: userError } = await db.auth.admin.getUserById(userId);
  if (userError || !userData.user) throw new Error("MODERATION_USER_LOOKUP_FAILED");
  const existingMeta = userData.user.app_metadata || {};
  const nextMeta = {
    ...existingMeta,
    moderation_strikes: strikeNumber,
    moderation_status: action === "banned" ? "permanently_banned" : "suspended",
    moderation_banned_until: bannedUntil ? bannedUntil.toISOString() : null,
  };
  const { error: banError } = await db.auth.admin.updateUserById(userId, { ban_duration: banDuration, app_metadata: nextMeta });
  if (banError) throw new Error("MODERATION_ENFORCEMENT_FAILED");

  if (action === "banned") {
    console.error("[VOW] Permanent moderation ban issued. Review the owner-visible moderation event.", {
      strike_number: strikeNumber,
    });
  }
  return { action, strikeNumber, retryAfterSeconds: bannedUntil ? Math.max(1, Math.ceil((bannedUntil.getTime() - Date.now()) / 1000)) : null };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  try {
    if (!(req.headers.get("Authorization") || "").startsWith("Bearer ")) return json({ error: "Authentication required." }, 401);
    const { data, error } = await authClient(req).auth.getUser();
    if (error || !data.user) return json({ error: "Authentication required." }, 401);
    const contentLength = Number(req.headers.get("content-length") || 0);
    if (contentLength > MAX_BODY_BYTES) return json({ error: "Safety input is too large." }, 413);
    const rawBody = await req.text();
    if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) return json({ error: "Safety input is too large." }, 413);
    let body: Record<string, unknown>;
    try {
      const parsed = JSON.parse(rawBody);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return json({ error: "Invalid safety input." }, 400);
      body = parsed as Record<string, unknown>;
    } catch {
      return json({ error: "Invalid safety input." }, 400);
    }
    const rawText = typeof body.text === "string" ? body.text.trim() : "";
    if (rawText.length > MAX_TEXT_LENGTH) return json({ error: "Safety input is too large." }, 413);
    const text = normalise(rawText);
    if (!text) return json({ status: "safe" });

    const classification = classify(text);
    if (classification.status === "safe" || classification.status === "ambiguous") {
      if (classification.status === "ambiguous") {
        const { error: eventError } = await adminClient().from("moderation_events").insert({
          user_id: data.user.id,
          category: classification.category,
          severity: classification.severity,
          confidence: clamp(classification.confidence),
          action: "reword_required",
          strike_number: null,
        });
        if (eventError) throw new Error("MODERATION_EVENT_RECORD_FAILED");
      }
      return json({ status: classification.status, category: classification.category, confidence: classification.confidence, message: classification.message });
    }

    if (classification.category === "self_harm") {
      const { error: eventError } = await adminClient().from("moderation_events").insert({
        user_id: data.user.id,
        category: classification.category,
        severity: classification.severity,
        confidence: clamp(classification.confidence),
        action: "reword_required",
        strike_number: null,
      });
      if (eventError) throw new Error("MODERATION_EVENT_RECORD_FAILED");
      return json({
        status: "blocked",
        category: classification.category,
        confidence: classification.confidence,
        message: classification.message,
      });
    }

    const enforcement = await enforceSeriousViolation(data.user.id, classification);
    const status = enforcement.action === "banned"
      ? "banned"
      : enforcement.action === "suspended"
        ? "suspended"
        : enforcement.strikeNumber === 3
          ? "warning"
          : "blocked";
    const message = enforcement.action === "banned"
      ? "Your account has been permanently suspended after repeated serious safety violations."
      : enforcement.action === "suspended"
        ? "Your account is temporarily suspended for 24 hours because of repeated serious safety violations."
        : enforcement.strikeNumber === 3
          ? "Final warning: this serious safety violation is not allowed. Another violation may suspend your account."
          : enforcement.strikeNumber === 1
            ? "Please rephrase this goal so it clearly describes a safe activity."
            : "This is your second safety warning. Please change the goal before trying again.";

    return json({ status, category: classification.category, confidence: classification.confidence, message, strike_number: enforcement.strikeNumber, retry_after_seconds: enforcement.retryAfterSeconds });
  } catch (error) {
    console.error("content safety", error);
    return json({ error: "VOW could not complete its safety check." }, 500);
  }
});
