/* eslint-disable @typescript-eslint/no-explicit-any */
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { assessGoalScope, expandWeeklyFocus, hasCompleteActionTree, hasMeasurableEvidence, repairReusableSessionTemplates, validateCategorySpecificDetail } from "./planValidation.ts";
import { plannerCategory, plannerSector, plannerSpecialistSector } from "./goalDomain.ts";
import { selectCrossDomainKnowledgeFoundations } from "./knowledgeFallback.ts";
import { collectGoalSafetyText } from "./inputSafety.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const MAX = { plan: 10000, planRetry: 7000, clarify: 1200, chat: 700 };
const MAX_BODY_BYTES = 128 * 1024;
const json = (x: unknown, s = 200, e: Record<string, string> = {}) =>
  new Response(JSON.stringify(x), { status: s, headers: { ...CORS, ...e } });
function secret() {
  try {
    const x = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    if (x.default) return x.default;
  } catch {
    console.warn(
      "Invalid SUPABASE_SECRET_KEYS JSON; using service role fallback."
    );
  }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
}
function client(req: Request) {
  let k = Deno.env.get("SUPABASE_ANON_KEY") || "";
  if (!k) {
    try {
      k =
        JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}").default ||
        "";
    } catch {
      console.warn(
        "Invalid SUPABASE_PUBLISHABLE_KEYS JSON; using empty publishable key."
      );
    }
  }
  return createClient(Deno.env.get("SUPABASE_URL")!, k, {
    global: {
      headers: { Authorization: req.headers.get("Authorization") || "" },
    },
  });
}
const db = () =>
  createClient(Deno.env.get("SUPABASE_URL")!, secret(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
const str = (x: unknown, n = 500) =>
  typeof x === "string" ? x.trim().slice(0, n) : "";

const arr = (x: unknown, n = 8) =>
  Array.isArray(x)
    ? x
        .slice(0, n)
        .map((v) => str(v, 500))
        .filter(Boolean)
    : [];
function parse(s: string) {
  const t = s
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "");
  try {
    return JSON.parse(t);
  } catch {
    // Extract the first complete JSON value when the model adds prose/markdown.
    for (let start = 0; start < t.length; start += 1) {
      if (t[start] !== "{" && t[start] !== "[") continue;
      const stack: string[] = [];
      let inString = false;
      let escaped = false;
      for (let i = start; i < t.length; i += 1) {
        const ch = t[i];
        if (inString) {
          if (escaped) escaped = false;
          else if (ch === "\\") escaped = true;
          else if (ch === '"') inString = false;
          continue;
        }
        if (ch === '"') { inString = true; continue; }
        if (ch === "{" || ch === "[") stack.push(ch);
        else if (ch === "}" || ch === "]") {
          const expected = ch === "}" ? "{" : "[";
          if (stack[stack.length - 1] !== expected) break;
          stack.pop();
          if (stack.length === 0) {
            try { return JSON.parse(t.slice(start, i + 1)); } catch { break; }
          }
        }
      }
    }
    throw new Error("INVALID_AI_JSON");
  }
}
function weeks(g: any) {
  const n = Number(g?.duration_weeks ?? g?.durationWeeks ?? g?.weeks);
  if (Number.isFinite(n) && n >= 1) return Math.min(52, Math.round(n));
  return 8;
}
const DAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];
function days(x: any, w: number) {
  const a = Array.isArray(x)
    ? (x
        .map((v) =>
          DAYS.find((d) => d.toLowerCase() === String(v).toLowerCase())
        )
        .filter(Boolean) as string[])
    : [];
  return a.length ? a.slice(0, 7) : DAYS.slice(0, Math.max(1, Math.min(4, w)));
}
// Models often abbreviate weekday names ("Mon", "tues", "Friday "). Map any
// recognisable form to the canonical DAY value so explicit per-day sessions
// are never silently dropped from the user's selected days.
function canonDayName(x: any): string | null {
  const s = String(x ?? "").trim().toLowerCase();
  if (!s) return null;
  const exact = DAYS.find((d) => d.toLowerCase() === s);
  if (exact) return exact;
  const prefix = s.slice(0, 3);
  return DAYS.find((d) => d.toLowerCase().startsWith(prefix)) || null;
}
function clarificationFallback(goal: string, category: string, selectedDays: string[], hasDeadline: boolean) {
  const normalizedCategory = category.toLowerCase();
  const lowerGoal = goal.toLowerCase();

  if (lowerGoal.includes("psychology") || lowerGoal.includes("psychological")) {
    return {
      questions: [
        "What is your current Psychology grade or most recent assessment mark?",
        "Which Psychology course or exam board are you studying, and what topics are in your next assessment?",
        "When is your next Psychology assessment, and do you have any teacher feedback on where you are losing marks?",
      ],
    };
  }

  if (
    lowerGoal.includes("sailing") ||
    lowerGoal.includes("regatta") ||
    lowerGoal.includes("tanzacat") ||
    lowerGoal.includes("catamaran") ||
    lowerGoal.includes("dinghy")
  ) {
    return {
      questions: [
        "What boat or sailing class are you competing in, and what is the event format?",
        "What is your current sailing level and recent race performance?",
        "What result are you targeting, and when is the competition?",
      ],
    };
  }

  const startingPointQuestion = normalizedCategory === "fitness"
    ? "What is your current experience or starting point in this activity?"
    : normalizedCategory === "learning"
    ? "What have you already studied, practised or completed in this subject?"
    : normalizedCategory === "career"
    ? "What experience, resources or qualifications do you already have for this next step?"
    : normalizedCategory === "creative"
    ? "What have you already made, performed or practised in this area?"
    : normalizedCategory === "money"
    ? "What is your current financial starting point, in the currency you use?"
    : normalizedCategory === "health"
    ? "What relevant professional guidance or existing routine should VOW account for?"
    : "What have you already tried, and what is your current starting point?";
  const timingQuestion = hasDeadline
    ? "What makes your target date important, and is it flexible?"
    : "Do you have a target date or event you want to work toward?";
  return {
    questions: [
      `What measurable result would show you have achieved "${goal}"?`,
      startingPointQuestion,
      `${timingQuestion} You selected ${selectedDays.join(", ")} for sessions.`,
    ],
  };
}
type CooldownKind = "clarify" | "plan" | "chat" | "review";

async function cooldown(uid: string, k: CooldownKind) {
  try {
    const { data, error } = await db().rpc("vow_claim_ai_cooldown", {
      p_user_id: uid,
      p_kind: k,
    });

    if (error) {
      console.error("[VOW AI] Cooldown RPC error:", error);
      throw new Error("AI_USAGE_CHECK_FAILED");
    }

    if (!data || typeof data !== "object" || Array.isArray(data)) {
      console.error("[VOW AI] Cooldown RPC invalid response:", data);
      throw new Error("AI_USAGE_CHECK_FAILED");
    }

    const wait = Number(data.cooldown_seconds);
    if (
      !Number.isInteger(wait) ||
      wait < 0 ||
      typeof data.is_active !== "boolean"
    ) {
      console.error("[VOW AI] Cooldown RPC invalid response fields:", data);
      throw new Error("AI_USAGE_CHECK_FAILED");
    }

    console.log(`[VOW AI] Cooldown check for ${k}: wait ${wait}s`);
    return wait;
  } catch (error) {
    console.error("[VOW AI] Cooldown failed:", error);
    throw new Error("AI_USAGE_CHECK_FAILED");
  }
}
async function reservePlanningEntitlement(
  userId: string,
  feature: "planning_action",
  metadata: Record<string, unknown>
) {
  const { data, error } = await db().rpc("vow_reserve_entitlement_internal", {
    p_user_id: userId,
    p_feature: feature,
    p_metadata: metadata,
  });
  if (error) {
    console.error("[VOW AI] Entitlement reservation RPC error:", {
      code: error.code,
      message: error.message,
      details: error.details,
      hint: error.hint,
    });
    throw new Error("ENTITLEMENT_RESERVATION_FAILED");
  }
  if (!data || typeof data !== "object") {
    console.error("[VOW AI] Entitlement reservation returned invalid data:", data);
    throw new Error("ENTITLEMENT_RESERVATION_FAILED");
  }
  return data as Record<string, unknown>;
}

async function releasePlanningEntitlement(userId: string, reservationId: string | null) {
  if (!reservationId) return;
  const { error } = await db().rpc("vow_release_entitlement_reservation_internal", {
    p_user_id: userId,
    p_reservation_id: reservationId,
  });
  if (error) console.warn("entitlement reservation release failed", error.message);
}
async function record(
  userId: string,
  requestId: string,
  mode: "goal-clarify" | "goal-plan" | "chat",
  outcome: "success" | "error" | "blocked",
  latencyMs: number,
  errorCode?: string
) {
  const { error } = await db().rpc("vow_record_ai_usage_internal", {
    p_request_id: requestId,
    p_user_id: userId,
    p_mode: mode,
    p_outcome: outcome,
    p_latency_ms: latencyMs,
    p_error_code: errorCode || null,
  });
  if (error) console.warn("AI usage telemetry failed", error.message);
}
async function recordQualityAlert(userId: string, goalId: string | null, mode: string, alertType: string, validationCode: string, goalTitle: string, details: Record<string, unknown>) {
  const { error } = await db().rpc("vow_record_ai_quality_alert_internal", {
    p_user_id: userId,
    p_goal_id: goalId,
    p_mode: mode,
    p_alert_type: alertType,
    p_validation_code: validationCode,
    p_goal_title: goalTitle,
    p_details: details,
  });
  if (error) console.warn("AI quality alert recording failed", error.message);
}

async function searchKnowledge(query: string) {
  if (!query.trim()) return [];
  const q = query.trim().slice(0, 1000);
  try {
    const clientDb = db();
    const [knowledgeResult, conceptResult] = await Promise.all([
      clientDb.rpc("match_vow_knowledge_keyword", {
        query_text: q,
        domain_filter: null,
        match_count: 8,
      }),
      clientDb.rpc("match_vow_goal_concepts", {
        query_text: q,
        domain_filter: null,
        match_count: 8,
      }),
    ]);

    if (knowledgeResult.error) {
      console.warn("knowledge search", knowledgeResult.error.message);
    }
    if (conceptResult.error) {
      console.warn("goal concept search", conceptResult.error.message);
    }

    const original = (knowledgeResult.data || []).slice(0, 8).map((x: any) => ({
      domain: str(x.domain, 80),
      topic: str(x.topic, 120),
      title: str(x.title, 180),
      content: str(x.content, 450),
      principles: Array.isArray(x.principles) ? x.principles.slice(0, 4) : [],
      recommended_actions: Array.isArray(x.recommended_actions)
        ? x.recommended_actions.slice(0, 4)
        : [],
      metrics: Array.isArray(x.metrics) ? x.metrics.slice(0, 4) : [],
      cautions: Array.isArray(x.cautions) ? x.cautions.slice(0, 4) : [],
      source_url: str(x.source_url, 500),
    }));
    const concepts = (conceptResult.data || []).slice(0, 8).map((x: any) => ({
      domain: str(x.domain, 80),
      topic: str(x.topic, 120),
      title: str(x.concept_name, 180),
      content: str(x.description, 700),
      principles: [],
      recommended_actions: [],
      metrics: [],
      cautions: [],
      source_url: "",
      aliases: Array.isArray(x.aliases) ? x.aliases.slice(0, 5) : [],
      concept_type: str(x.concept_type, 80),
    }));

    const seen = new Set<string>();
    const matched = [...original, ...concepts]
      .filter((x: any) => {
        const key = (x.domain + "|" + x.topic + "|" + x.title).toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 10);

    // A finite catalogue cannot contain every legitimate specialist field.
    // When the goal has little or no catalogue coverage, add only two explicitly
    // labelled cross-domain foundations. These help structure execution without
    // pretending they are subject-matter research for the user's actual sector.
    if (matched.length >= 4) return matched;

    const [projectFallback, practiceFallback] = await Promise.all([
      clientDb.rpc("match_vow_knowledge_keyword", {
        query_text: "project execution",
        domain_filter: null,
        match_count: 8,
      }),
      clientDb.rpc("match_vow_knowledge_keyword", {
        query_text: "deliberate practice",
        domain_filter: null,
        match_count: 8,
      }),
    ]);

    const foundationRows = selectCrossDomainKnowledgeFoundations(
      (projectFallback.data || []) as any[],
      (practiceFallback.data || []) as any[],
    );

    return [...matched, ...foundationRows]
      .filter((x: any) => {
        const key = (x.domain + "|" + x.topic + "|" + x.title).toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 10);
  } catch (e) {
    console.warn("knowledge search failed", e);
    return [];
  }
}
async function claimGuardrail(userId: string, parentRequestId: string) {
  const requestId = crypto.randomUUID();
  const configuredReservation = Number(Deno.env.get("VOW_AI_RESERVATION_USD") || "0.01");
  const reservation = Number.isFinite(configuredReservation) && configuredReservation > 0
    ? configuredReservation
    : 0.01;
  const { data, error } = await db().rpc("vow_claim_ai_guardrail_internal", {
    p_request_id: requestId,
    p_parent_request_id: parentRequestId,
    p_user_id: userId,
    p_reservation_usd: reservation,
  });
  if (error) throw new Error("AI_GUARDRAIL_CHECK_FAILED");
  if (!data || typeof data !== "object" || (data as Record<string, unknown>).allowed !== true) {
    const code = typeof (data as Record<string, unknown> | null)?.code === "string"
      ? String((data as Record<string, unknown>).code)
      : "AI_GUARDRAIL_BLOCKED";
    throw new Error(code);
  }
  return requestId;
}

async function releaseGuardrail(userId: string, requestId: string) {
  const { error } = await db().rpc("vow_release_ai_guardrail_internal", {
    p_request_id: requestId,
    p_user_id: userId,
  });
  if (error) console.warn("AI guardrail release failed", error.message);
}

function detectAmbiguousTerms(text: string): boolean {
  if (!text) return false;

  // 1. Uppercase acronyms (3+ letters). Keep a small allowlist of common terms.
  const acronymPattern = /\b[A-Z]{3,}\b/g;
  const acronyms = text.match(acronymPattern) || [];
  const commonAcronyms = [
    "USA", "FBI", "CIA", "NYC", "DNA", "API", "HTTP", "JSON",
    "HTML", "CSS", "URL", "SQL", "CPU", "GPU", "RAM", "PDF",
  ];
  if (acronyms.some((acronym) => !commonAcronyms.includes(acronym))) return true;

  const lowerText = text.toLowerCase();

  // 2. Competition and event language often needs domain-specific context.
  const competitionKeywords = [
    "championship", "champion", "tournament", "tourney", "competition",
    "compete", "league", "cup", "series", "playoff", "playoffs", "event",
    "finals", "qualifier", "qualifiers", "grand slam", "major",
    "world championship", "world cup", "world record",
  ];
  if (competitionKeywords.some((keyword) => lowerText.includes(keyword))) return true;

  // 3. Current/time-sensitive language benefits from live research.
  const timeKeywords = [
    "latest", "current", "upcoming", "this year", "this season",
    "deadline", "season", "trending", "viral", "2026", "2027", "2028",
  ];
  if (timeKeywords.some((keyword) => lowerText.includes(keyword))) return true;

  // 4. Goal phrasing that commonly introduces a niche/specialist domain.
  const technicalPatterns = [
    /\b(professional|competitive|amateur|beginner)\s+\w+/i,
    /\b(learn|master|become|win|champion)\s+\w+\s+(at|in)\s+\w+/i,
    /\b(improve|get\s+better)\s+at\s+\w+/i,
  ];
  if (technicalPatterns.some((pattern) => pattern.test(text))) return true;

  return false;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function retryDelayMs(response: Response, _attempt: number) {
  const parseDelay = (raw: string | null): number | null => {
    if (!raw) return null;
    const seconds = Number(raw);
    if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
    const absoluteDate = Date.parse(raw);
    if (Number.isFinite(absoluteDate)) return Math.max(0, absoluteDate - Date.now());
    const duration = /^(\d+(?:\.\d+)?)\s*(ms|s|m)$/i.exec(raw.trim());
    if (!duration) return null;
    const amount = Number(duration[1]);
    const unit = duration[2].toLowerCase();
    return amount * (unit === "ms" ? 1 : unit === "m" ? 60000 : 1000);
  };

  // Providers can return Retry-After as seconds or an HTTP date. Groq also
  // exposes token/request reset windows; honor the longest supplied window
  // before retrying so we do not immediately burn another request.
  const delays = [
    response.headers.get("retry-after"),
    response.headers.get("x-ratelimit-reset-tokens"),
    response.headers.get("x-ratelimit-reset-requests"),
    response.headers.get("mistral-ratelimit-reset"),
  ].map(parseDelay).filter((value): value is number => value !== null);
  if (!delays.length) return Number.POSITIVE_INFINITY;
  return Math.min(10000, Math.max(0, Math.round(Math.max(...delays))));
}

function providerErrorCode(raw: string): string {
  try {
    const payload = JSON.parse(raw);
    const code = payload?.error?.code ?? payload?.error?.type ?? payload?.code;
    if (typeof code === "string" && /^[a-zA-Z0-9_.-]{1,80}$/.test(code)) return code;
  } catch {
    // Provider error bodies are intentionally not logged.
  }
  return "unspecified";
}

async function callGroq(req: Request, messages: any[], kind: keyof typeof MAX, _researchRequired: boolean) {
  const key = Deno.env.get("GROQ_API_KEY");
  if (!key) throw new Error("GROQ_API_KEY_MISSING");

  // Bounded recovery: at most one rate-limit retry, one JSON-mode downgrade and
  // one targeted repair for unparseable/truncated output. Each attempt gets its
  // own timeout so a retry never inherits an exhausted deadline.
  const conversation = [...messages];
  let rateRetries = 0;
  let repairRetries = 0;
  let jsonMode = true;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let returnedModel = "openai/gpt-oss-20b";

  for (;;) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 35000);
    let response: Response;
    let raw: string;
    try {
      response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${key}`,
          "Groq-Model-Version": "latest",
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: "openai/gpt-oss-20b",
          messages: conversation,
          max_completion_tokens: MAX[kind],
          temperature: 0.2,
          reasoning_effort: "low",
          ...(jsonMode ? { response_format: { type: "json_object" } } : {}),
          // Keep the primary Groq request on the documented JSON mode for GPT-OSS.
          // VOW knowledge is already supplied in the prompt; no provider-side browser tool is required here.
        }),
      });
      raw = await response.text();
    } finally {
      clearTimeout(timer);
    }

    if (response.ok) {
      const payload = JSON.parse(raw);
      const message = payload?.choices?.[0]?.message;
      returnedModel = str(payload?.model, 120) || returnedModel;
      totalInputTokens += Number(payload?.usage?.prompt_tokens) || 0;
      totalOutputTokens += Number(payload?.usage?.completion_tokens) || 0;
      const content = message?.content;
      if (typeof content !== "string" || !content.trim()) throw new Error("GROQ_EMPTY_RESPONSE");
      try {
        return { result: parse(content), usage: { model: returnedModel, input_tokens: totalInputTokens, output_tokens: totalOutputTokens } };
      } catch (parseError) {
        if (repairRetries === 0) {
          repairRetries = 1;
          console.warn("Groq returned unparseable or truncated JSON; requesting a complete compact resend once", {
            error: parseError instanceof Error ? parseError.message : String(parseError),
          });
          conversation.push(
            { role: "assistant", content },
            {
              role: "user",
              content:
                "Your previous reply was not a complete, valid JSON object. Resend the COMPLETE JSON object only: compact, no markdown fences, no truncation, all required fields present.",
            }
          );
          continue;
        }
        throw parseError instanceof Error ? parseError : new Error("INVALID_AI_JSON");
      }
    }

    if (response.status === 429 && rateRetries === 0) {
      const delay = retryDelayMs(response, 0);
      if (delay <= 1200) {
        rateRetries = 1;
        console.warn("Groq briefly rate limited; retrying once", { delay_ms: delay });
        await sleep(delay);
        continue;
      }
      console.warn("Groq rate limit window exceeds the request budget; moving to the next provider", { delay_ms: delay });
    }

    if (response.status === 400 && jsonMode) {
      jsonMode = false;
      console.warn("Groq JSON-mode request rejected; retrying without response_format", {
        error_code: providerErrorCode(raw),
      });
      continue;
    }

    console.error("Groq provider error", { status: response.status, error_code: providerErrorCode(raw) });
    if (response.status === 429) throw new Error("GROQ_429");
    throw new Error(`GROQ_PROVIDER_ERROR_${response.status}`);
  }
}

type AiProvider = "groq" | "mistral";

// Keep only the two approved providers for a predictable, low-cost provider path.
const PROVIDER_PRIORITY: readonly AiProvider[] = ["groq", "mistral"];

function providerOrder(): AiProvider[] {
  const keyPresent: Record<AiProvider, boolean> = {
    groq: Boolean(Deno.env.get("GROQ_API_KEY")),
    mistral: Boolean(Deno.env.get("MISTRAL_API_KEY")),
  };
  return PROVIDER_PRIORITY.filter((provider) => keyPresent[provider]);
}

async function callMistral(req: Request, messages: any[], kind: keyof typeof MAX) {
  const key = Deno.env.get("MISTRAL_API_KEY");
  if (!key) throw new Error("MISTRAL_API_KEY_MISSING");
  const model = Deno.env.get("MISTRAL_MODEL") || "mistral-small-latest";

  // Bounded recovery mirroring the Groq path: one rate-limit retry and one
  // targeted repair for unparseable/truncated output, each attempt with its
  // own timeout.
  const conversation = [...messages];
  let rateRetries = 0;
  let repairRetries = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let returnedModel = model;

  for (;;) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 35000);
    let response: Response;
    let raw: string;
    try {
      response = await fetch("https://api.mistral.ai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${key}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model,
          messages: conversation,
          max_tokens: MAX[kind],
          temperature: 0.2,
          response_format: { type: "json_object" },
        }),
      });
      raw = await response.text();
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      if (response.status === 429 && rateRetries === 0) {
        const delay = retryDelayMs(response, 0);
        if (delay <= 1200) {
          rateRetries = 1;
          console.warn("[VOW AI] Mistral briefly rate limited; retrying once", { delay_ms: delay });
          await sleep(delay);
          continue;
        }
        console.warn("[VOW AI] Mistral rate limit window exceeds the request budget; moving to the next provider", { delay_ms: delay });
      }
      console.error("[VOW AI] Mistral provider error", { status: response.status, error_code: providerErrorCode(raw) });
      throw new Error(response.status === 429 ? "MISTRAL_429" : `MISTRAL_PROVIDER_ERROR_${response.status}`);
    }

    const payload = JSON.parse(raw);
    returnedModel = str(payload?.model, 120) || returnedModel;
    totalInputTokens += Number(payload?.usage?.prompt_tokens) || 0;
    totalOutputTokens += Number(payload?.usage?.completion_tokens) || 0;
    const choice = payload?.choices?.[0];
    const rawContent = choice?.message?.content;
    const content = typeof rawContent === "string"
      ? rawContent
      : Array.isArray(rawContent)
        ? rawContent.filter((part: any) => typeof part?.text === "string").map((part: any) => part.text).join("")
        : "";
    if (!content.trim()) throw new Error("MISTRAL_EMPTY_RESPONSE");
    console.log("[VOW AI] Mistral completion metadata", {
      requested_model: model,
      returned_model: str(payload?.model, 100) || model,
      finish_reason: str(choice?.finish_reason, 40) || "unknown",
      prompt_tokens: Number(payload?.usage?.prompt_tokens) || 0,
      completion_tokens: Number(payload?.usage?.completion_tokens) || 0,
      content_chars: content.length,
      task: kind,
    });
    try {
      return { result: parse(content), usage: { model: returnedModel, input_tokens: totalInputTokens, output_tokens: totalOutputTokens } };
    } catch (parseError) {
      if (repairRetries === 0) {
        repairRetries = 1;
        console.warn("[VOW AI] Mistral returned unparseable or truncated JSON; requesting a complete compact resend once", {
          error: parseError instanceof Error ? parseError.message : String(parseError),
        });
        conversation.push(
          { role: "assistant", content },
          {
            role: "user",
            content:
              "Your previous reply was not a complete, valid JSON object. Resend the COMPLETE JSON object only: compact, no markdown fences, no truncation, all required fields present.",
          }
        );
        continue;
      }
      throw parseError instanceof Error ? parseError : new Error("INVALID_AI_JSON");
    }
  }
}

async function ai(req: Request, userId: string, parentRequestId: string, messages: any[], kind: keyof typeof MAX, researchRequired = false, usageLedger: any[] = []) {
  const requestId = await claimGuardrail(userId, parentRequestId);
  try {
    const providers = providerOrder();
    console.log("[VOW AI] Provider routing", {
      request_id: parentRequestId,
      requested_primary: "groq",
      groq_configured: providers.includes("groq"),
      selected: providers[0] || "none",
      fallback_order: providers.slice(1),
      task: kind,
    });

    let lastError: unknown = null;
    for (const provider of providers) {
      try {
        const providerMessages =
          provider === "groq" || researchRequired
            ? [
                ...messages,
                {
                  role: "system",
                  content:
                    "No live web-research tool is available inside this model call. Do not claim that you performed additional searches. Use the research results, VOW knowledge and user context already supplied, and return the exact JSON structure requested by the original prompt.",
                },
              ]
            : messages;

        const completion =
          provider === "groq"
            ? await callGroq(req, providerMessages, kind, researchRequired)
            : await callMistral(req, providerMessages, kind);
        const inputRate = provider === "groq" ? 0.17 : 0.15;
        const outputRate = provider === "groq" ? 0.36 : 0.60;
        const inputTokens = Number(completion.usage?.input_tokens) || 0;
        const outputTokens = Number(completion.usage?.output_tokens) || 0;
        usageLedger.push({ provider, model: completion.usage?.model || (provider === "groq" ? "openai/gpt-oss-20b" : Deno.env.get("MISTRAL_MODEL") || "mistral-small-latest"), input_tokens: inputTokens, output_tokens: outputTokens, cost_usd: (inputTokens * inputRate + outputTokens * outputRate) / 1000000, input_rate_usd_per_million: inputRate, output_rate_usd_per_million: outputRate, rate_basis: provider === "groq" ? "published-list-price" : "estimate-until-alias-confirmed", task: kind, status: "success" });
        console.log("[VOW AI] Provider succeeded", { request_id: parentRequestId, provider, task: kind });
        return completion.result;
      } catch (providerError) {
        lastError = providerError;
        usageLedger.push({ provider, model: provider === "groq" ? "openai/gpt-oss-20b" : Deno.env.get("MISTRAL_MODEL") || "mistral-small-latest", input_tokens: 0, output_tokens: 0, cost_usd: 0, task: kind, status: "failed", error_code: providerError instanceof Error ? providerError.message : "PROVIDER_FAILED" });
        console.warn("[VOW AI] Provider failed; trying next provider", {
          request_id: parentRequestId,
          provider,
          task: kind,
          error: providerError instanceof Error ? providerError.message : String(providerError),
        });
      }
    }

    throw lastError instanceof Error ? lastError : new Error("AI_PROVIDER_UNAVAILABLE");
  } finally {
    await releaseGuardrail(userId, requestId);
  }
}
async function researchGoalFacts(goalTitle: string, why: string, sector = "") {
  const title = str(goalTitle, 300);
  if (!title) return [];
  const sources: Array<{ source: string; title: string; summary: string; url: string }> = [];
  const fetchText = async (url: string, timeoutMs = 2500) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        headers: { Accept: "text/html", "User-Agent": "VOW-AI/1.0 (goal planning research)" },
        signal: controller.signal,
      });
      return response.ok ? await response.text() : "";
    } catch {
      return "";
    } finally {
      clearTimeout(timer);
    }
  };
  const cleanHtml = (value: string) => value
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
  const fetchJson = async (url: string) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const response = await fetch(url, {
        headers: { Accept: "application/json", "User-Agent": "VOW-AI/1.0 (goal planning research)" },
        signal: controller.signal,
      });
      if (!response.ok) return null;
      return await response.json().catch(() => null);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };
  const bookQuery = title.replace(/^.*?\b(?:read|finish|study|summarize|summarise)\s+(?:the\s+)?/i, "").trim();
  const isBookGoal = /\b(read|book|novel|chapter|pages|atomic habits|monk who sold|monk with a ferrari)\b/i.test(title + " " + why);
  const isNutritionGoal = /\b(nutrition|nutrients?|macros?|carbs?|carbohydrates?|protein|calories|calorie|food label|per 100g)\b/i.test(title + " " + why);
  const jobs: Promise<unknown>[] = [];
  if (isBookGoal && bookQuery) {
    jobs.push(fetchJson("https://openlibrary.org/search.json?title=" + encodeURIComponent(bookQuery) + "&limit=3&fields=title,author_name,first_publish_year,number_of_pages_median,key"));
  } else jobs.push(Promise.resolve(null));
  const query = title.replace(/^\s*(?:i want to|i want|want to|save up to buy|save up for|save up to|buy|purchase|learn about|learn|read|study|train for|prepare for)\s+/i, "").replace(/^(?:a|an|the)\s+/i, "").trim();
  jobs.push(query
    ? fetchJson("https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=" + encodeURIComponent(query) + "&format=json&utf8=1&srlimit=2")
    : Promise.resolve(null));
  const foodQuery = title.replace(/^.*?\b(?:nutrition(?:al)? facts? for|carbs? in|carbohydrates? in|protein in|calories in|macros? for|track|calculate|count|eat)\s+/i, "").trim();
  jobs.push(isNutritionGoal && foodQuery
    ? fetchJson("https://world.openfoodfacts.org/cgi/search.pl?search_terms=" + encodeURIComponent(foodQuery) + "&search_simple=1&action=process&json=1&page_size=3&fields=product_name,brands,nutriments,code")
    : Promise.resolve(null));
  // Only the goal title and sector are sent to public search; personal context
  // (why_it_matters) stays inside the authenticated VOW planning request.
  const searchTerms = [
    sector && !["unclassified", "general", "specialist goal"].includes(sector.trim().toLowerCase()) ? sector : "",
    title.replace(/^\s*(?:i want to|i want|want to|save up to buy|save up for|save up to|save for|buy|purchase|learn about|learn|train for|prepare for)\s+/i, "").replace(/^(?:a|an|the)\s+/i, "").trim(),
  ].filter(Boolean).join(" ").slice(0, 500);
  const isPurchaseGoal = /\b(?:buy|purchase|save up|price|cost|budget|202[0-9])\b/i.test(title + " " + why);
  const webQuery = searchTerms + (isPurchaseGoal ? " current price cost market value" : " authoritative guide official resource tutorial");
  const videoQuery = "site:youtube.com/watch " + searchTerms + " tutorial demonstration lesson";
  const podcastQuery = searchTerms + " expert podcast episode interview discussion";
  const toolQuery = searchTerms + " official software platform tool app service";
  const ddg = (query: string) => "https://html.duckduckgo.com/html/?q=" + encodeURIComponent(query);
  const [bookData, wikiData, foodData, webSearchResult, videoSearchResult, podcastSearchResult, toolSearchResult] = await Promise.all([
    ...jobs,
    searchTerms ? fetchText(ddg(webQuery), 3500) : Promise.resolve(""),
    searchTerms ? fetchText(ddg(videoQuery), 3500) : Promise.resolve(""),
    searchTerms ? fetchText(ddg(podcastQuery), 3500) : Promise.resolve(""),
    searchTerms ? fetchText(ddg(toolQuery), 3500) : Promise.resolve(""),
  ]);
  const webSearchHtml = typeof webSearchResult === "string" ? webSearchResult : "";
  const videoSearchHtml = typeof videoSearchResult === "string" ? videoSearchResult : "";
  const podcastSearchHtml = typeof podcastSearchResult === "string" ? podcastSearchResult : "";
  const toolSearchHtml = typeof toolSearchResult === "string" ? toolSearchResult : "";
  const docs = Array.isArray((bookData as any)?.docs) ? (bookData as any).docs.slice(0, 3) : [];
  for (const doc of docs) {
    const bookTitle = str(doc?.title, 180);
    if (!bookTitle) continue;
    const authors = Array.isArray(doc?.author_name) ? doc.author_name.slice(0, 3).map((x: unknown) => str(x, 80)).filter(Boolean) : [];
    const facts = [
      authors.length ? "Author(s): " + authors.join(", ") : "",
      doc?.first_publish_year ? "First publication year: " + String(doc.first_publish_year) : "",
      doc?.number_of_pages_median ? "Catalogue median page count: " + String(doc.number_of_pages_median) + " pages (edition-dependent estimate)" : "",
    ].filter(Boolean);
    const key = str(doc?.key, 160);
    sources.push({ source: "Open Library", title: bookTitle, summary: facts.join("; ") || "Catalogue record found; page count may vary by edition.", url: key.startsWith("/") ? "https://openlibrary.org" + key : "https://openlibrary.org" });
  }
  const hits = Array.isArray((wikiData as any)?.query?.search) ? (wikiData as any).query.search.slice(0, 2) : [];
  const summaries = await Promise.all(hits.map(async (hit: any) => {
    const pageTitle = str(hit?.title, 180);
    if (!pageTitle) return null;
    const summary = await fetchJson("https://en.wikipedia.org/api/rest_v1/page/summary/" + encodeURIComponent(pageTitle.replace(/ /g, "_")));
    const extract = str((summary as any)?.extract, 900);
    if (!extract) return null;
    const pageUrl = typeof (summary as any)?.content_urls?.desktop?.page === "string"
      ? (summary as any).content_urls.desktop.page
      : "https://en.wikipedia.org/wiki/" + encodeURIComponent(pageTitle.replace(/ /g, "_"));
    return { source: "Wikipedia", title: pageTitle, summary: extract, url: pageUrl };
  }));
  sources.push(...summaries.filter((item): item is { source: string; title: string; summary: string; url: string } => Boolean(item)));
  type ResearchHit = { source: string; title: string; summary: string; url: string };
  function parseSearchResults(html: string, source: string, limit: number, kind: "video" | "website" | "podcast" | "tool"): ResearchHit[] {
    const found: ResearchHit[] = [];
    const resultPattern = /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    let match: RegExpExecArray | null;
    while ((match = resultPattern.exec(html)) && found.length < limit) {
      let url = match[1].replace(/&amp;/g, "&");
      const redirected = /[?&]uddg=([^&]+)/.exec(url);
      if (redirected) {
        try { url = decodeURIComponent(redirected[1]); } catch { /* Keep original URL if decoding fails. */ }
      }
      const titleText = cleanHtml(match[2]).slice(0, 180);
      const tail = html.slice(match.index, match.index + 5000);
      const snippetMatch = /<(?:a|div)[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/(?:a|div)>/i.exec(tail);
      const summary = snippetMatch ? cleanHtml(snippetMatch[1]).slice(0, 700) : "";
      try {
        const parsed = new URL(url);
        const host = parsed.hostname.toLowerCase();
        if (parsed.protocol !== "https:" || !titleText || !summary) continue;
        if (["duckduckgo.com", "html.duckduckgo.com"].includes(host)) continue;
        if (kind === "video") {
          const directVideo = (host === "youtu.be" && parsed.pathname.split("/").filter(Boolean).length === 1) ||
            ((host === "youtube.com" || host.endsWith(".youtube.com")) && parsed.pathname === "/watch" && Boolean(parsed.searchParams.get("v")));
          if (!directVideo) continue;
        } else {
          if (host === "youtube.com" || host.endsWith(".youtube.com") || host === "youtu.be") continue;
          if ((kind === "website" || kind === "podcast") && parsed.pathname === "/" && !parsed.search) continue;
          const podcastText = (titleText + " " + summary).toLowerCase();
          if (kind === "podcast" && !["podcast", "episode", "listen", "audio", "show", "interview"].some((term) => podcastText.includes(term))) continue;
        }
        found.push({ source, title: titleText, summary, url: parsed.toString() });
      } catch {
        continue;
      }
    }
    return found;
  }
  const videoResults = parseSearchResults(videoSearchHtml, "Goal-specific video", 3, "video");
  const webResults = parseSearchResults(webSearchHtml, "Goal-specific website", 4, "website");
  const podcastResults = parseSearchResults(podcastSearchHtml, "Goal-specific podcast", 3, "podcast");
  const toolResults = parseSearchResults(toolSearchHtml, "Goal-specific tool", 3, "tool");
  sources.push(...videoResults, ...webResults, ...podcastResults, ...toolResults);
  const products = Array.isArray((foodData as any)?.products) ? (foodData as any).products.slice(0, 3) : [];
  for (const product of products) {
    const productName = str(product?.product_name, 140);
    const nutrients = product?.nutriments || {};
    const facts = [
      Number.isFinite(Number(nutrients.carbohydrates_100g)) ? "carbohydrates " + nutrients.carbohydrates_100g + " g/100 g" : "",
      Number.isFinite(Number(nutrients.proteins_100g)) ? "protein " + nutrients.proteins_100g + " g/100 g" : "",
      Number.isFinite(Number(nutrients["energy-kcal_100g"])) ? "energy " + nutrients["energy-kcal_100g"] + " kcal/100 g" : "",
    ].filter(Boolean);
    if (!productName || !facts.length) continue;
    sources.push({ source: "Open Food Facts", title: productName, summary: "Label-reported values: " + facts.join("; ") + ". Values depend on the exact product and serving; verify the package label.", url: "https://world.openfoodfacts.org/product/" + str(product?.code, 40) });
  }
  const seen = new Set<string>();
  return sources.filter((item) => {
    const key = item.source + "|" + item.title;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 12);
}

function meaningfulTokens(text: string) {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, " ")
      .split(/\s+/)
      .map((x) => x.trim())
      .filter((x) => x.length >= 4)
      .filter((x) => !["your", "with", "from", "that", "this", "week", "session", "practice", "practise", "learn", "work"].includes(x))
  );
}

function validatePlan(b: any, w: number, ds: string[], goalContext = "", scheduleTimesEnabled = true, sector = "", language = "en", compatibilityCategory = "") {
  const milestones = Array.isArray(b?.milestones) ? b.milestones : [];
  const weekly = Array.isArray(b?.weekly_session_templates) ? b.weekly_session_templates : [];
  if (milestones.length < 2) return "INSUFFICIENT_MILESTONES";

  // The model writes two detailed weeks, then reusable day templates.
  // This bounds output size while keeping later weeks executable and progressive.
  const detailedWeeks = Math.min(w, 2);
  const explicitWeeks = new Set(weekly.map((item: any) => Math.round(Number(item?.week) || 0)));
  for (let week = 1; week <= detailedWeeks; week++) {
    if (!explicitWeeks.has(week)) return "INCOMPLETE_WEEKLY_TEMPLATES";
  }

  const templates = Array.isArray(b?.session_templates) ? b.session_templates : [];
  const templatesByDay = new Map<string, any>();
  for (const template of templates) {
    const day = canonDayName(template?.day);
    if (day && !templatesByDay.has(day)) templatesByDay.set(day, template);
  }
  if (ds.some((day) => !templatesByDay.has(day))) return "INCOMPLETE_SESSION_TEMPLATES";
  if (ds.some((day) => !hasCompleteActionTree(templatesByDay.get(day)?.actions))) {
    return "INSUFFICIENT_ACTION_TREE";
  }

  b.weekly_focus = expandWeeklyFocus(b?.weekly_focus, w, milestones, str(b?.outcome, 250) || str(goalContext, 250));
  const planned = schedule(b, w, ds, str(b?.start_date) || new Date().toISOString().slice(0, 10), scheduleTimesEnabled);
  if (planned.length !== w * ds.length) return "INCOMPLETE_SCHEDULE";
  if (planned.some((item: any) => !hasCompleteActionTree(item.actions))) return "INSUFFICIENT_ACTION_TREE";

  // Reusable daily templates are intentionally repeated after the detailed
  // block. Measure repetition only where the model was required to author
  // distinct session plans, not across the whole expanded horizon.
  const detailedTasks = planned
    .filter((item: any) => Number(item.week) <= detailedWeeks)
    .map((item: any) => str(item.task, 350).toLowerCase())
    .filter(Boolean);
  const uniqueDetailedTasks = new Set(detailedTasks);
  if (detailedTasks.length >= 8 && uniqueDetailedTasks.size / detailedTasks.length < 0.55) {
    return "REPETITIVE_SCHEDULE";
  }

  // Deterministic lexical heuristics are English-specific. For Swahili,
  // French, Arabic and Spanish, keep structural and schedule validation, and
  // rely on the language-specific planning prompt for semantic quality.
  if (language === "en") {
    const generic = /^(work on|make progress on|continue working on|review your goal|do your task|practice more|practise more|keep practicing|keep practising|spend (some )?time|focus on improving|work through|learn more about|study the topic|practice the basics|practise the basics)\b/i;
    const vague = /^(do|work|practice|practise|study|learn|review|focus)\s+(this|that|it|more|better|the goal|your goal|the topic)\b/i;
    if (planned.some((x: any) => {
      const task = str(x.task, 350);
      return generic.test(task) || vague.test(task) || task.split(/\s+/).filter(Boolean).length < 4;
    })) return "GENERIC_SESSION_TASK";

    const contextTokens = meaningfulTokens([
      goalContext,
      ...(Array.isArray(b?.weekly_focus) ? b.weekly_focus.map((x: any) => str(x, 350)) : []),
      str(b?.outcome, 500),
      str(b?.success_metric, 350),
    ].join(" "));
    let weakSpecificity = 0;
    for (const item of planned) {
      const task = str(item.task, 350);
      const taskTokens = meaningfulTokens(task);
      const overlapsContext = [...taskTokens].some((token) => contextTokens.has(token));
      // Sets x reps notation ("4x30s", "5x4", "6x2") is a genuine measure even
      // though no unit word follows the numbers.
      const hasMeasure = hasMeasurableEvidence(task);
      const hasConcreteVerb = /\b(analy[sz]e|build|calculate|complete|create|draft|edit|film|identify|measure|mix|outline|perform|record|solve|write|draw|bake|knead|shape|letter|paint|run|cycle|swim|lift|code|debug|test|revise|compare|read|summari[sz]e|translate|memorise|memorize|recite|drill|trace|copy|compose|schedule|plan|track|time|score|review|hold|holds|land|lands|landing|attempt|attempts|stretch|stretches|rehearse|spar|shadowbox|warm|cool|make|makes|making|cook|cooks|cooking|boil|boils|boiling|chop|chops|chopping|dice|dices|dicing|simmer|simmers|simmering|stir|stirs|stirring|season|seasons|seasoning|drain|drains|toss|tosses|taste|tastes|plate|plates|serve|serves|prepare|prepares|preparing|saute|sauté|roast|roasts|grill|grills|whisk|whisks|combine|combines|peel|peels|grate|grates|fold|folds|blend|blends|pour|pours|heat|heats|rinse|rinses|shred|shreds)\b/i.test(task);
      if (!overlapsContext && !hasMeasure) weakSpecificity++;
      else if (!hasConcreteVerb && !hasMeasure) weakSpecificity++;
    }
    if (planned.length && weakSpecificity / planned.length > 0.6) return "GENERIC_SESSION_TASK";

    // A valid-looking schedule must still contain actions from the goal's domain.
    // Use the exact specialist sector here. Broad compatibility categories
    // can apply unrelated keyword rules to interdisciplinary or unfamiliar work.
    const normalizedSector = String(sector || b?.sector || "").toLowerCase();
    const detailText = planned.map((item: any) => [
      str(item?.task, 350),
      str(item?.purpose, 250),
      ...(Array.isArray(item?.substeps) ? item.substeps.map((step: any) => str(step, 250)) : []),
      ...(Array.isArray(item?.actions) ? item.actions.flatMap((action: any) => {
        const collectActionText = (node: any, depth = 0): string[] => depth > 5 || !node || typeof node !== "object" ? [] : [
          str(node.title, 160), str(node.instructions, 500),
          ...(Array.isArray(node.substeps) ? node.substeps.map((step: any) => str(step, 250)) : []),
          ...(Array.isArray(node.children) ? node.children.flatMap((child: any) => collectActionText(child, depth + 1)) : []),
        ];
        return collectActionText(action);
      }) : []),
    ].join(" ")).join(" ").toLowerCase();
    const sectorValidationError = validateCategorySpecificDetail(normalizedSector, detailText, planned.length, compatibilityCategory);
    if (sectorValidationError) return sectorValidationError;
  }

  return null;
}

function schedule(b: any, w: number, ds: string[], startDate: string, scheduleTimesEnabled = true) {
  const weekly = Array.isArray(b?.weekly_session_templates)
    ? b.weekly_session_templates
        .map((week: any) => ({
          week: Math.max(1, Math.min(w, Math.round(Number(week?.week) || 1))),
          sessions: Array.isArray(week?.sessions)
            ? week.sessions
                .map((x: any) => ({ ...x, day: canonDayName(x?.day) }))
                .filter((x: any) => x.day && ds.includes(x.day))
                .slice(0, ds.length)
            : [],
        }))
        .filter((week: any) => week.sessions.length)
    : [];

  const rawTemplates = Array.isArray(b?.session_templates)
    ? b.session_templates.map((t: any) => ({ ...t, day: canonDayName(t?.day) }))
    : [];
  const templates = rawTemplates.length ? rawTemplates : ds.map((day, idx) => ({
    day,
    task: str(b?.weekly_focus?.[0], 350) || `Core session ${idx + 1} for ${str(b?.outcome, 100) || "your goal"}`,
    purpose: str(b?.success_metric, 350) || "Make measurable progress toward the milestone target.",
    target_metric: str(b?.success_metric, 180) || "Complete planned execution block",
    duration_minutes: 30,
    preferred_time: null,
  }));

  const focus = Array.isArray(b?.weekly_focus) && b.weekly_focus.length
    ? b.weekly_focus
    : [str(b?.summary, 350) || `Focus on progressing ${str(b?.outcome, 100) || "your goal"}`];

  const out: any[] = [];
  const start = new Date(`${startDate || new Date().toISOString().slice(0, 10)}T09:00:00`);
  const monday = (start.getDay() + 6) % 7;
  start.setDate(start.getDate() - monday);

  for (let week = 1; week <= w; week++) {
    const explicitWeek = weekly.find((x: any) => x.week === week);
    for (const day of ds) {
      const d = new Date(start);
      d.setDate(d.getDate() + (week - 1) * 7 + DAYS.indexOf(day));

      const explicit = explicitWeek?.sessions?.find((x: any) => x.day === day);
      const template =
        explicit ||
        templates.find((x: any) => x.day === day) ||
        templates[(week - 1) % templates.length];

      const f = str(focus[Math.min(week - 1, focus.length - 1)], 350);
      const baseTask = str(template?.task, 350) || f;
      const task = explicit
        ? baseTask
        : f && !baseTask.toLowerCase().includes(f.toLowerCase())
        ? `${f}: ${baseTask}`
        : baseTask;

      out.push({
        week,
        day,
        task,
        purpose: [str(template?.purpose, 350), f].filter(Boolean).join(" "),
        target_metric: str(template?.target_metric, 180) || str(b?.success_metric, 180) || "Complete the planned work",
        duration_minutes: Math.max(5, Math.min(240, Number(template?.duration_minutes) || 30)),
        substeps: Array.isArray(template?.substeps) ? template.substeps.map((step: any) => str(step, 300)).filter(Boolean).slice(0, 12) : [],
        actions: Array.isArray(template?.actions) ? template.actions.slice(0, 12).map((action: any) => {
          const normalizeAction = (item: any, depth = 0): any => ({
            type: (() => {
              const actionType = str(item?.type ?? item?.action_type, 24).toLowerCase();
              const actionTitle = str(item?.title || item?.name, 160);
              if (actionType === "rest" || actionType === "break" || /^(rest|break)\b/i.test(actionTitle)) return "rest";
              if (actionType === "category" || actionType === "group") return "category";
              if (actionType === "exercise" || item?.sets != null || item?.reps != null) return "exercise";
              return Array.isArray(item?.children) && item.children.length ? "category" : "task";
            })(),
            title: str(item?.title || item?.name, 160),
            instructions: str(item?.instructions || item?.purpose, 2000),
            sets: Number.isFinite(Number(item?.sets)) && Number(item.sets) > 0 ? Math.min(100, Math.round(Number(item.sets))) : null,
            reps: item?.reps == null ? null : str(item.reps, 120),
            duration_minutes: Number.isFinite(Number(item?.duration_minutes)) && Number(item.duration_minutes) > 0 ? Math.min(240, Math.round(Number(item.duration_minutes))) : null,
            rest_seconds: (() => {
              const rawType = String(item?.type ?? item?.action_type ?? "").toLowerCase();
              const title = str(item?.title || item?.name, 160);
              const isRest = rawType === "rest" || rawType === "break" || /^(rest|break)\b/i.test(title);
              const rawRest = item?.rest_seconds ?? (isRest
                ? item?.duration_seconds ?? (item?.duration_minutes == null ? null : Number(item.duration_minutes) * 60)
                : null);
              const seconds = Number(rawRest);
              return rawRest != null && Number.isFinite(seconds) && seconds >= 0 ? Math.min(86400, Math.round(seconds)) : null;
            })(),
            substeps: Array.isArray(item?.substeps) ? item.substeps.map((step: any) => typeof step === "string" ? str(step, 300) : "").filter(Boolean).slice(0, 8) : [],
            children: depth < 5 && Array.isArray(item?.children)
              ? item.children.slice(0, 12).map((child: any) => normalizeAction(child, depth + 1)).filter((child: any) => child.title)
              : [],
          });
          return normalizeAction(action);
        }).filter((action: any) => action.title) : [],
        preferred_time: scheduleTimesEnabled
          ? (/^\d{1,2}:\d{2}$/.test(str(template?.preferred_time, 10)) ? template.preferred_time : null)
          : null,
        scheduled_at: scheduleTimesEnabled ? d.toISOString() : null,
      });
    }
  }
  // Preserve the model's actual actions. Validation must reject incomplete
  // trees rather than making them appear complete with generic placeholders.
  return out;
}


async function moderateGoalPayload(req: Request, payload: Record<string, unknown>, userId: string, requestId: string, mode: string) {
  const text = collectGoalSafetyText(payload);
  if (!text) return { allowed: true as const };

  const apiKey = req.headers.get("apikey") ||
    Deno.env.get("SUPABASE_ANON_KEY") ||
    (() => {
      try {
        return JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}").default || "";
      } catch {
        return "";
      }
    })();
  const baseUrl = Deno.env.get("SUPABASE_URL");
  if (!baseUrl || !apiKey) {
    await record(userId, requestId, mode === "goal-replan" ? "goal-plan" : (mode as "goal-clarify" | "goal-plan" | "chat"), "error", 0, "CONTENT_SAFETY_UNAVAILABLE");
    return { allowed: false as const, response: json({ error: "VOW could not complete its safety check. Please try again.", code: "CONTENT_SAFETY_UNAVAILABLE" }, 503) };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const response = await fetch(baseUrl.replace(/\/+$/, "") + "/functions/v1/vow-content-safety", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: req.headers.get("Authorization") || "",
        apikey: apiKey,
      },
      body: JSON.stringify({ text }),
      signal: controller.signal,
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result || typeof result.status !== "string") {
      await record(userId, requestId, mode === "goal-replan" ? "goal-plan" : (mode as "goal-clarify" | "goal-plan" | "chat"), "error", 0, "CONTENT_SAFETY_UNAVAILABLE");
      return { allowed: false as const, response: json({ error: "VOW could not complete its safety check. Please try again.", code: "CONTENT_SAFETY_UNAVAILABLE" }, 503) };
    }

    if (result.status !== "safe") {
      const code = "CONTENT_SAFETY_" + String(result.status).toUpperCase().replace(/[^A-Z0-9_]/g, "").slice(0, 24);
      await record(userId, requestId, mode === "goal-replan" ? "goal-plan" : (mode as "goal-clarify" | "goal-plan" | "chat"), "blocked", 0, code);
      return {
        allowed: false as const,
        response: json({
          error: typeof result.message === "string" && result.message
            ? result.message
            : "Please revise this request before continuing.",
          code,
          safety_status: result.status,
        }, 403),
      };
    }
    return { allowed: true as const };
  } catch {
    await record(userId, requestId, mode === "goal-replan" ? "goal-plan" : (mode as "goal-clarify" | "goal-plan" | "chat"), "error", 0, "CONTENT_SAFETY_UNAVAILABLE");
    return { allowed: false as const, response: json({ error: "VOW could not complete its safety check. Please try again.", code: "CONTENT_SAFETY_UNAVAILABLE" }, 503) };
  } finally {
    clearTimeout(timer);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  let mode = "chat";
  let uid = "";
  const startedAt = Date.now();
  const requestId = crypto.randomUUID();
  const usageLedger: any[] = [];
  let entitlementReservationId: string | null = null;
  let entitlementFinalized = false;
  try {
    if (!(req.headers.get("Authorization") || "").startsWith("Bearer "))
      return json({ error: "Authentication required." }, 401);
    const { data, error } = await client(req).auth.getUser();
    if (error || !data.user)
      return json({ error: "Authentication required." }, 401);
    uid = data.user.id;
    const contentLength = Number(req.headers.get("content-length") || 0);
    if (contentLength > MAX_BODY_BYTES)
      return json({ error: "Request body is too large." }, 413);
    let p: any = null;
    try {
      const raw = await req.text();
      if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES)
        return json({ error: "Request body is too large." }, 413);
      p = JSON.parse(raw);
    } catch {
      p = null;
    }
    if (!p || typeof p !== "object")
      return json({ error: "Invalid request body." }, 400);
    const requestedMode = p?.mode;
    mode = ["goal-clarify", "goal-plan", "goal-replan", "chat"].includes(requestedMode)
      ? requestedMode
      : "chat";
    const kind =
      mode === "goal-plan" || mode === "goal-replan"
        ? "plan"
        : mode === "goal-clarify"
        ? "clarify"
        : "chat";
    const g = p?.goal || {};
    const domain = g?.domain && typeof g.domain === "object" ? g.domain : {};
    const { data: languageSettings, error: languageSettingsError } = await db()
      .from("user_settings")
      .select("preferred_language")
      .eq("user_id", uid)
      .maybeSingle();
    if (languageSettingsError) {
      console.warn("[VOW AI] Could not load the saved app language; defaulting to English.", languageSettingsError.message);
    }
    const supportedLanguages = new Set(["en", "sw", "fr", "ar", "es"]);
    const savedLanguage = str(languageSettings?.preferred_language, 8).toLowerCase();
    const preferredLanguage = supportedLanguages.has(savedLanguage) ? savedLanguage : "en";
    const rawTitle = typeof g?.title === "string" ? g.title.trim() : typeof g?.outcome === "string" ? g.outcome.trim() : "";
    const rawWhy = typeof g?.why_it_matters === "string" ? g.why_it_matters.trim() : "";
    const rawMessage = typeof p?.message === "string" ? p.message : "";
    if (rawTitle.length > 300 || rawWhy.length > 500 || rawMessage.length > 3000)
      return json({ error: "One or more planning inputs are too long." }, 413);
    const message0 = str(rawMessage, 3000);
    const safety = await moderateGoalPayload(req, p as Record<string, unknown>, uid, requestId, mode);
    if (!safety.allowed) return safety.response;
    if (mode !== "chat" && !str(g?.title || g?.outcome, 300))
      return json(
        { error: "A goal description is required for planning." },
        400
      );
    if (mode === "goal-replan" && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(str(p?.goal_id, 64)))
      return json({ error: "Choose a valid goal before replanning." }, 400);
    if (!message0 && !str(g?.title || g?.outcome, 300))
      return json(
        { error: "Please include what you would like help with." },
        400
      );
    // A goal-plan response may itself request clarification. Let the user answer
    // that follow-up immediately instead of making the next legitimate planning
    // step fail the same 30-second cooldown. The initial request still uses the
    // normal cooldown; concurrency and entitlement guardrails remain in force.
    const wait = mode === "goal-plan" && p?.is_followup === true
      ? 0
      : await cooldown(uid, kind);
    if (wait)
      return json(
        {
          error: "VOW AI is on a short cooldown. Please try again shortly.",
          code: "AI_COOLDOWN_ACTIVE",
          request_id: requestId,
          retry_after_seconds: wait,
        },
        429,
        { "Retry-After": String(wait) }
      );
    // Planning actions are shared by successful initial plans and explicit
    // AI replans. Clarification and ordinary coaching chat are not plan creation.
    const feature = mode === "goal-plan" || mode === "goal-replan"
      ? "planning_action"
      : null;
    let entitlement: Record<string, unknown> = {
      allowed: true,
      reservation_id: null,
      feature,
    };
    if (feature) {
      try {
        entitlement = await reservePlanningEntitlement(uid, feature, {
          goal_id: typeof p?.goal_id === "string"
            ? p.goal_id
            : typeof p?.goal?.id === "string"
            ? p.goal.id
            : null,
          prompt_type: feature,
          request_id: crypto.randomUUID(),
        });
      } catch (error) {
        console.error(
          "[VOW AI] Entitlement reservation unavailable; failing closed:",
          error instanceof Error ? error.message : String(error)
        );
        throw new Error("ENTITLEMENT_RESERVATION_FAILED");
      }
    }
    if (entitlement.allowed !== true)
      return json(
        {
          error: "This VOW AI feature is not available on your current plan.",
          code: "ENTITLEMENT_NOT_ALLOWED",
          request_id: requestId,
          entitlement,
        },
        403
      );
    entitlementReservationId =
      typeof entitlement.reservation_id === "string" ? entitlement.reservation_id : null;

    if (mode === "goal-replan") {
      const goalId = str(p?.goal_id, 64);
      const { data: currentGoal, error: goalError } = await db()
        .from("goals")
        .select("id,user_id,title,outcome,why_it_matters,status,plan_json,plan_version,start_date,deadline,weekly_commitment_target")
        .eq("id", goalId)
        .eq("user_id", uid)
        .maybeSingle();
      if (goalError || !currentGoal || !["active", "locked"].includes(currentGoal.status)) {
        throw new Error("GOAL_NOT_FOUND_OR_NOT_ACTIVE");
      }

      const { data: currentSessions, error: sessionsError } = await db()
        .from("sessions")
        .select("id,title,notes,status,scheduled_at,day_of_week,duration_minutes")
        .eq("goal_id", goalId)
        .eq("user_id", uid)
        .order("scheduled_at", { ascending: true });
      if (sessionsError) throw new Error("REPLAN_SESSIONS_UNAVAILABLE");
      const sessionRows = Array.isArray(currentSessions) ? currentSessions : [];
      const remainingSessions = sessionRows.filter((item: any) => item.status === "scheduled" || item.status === "moved");
      const completedSessions = sessionRows.filter((item: any) => item.status === "completed");
      const skippedSessions = sessionRows.filter((item: any) => item.status === "skipped");
      if (!remainingSessions.length) throw new Error("NO_REMAINING_SESSIONS");
      if (remainingSessions.length > 100) throw new Error("TOO_MANY_REMAINING_SESSIONS");

      const savedPlan = currentGoal.plan_json && typeof currentGoal.plan_json === "object"
        ? currentGoal.plan_json
        : {};
      const replanResult = await ai(req, uid, requestId, [
        {
          role: "system",
          content: `You are VOW's adaptive re-planning engine. Rebuild the strategy for the remaining sessions of an existing goal using the user's actual progress. Return ONLY JSON with exactly two top-level fields: summary (a concise, useful explanation) and session_updates (an array). Each session_updates item must contain session_id, title, and notes. Return exactly one update for every remaining session supplied, using the exact existing session_id. Do not add, omit, duplicate, or invent session IDs. Do not include completed or skipped sessions in session_updates. Completed and skipped sessions are immutable history and must remain untouched. Keep each remaining session's existing scheduled date, weekday, and duration unchanged; the user can reschedule timing separately. Rewrite only the remaining session content so it follows logically from completed work and accounts for skipped or missed work. Preserve the original goal ambition while making the next steps achievable. Avoid repeating completed work unless a short refresher is genuinely necessary. Each title must be 1-180 characters. Each notes field must be 1-5000 characters and use this readable line format: Task: [specific task]
Purpose: [why it matters]
Target: [observable finish condition]
Step 1: [concrete action]
Step 2: [concrete action], with further numbered steps when useful. Be domain-specific and measurable, not generic motivational coaching. Do not access or use private journal entries. Do not claim the plan has been applied; this response is the proposed content for the atomic save operation.`,
        },
        {
          role: "user",
          content: JSON.stringify({
            request: message0 || "Rebuild the remaining sessions around my current progress.",
            goal: {
              title: str(currentGoal.title, 300),
              outcome: str(currentGoal.outcome, 500),
              why_it_matters: str(currentGoal.why_it_matters, 500),
              start_date: str(currentGoal.start_date, 30),
              deadline: str(currentGoal.deadline, 30),
              weekly_commitment_target: currentGoal.weekly_commitment_target,
              saved_plan: savedPlan,
            },
            completed_sessions: completedSessions.slice(-30).map((item: any) => ({
              title: str(item.title, 180),
              notes: str(item.notes, 1600),
              scheduled_at: item.scheduled_at,
              duration_minutes: item.duration_minutes,
            })),
            skipped_sessions: skippedSessions.slice(-20).map((item: any) => ({
              title: str(item.title, 180),
              notes: str(item.notes, 1000),
              scheduled_at: item.scheduled_at,
            })),
            remaining_sessions: remainingSessions.map((item: any) => ({
              session_id: item.id,
              title: str(item.title, 180),
              notes: str(item.notes, 1800),
              scheduled_at: item.scheduled_at,
              day_of_week: item.day_of_week,
              duration_minutes: item.duration_minutes,
              status: item.status,
            })),
          }),
        },
      ], "plan", false, usageLedger);

      const summary = str(replanResult?.summary, 1200);
      const rawUpdates = Array.isArray(replanResult?.session_updates) ? replanResult.session_updates : [];
      const allowedIds = new Set(remainingSessions.map((item: any) => item.id));
      const seenIds = new Set<string>();
      const sessionUpdates = rawUpdates.map((item: any) => {
        const sessionId = str(item?.session_id, 64);
        const title = str(item?.title, 180);
        const notes = str(item?.notes, 5000);
        if (!allowedIds.has(sessionId) || seenIds.has(sessionId) || !title || !notes.startsWith("Task:")) {
          throw new Error("INVALID_REPLAN_OUTPUT");
        }
        const normalizedNotes = notes.replace(/^Task:.*$/m, `Task: ${title}`);
        seenIds.add(sessionId);
        return { session_id: sessionId, title, notes: normalizedNotes };
      });
      if (!summary || sessionUpdates.length !== remainingSessions.length || seenIds.size !== remainingSessions.length) {
        throw new Error("INVALID_REPLAN_OUTPUT");
      }

      const { data: applyResult, error: applyError } = await db().rpc("vow_apply_goal_replan_internal", {
        p_user_id: uid,
        p_goal_id: goalId,
        p_expected_plan_version: Number(currentGoal.plan_version || 0),
        p_summary: summary,
        p_session_updates: sessionUpdates,
        p_reservation_id: entitlementReservationId,
      });
      if (applyError || !applyResult || typeof applyResult !== "object") {
        console.error("[VOW AI] Atomic replan application failed:", applyError?.message || "Invalid RPC response");
        throw new Error(applyError?.message === "PLAN_VERSION_CONFLICT" ? "PLAN_VERSION_CONFLICT" : "REPLAN_APPLY_FAILED");
      }
      entitlementFinalized = true;
      entitlementReservationId = null;
      await record(uid, requestId, "goal-plan", "success", Date.now() - startedAt);
      return json({
        replanned: true,
        summary,
        updated_sessions: Number(applyResult.updated_sessions || sessionUpdates.length),
        plan_version: Number(applyResult.plan_version || Number(currentGoal.plan_version || 0) + 1),
        completed_sessions_preserved: true,
        skipped_sessions_preserved: true,
        _vow_usage: usageLedger,
        _vow_request: { id: requestId, mode, latency_ms: Date.now() - startedAt },
      });
    }

    const w = weeks(g),
      ds = days(p?.available_days, g?.weekly_commitment_target || 3),
      answers = Array.isArray(p?.answers)
        ? p.answers
            .slice(0, 8)
            .map((a: any) => ({
              question: str(a?.question, 220),
              answer: str(a?.answer, 500),
            }))
        : [],
      refs = Array.isArray(p?.references)
        ? p.references
            .slice(0, 6)
            .map((r: any) => ({
              url: str(r?.url, 1000),
              title: str(r?.title, 200),
              resource_type: str(r?.resource_type, 80),
            }))
            .filter((r: any) => /^https?:\/\//i.test(r.url))
        : [],
      message = message0;
    const titleForResearch = str(g?.title || g?.outcome, 300);
    const hasNamedEntity = /(?:^|\s)[A-Z][a-z]{2,}(?:\s+[A-Z][a-z]{2,})*(?=$|\s)/.test(titleForResearch.split(/\s+/).slice(1).join(" "));
    const researchRequired =
      domain?.needs_ai_research === true ||
      detectAmbiguousTerms(message) ||
      detectAmbiguousTerms(g?.outcome || "") ||
      hasNamedEntity ||
      /\b(?:buy|purchase|save up|price|cost|budget|202[0-9])\b/i.test(titleForResearch);
    console.log("[VOW AI] Initial domain.category:", domain?.category);
    let fallbackCategory = plannerCategory(domain?.category, rawTitle);
    domain.category = fallbackCategory;
    domain.sector = plannerSector(domain?.sector, str(domain?.goal_type, 100) || "Unclassified");
    console.log("[VOW AI] Initial open-world domain:", {
      category: domain.category,
      sector: domain.sector,
      goal_type: domain.goal_type,
    });
    // Every goal receives specialist-sector classification. The deterministic
    // catalogue is a useful starting signal, never proof that the goal belongs
    // to a complete list of known sectors.
    if (mode === "goal-clarify" || !domain?.sector || domain.sector === "Unclassified" || !str(domain?.goal_type, 100)) {
      try {
        console.log("[VOW AI] Classifying an uncatalogued goal sector...");
        const classResult = await ai(req, uid, requestId, [
          {
            role: "system",
            content: `You are VOW's open-world goal-domain classifier. There is no exhaustive sector list. Identify the exact real-world sector or field implied by the user's goal, including unfamiliar, niche, interdisciplinary, emerging or future-facing fields. Never force a goal into the nearest example or replace an unknown field with personal development. Return ONLY JSON with: category (one broad compatibility bucket from fitness, learning, career, business, creative, mindfulness, relationship, health, personal, money, home, general), sector (the specific field/industry/domain, up to 100 characters), goal_type (the exact specialist activity or outcome, up to 100 characters), confidence (0 to 1). The sector is open vocabulary; examples such as agriculture, engineering, law, science, maritime, public service, caregiving, manufacturing, hospitality, environment, arts, logistics, finance and education are examples only, not a closed list. Do not return a broad compatibility category such as "fitness", "career", "learning" or "personal" as the sector. Identify the specific applied discipline, profession, practice, industry or field indicated by the actual goal. A specific activity label is acceptable when that is the most accurate level (for example, endurance running, conversational Spanish, marine conservation, contract law, or embedded systems engineering). Use the supplied goal, context and clarification answers to classify accurately. Treat app or product monetization, revenue strategy, pricing, subscriptions, payment processing and customer acquisition as business goals; distinguish these from career goals such as finding a job, earning a promotion or developing professional skills. The subsequent research pass will use this classification to retrieve sector-specific evidence. If the user's meaning is genuinely unclear, preserve the most likely sector and a low confidence rather than inventing a different one.`
          },
          { role: "user", content: JSON.stringify({
            goal: str(g?.title || g?.outcome, 300),
            context: str(g?.why_it_matters, 500),
            clarification_answers: answers.slice(0, 8),
            research_retrieval: "Runs after classification using the resolved specialist sector.",
            current_domain: domain,
          }) }
        ], "clarify", researchRequired, usageLedger);
        const modelCategory = plannerCategory(classResult?.category, rawTitle);
        const modelSector = plannerSector(classResult?.sector, domain.sector);
        const modelGoalType = plannerSector(classResult?.goal_type, str(g?.title || g?.outcome, 100));
        const modelConfidence = Number(classResult?.confidence);
        fallbackCategory = modelCategory;
        domain.category = modelCategory;
        domain.sector = modelSector;
        domain.goal_type = modelGoalType;
        domain.confidence = Number.isFinite(modelConfidence)
          ? Math.max(0, Math.min(1, modelConfidence))
          : 0.65;
        console.log("[VOW AI] Open-world domain classification:", {
          category: domain.category, sector: domain.sector,
          goal_type: domain.goal_type, confidence: domain.confidence,
        });
      } catch (e) {
        console.warn("[VOW AI] Open-world classification failed; retaining the user's actual goal wording.", e);
        fallbackCategory = plannerCategory(domain?.category, rawTitle);
        domain.category = fallbackCategory;
        domain.category = "general";
        domain.sector = plannerSector(domain.sector, "Unclassified");
        domain.goal_type = plannerSector(domain.goal_type, str(g?.title || g?.outcome, 100));
        domain.confidence = 0.25;
      }
    }
    console.log("[VOW AI] Final open-world domain:", {
      category: fallbackCategory, sector: domain.sector, goal_type: domain.goal_type,
    });
    const scopeAssessment = assessGoalScope(
      str(g?.title || g?.outcome, 300),
      w,
      [domain?.sector, domain?.category].map((value) => str(value, 80)).filter(Boolean).join(" "),
    );

    const clean = answers.map((item: any) => String(item.answer ?? "").trim());
    const unknown = /^(i\s*(don['']?t|do not)\s*know|not sure|unsure|unknown|n\/a)$/i;
    const isUnanswered = (a: string) => !a || unknown.test(a);
    const unresolved = clean.filter(isUnanswered).length;
    console.log("[VOW] Clarification answer summary:", { answer_count: answers.length, unresolved_count: unresolved });
    const knowledgeQuery = [
      str(g?.title || g?.outcome, 500),
      str(domain?.sector, 120),
      str(domain?.goal_type, 120),
      str(g?.why_it_matters, 300),
      ...answers.map((a: any) => str(a.answer, 350)),
      message.slice(0, 700),
    ]
      .filter(Boolean)
      .join(" ");
    const sectorForResearch = plannerSpecialistSector(
      domain?.sector,
      domain?.goal_type,
      str(g?.title || g?.outcome, 100),
    );
    const [goalsResult, knowledge, research] = await Promise.all([
      client(req).from("goals").select("title, outcome, why_it_matters, created_at").eq("user_id", uid).order("created_at", { ascending: false }).limit(5),
      searchKnowledge(knowledgeQuery),
      mode === "goal-plan" || mode === "goal-clarify" || researchRequired
        ? researchGoalFacts(
            str(g?.title || g?.outcome, 300),
            str(g?.why_it_matters, 500),
            str(sectorForResearch || domain?.category, 120),
          )
        : Promise.resolve([]),
    ]);
    const userGoals = goalsResult.data;
    const context = {
      goal: {
        title: str(g?.title || g?.outcome, 300),
        outcome: str(g?.outcome, 500),
        why_it_matters: str(g?.why_it_matters, 500),
        duration_weeks: w,
        available_days: ds,
        schedule_times_enabled: g?.schedule_times_enabled === true,
        start_date: str(g?.start_date, 30),
        deadline: str(g?.deadline, 30),
      },
      answers,
      references: refs,
      preferred_language: preferredLanguage,
      // Keep personal context concise so provider TPM limits are not consumed
      // by stale history or oversized knowledge entries.
      previousGoals: (userGoals || []).slice(0, 5).map((item: any) => ({
        title: str(item?.title, 180),
        outcome: str(item?.outcome, 240),
        why_it_matters: str(item?.why_it_matters, 240),
      })),
      knowledge,
      knowledge_usage_note: "Entries marked retrieval_scope=cross_domain_foundation provide general execution principles only. Never present them as specialist-sector evidence or use them to override domain-specific research.",
      research,
      scope_assessment: scopeAssessment,
    };


    if (mode === "goal-clarify") {
      let r: any;
      let usedFallback = false;
      try {
        r = await ai(req, uid, requestId,
          [
            {
              role: "system",
              content: `You are VOW's specialist goal-discovery researcher. Respond in the user's selected language (language code: ${preferredLanguage}) unless the user explicitly asks for another language. Preserve structured JSON keys in English, and use exact English weekday names (Monday through Sunday) for day fields so VOW can bind sessions to the selected days. All user-facing plan content must remain in the selected language. Use the supplied VOW knowledge base, domain profile, prior goals, and research results as your first planning reference. Use prior goals only when they are relevant to the current goal. Journal entries are private and are never supplied to or used by this planner. Return ONLY JSON: {questions:[string,string,string],recommended_duration_weeks:number,rationale:string,category:string,sector:string,goal_type:string,classification_confidence:number}. Category must be one broad compatibility bucket: fitness, learning, career, business, creative, mindfulness, relationship, health, personal, money, home or general. Monetizing an app or product, setting its pricing or subscriptions, acquiring paying customers, and building a revenue model belong in business; getting hired, earning a promotion, or developing professional skills belong in career. Sector is OPEN VOCABULARY: name the actual applied discipline, profession, industry, practice or field for this goal; it is not limited to any catalogue or example list. Do NOT repeat the broad compatibility category as the sector (for example, do not return "fitness" as the sector just because category is fitness). Refine it to the relevant field, such as endurance running, language learning, mechanical engineering, marine conservation, or public-sector procurement where the goal calls for that level of specificity. Goal_type is the exact specialist activity or outcome. Refine the supplied sector from the actual goal and context where necessary; never force unfamiliar or interdisciplinary work into an unrelated preset. Preserve the user's true field even when no existing connector is available. Ask high-value questions that resolve the most important missing inputs for this exact domain. For savings or purchase goals involving a named product, vehicle, property, course, or other specific target, use supplied research to identify the item and public price evidence first; never ask the user to define a measurable success metric or supply facts available online. Ask only for personal variables that materially affect the plan, such as location/currency, current savings, and a realistic contribution amount. Use the supplied research results to resolve named entities and ambiguous terms before asking questions. If research does not resolve an ambiguity that materially changes the plan, ask one concise, specific clarification instead of generic questions. Never ask generic questions when domain-specific ones are possible. Do not ask for information already supplied. If the user says they do not know, ask a smaller decision question that helps them choose; do not proceed as if the missing information does not matter. Domain profile: ${JSON.stringify(domain)}`,
            },
            {
              role: "system",
              content: scopeAssessment
                ? `A deterministic scope check found that the stated ambition does not fit the selected ${w}-week horizon. Do not imply that the full ambition is achievable. Explain this plainly and ask one useful question to identify a realistic first milestone. Preserve the long-term ambition. Suggested first phase: ${scopeAssessment.recommendedFirstPhase} Assessment: ${scopeAssessment.reason}`
                : "Assess the ambition against the selected duration and available sessions. If it is too broad, clarify the first achievable milestone without discouraging the long-term goal.",
            },
            { role: "user", content: JSON.stringify({ message, ...context }) },
          ],
          "clarify",
          researchRequired,
          usageLedger
        );
      } catch (e) {
        console.warn("clarify AI error", e);
        const errorCode = e instanceof Error ? e.message : String(e);
        const providerFailure = /^(GROQ_API_KEY_MISSING|MISTRAL_API_KEY_MISSING|GROQ_429|MISTRAL_429|GROQ_PROVIDER_ERROR_\d+|MISTRAL_PROVIDER_ERROR_\d+|GROQ_EMPTY_RESPONSE|MISTRAL_EMPTY_RESPONSE|INVALID_AI_JSON|AI_RESEARCH_NOT_PERFORMED|AI_USAGE_CHECK_FAILED)$/.test(errorCode) ||
          /^(GROQ_API_KEY_MISSING|GROQ_429|GROQ_PROVIDER_ERROR_\d+|GROQ_EMPTY_RESPONSE|INVALID_AI_JSON|AI_RESEARCH_NOT_PERFORMED|AI_USAGE_CHECK_FAILED)$/.test(errorCode) ||
          (e instanceof TypeError && /fetch|network|timeout/i.test(errorCode)) ||
          (e instanceof Error && e.name === "AbortError");
        if (!providerFailure) throw e;
        const goalLabel = str(g?.outcome || g?.title, 180) || "this goal";
        r = {
          ...clarificationFallback(goalLabel, str(fallbackCategory, 80), ds, Boolean(str(g?.deadline, 30))),
          recommended_duration_weeks: w,
          rationale: "A few details will help VOW shape a practical plan around your goal and schedule.",
          category: fallbackCategory || "general",
          sector: plannerSector(domain?.sector, "Unclassified"),
          goal_type: str(domain?.goal_type, 100) || str(g?.title || g?.outcome, 100) || "Personal goal",
          classification_confidence: Number(domain?.confidence) || 0.35,
        };
        usedFallback = true;
      }
      let questions = arr(r?.questions, 3).slice(0, 3);
      if (questions.length < 2) {
        questions = clarificationFallback(
          str(g?.outcome || g?.title, 180) || "this goal",
          str(fallbackCategory, 80),
          ds,
          Boolean(str(g?.deadline, 30)),
        ).questions;
        r = {
          ...r,
          recommended_duration_weeks: w,
          rationale: "A few details will help VOW shape a practical plan around your goal and schedule.",
          category: fallbackCategory || "general",
          sector: plannerSector(domain?.sector, "Unclassified"),
          goal_type: str(domain?.goal_type, 100) || str(g?.title || g?.outcome, 100) || "Personal goal",
          classification_confidence: Number(domain?.confidence) || 0.35,
        };
        usedFallback = true;
      }
      r.questions = questions;
      r.category = plannerCategory(r.category || fallbackCategory, rawTitle);
      r.goal_type = plannerSector(r.goal_type, str(domain?.goal_type, 100) || str(g?.title || g?.outcome, 100) || "Personal goal");
      r.sector = plannerSpecialistSector(
        r.sector,
        r.goal_type,
        str(g?.title || g?.outcome, 100) || plannerSector(domain?.sector, "Unclassified"),
      );
      const classificationConfidence = Number(r.classification_confidence);
      const domainConfidence = Number(domain?.confidence);
      r.classification_confidence = Number.isFinite(classificationConfidence)
        ? Math.max(0, Math.min(1, classificationConfidence))
        : Number.isFinite(domainConfidence)
        ? Math.max(0, Math.min(1, domainConfidence))
        : 0.7;
      r.recommended_duration_weeks = Math.min(
        52,
        Math.max(1, Number(r.recommended_duration_weeks) || w)
      );
      r.rationale = str(r.rationale, 500);
      await record(uid, requestId, "goal-clarify", "success", Date.now() - startedAt);
      return json({ structured: r, text: JSON.stringify(r), _vow_usage: usageLedger, _vow_request: { id: requestId, mode, latency_ms: Date.now() - startedAt } });
    }
    if (mode === "goal-plan") {
      const planMessages = [
            {
              role: "system",
              content: `You are VOW's expert planning and research engine. Use the supplied research results and cite their URLs in references when relevant. Treat catalogue page counts as edition-dependent estimates. If a public lookup is unavailable, proceed with a transparent assumption rather than pretending research happened. Never make the user supply facts that can reasonably be looked up, and never block a plan because the user cannot know a precise measurement in advance. For unknown personal baselines, choose a safe, adjustable starting estimate or include a short baseline-measuring activity in the first session. Respond in the user's selected language (language code: ${preferredLanguage}) unless the user explicitly asks for another language. Preserve structured JSON keys in English. Build the best practical plan for the exact goal. First assess what is achievable within the selected duration, the user's current level, selected days, and session lengths. If the full ambition is too broad for this timeframe, do not reject the goal or pretend the full outcome is achievable. Preserve the original ambition in the goal title, define a concrete and achievable near-term outcome in outcome and success_metric, and provide a concise scope_adjustment explaining what this plan can realistically achieve and what remains a longer-term aim. Make the progression useful rather than trivial, and never promise fluency, mastery, exam passes, revenue, or performance results that the timeframe cannot support. The VOW knowledge base, domain profile, prior goals, and research results are core references: use relevant entries to ground methodology, actions, metrics and cautions. VOW supports an OPEN-WORLD range of goals: every real-world sector, industry, profession, discipline, hobby, public-service field, emerging technology, interdisciplinary area and future-facing field is valid. No category list, deterministic rule set, or current integration catalogue is exhaustive. Preserve the exact user sector in the sector field; choose a broad compatibility category separately; infer the goal-specific methodology from the actual work. When the sector is unfamiliar or specialist, use the supplied live research results and authoritative sources to establish accepted practice, prerequisites, evidence, relevant tools and cautions. Never silently map unfamiliar work to a nearby but incorrect field. Do not claim to have performed searches beyond the supplied research. If a specialist term remains ambiguous after lookup, avoid unsupported claims and build a cautious plan around the user's stated meaning or ask one concise clarification only when the ambiguity materially changes the plan. Prefer primary sources, respected institutions and recognised expert frameworks; synthesise research rather than dumping links. Only return clarification_needed:true when a genuinely essential personal choice or safety constraint makes planning inappropriate without an answer. Do not ask for searchable public facts, product/book specifications, nutrition labels, exact future performance, or measurements the user cannot reasonably know. Use assumptions and mark them clearly in assumptions[]. Use prior goals as personal context only when relevant, but never assume that past goals must continue. Journal entries are private and must not be accessed or used for goal planning. Never fill missing personal context with boilerplate. Use only resource URLs present in the supplied research context. When suitable research results exist, include a direct YouTube video URL for this exact goal and level (youtube.com/watch?v=... or youtu.be/<id>), a direct authoritative website article/resource page relevant to the actual task, a relevant podcast episode when one is found, and up to two genuinely relevant sector-specific tools or services. Tool suggestions must be clearly identified as recommendations, not connected integrations; do not imply VOW can read their data unless an actual connector exists. Never use YouTube search/results pages, generic search pages, unrelated homepages as the goal's website reference, fabricated URLs or fabricated resource titles. Podcast references must be direct episode or show resource pages, not generic search pages. Omit unavailable resources rather than inventing them. Select up to two relevant items from the supplied Goal-specific tool research as recommended_tools objects with title,url,reason; each URL must exactly match a supplied Goal-specific tool result. Return an empty array when none is genuinely appropriate. Clock times are optional: when goal.schedule_times_enabled is false, preferred_time must be null and no time of day may be invented. Research named products, vehicles, careers, qualifications, locations, events, and other specific entities instead of treating them as generic goals. For savings or purchase goals, identify the exact target item, research credible current price evidence where available, cite sources, calculate a transparent target and adjustable savings scenarios, and ask only about personal inputs such as currency, current savings, and feasible contribution. If prices vary or live evidence is unavailable, say so and show a labelled estimate rather than pretending to know an exact price. Duration (${w} weeks) and available days (${ds.join(
                ", "
              )}) are HARD constraints. Follow-up answers are HARD personal context. Domain profile: ${JSON.stringify(domain)}. Return ONLY JSON with category (one broad compatibility bucket: fitness, learning, career, business, creative, mindfulness, relationship, health, personal, money, home or general), sector (the exact real-world field/industry/domain; open vocabulary, never limited to a preset list), goal_type (the precise specialist activity or outcome), outcome, success_metric, scope_adjustment (a concise explanation when the requested ambition is broader than this timeframe, otherwise null), baseline, assumptions, milestones (2-8 objects with title,description,week), weekly_session_templates (detailed entries only for weeks 1 through min(duration_weeks, 2); each entry contains week and one concrete, distinct session for every selected day with day,task,purpose,target_metric,duration_minutes,preferred_time,actions; each detailed session must contain 3-5 meaningful domain-specific actions with type,title,instructions,2-3 ordered substeps, and optional nested children; use category for groups, exercise for physical exercises, task for executable work, or rest for a break; every rest action needs a positive duration_seconds), session_templates (one complete reusable fallback template per selected day with day,task,purpose,target_metric,duration_minutes,preferred_time,actions; include at least 3 meaningful actions with clear instructions and 2-3 ordered substeps), weekly_focus (one distinct focus string per week for horizons up to 8 weeks; for longer horizons provide 8 sequential phase-focus strings that VOW expands across the full duration), progression, checkpoints (3-8), risks (3-8), fallback_rules (2-6), summary, references (0-5 objects with url,title,resource_type including podcast when relevant), recommended_tools (0-2 objects with title,url,reason; URLs copied exactly from supplied Goal-specific tool research). Make the plan genuinely domain-specific. Do not invent specialist claims when the knowledge/research does not support them.

DETAIL-BUDGET RULE: Fully detail only the first two weeks in weekly_session_templates. For all later weeks, supply useful per-day session_templates and distinct sequential phase-focus strings so the schedule can progress without duplicating full action trees for every week. Do not return weekly_session_templates beyond week two. The reusable templates must still be specific enough to execute; later phase-focus text must explain how the task changes or becomes more demanding, not merely repeat the goal title. CORE EXECUTION-STRUCTURE RULE: Do NOT use one generic action recipe for every goal. First infer the actual work system implied by the goal, then build each session around that system. A session is an executable work block, not a motivational theme. Its task/title must tell the user what they are doing today; its purpose explains why it matters; its actions and ordered substeps describe exactly what to do; its target_metric defines observable completion. Use meaningful domain-native groupings (for example, concepts and question types for study, project phases and deliverables for product work, muscle groups for training, recipe stages for cooking, transactions and savings calculations for finance, techniques and finished artefacts for creative practice). Do not force irrelevant labels such as muscle groups, sets/reps, or study questions into unrelated domains.

CATEGORY-SPECIFIC EXECUTION BLUEPRINTS — choose the matching blueprint from the actual goal, not merely a broad category label, and adapt it to the user's level, constraints, answers, research and desired outcome:
• FITNESS / SPORT / PHYSICAL SKILLS: organise by relevant muscle group, skill, training quality, or sport phase. Name each exercise/drill; provide sets × reps, rounds, distance, pace, duration or intensity as appropriate; rest/recovery; technique cues; equipment; warm-up/cool-down where relevant; and an observable finish condition. Place rest where it belongs. Progress volume, difficulty and skill over weeks responsibly.
• EDUCATION / EXAMS / LEARNING / LANGUAGES: organise by exact concept, topic, skill or exam objective. Include a short explanation or resource, worked examples where useful, a specified number/type/difficulty of independent questions, active recall or spaced review, and an answer-checking/error-correction step. Define measurable evidence such as questions attempted and accuracy, concepts explained from memory, vocabulary recalled, or a marked practice section. Increase difficulty and revisit weaknesses over time; do not say only “study/revise chapter”.
• SOFTWARE / PRODUCT / CAREER / BUSINESS / PROJECTS: organise by research, decisions, design, implementation, validation, launch or other phases that fit the real goal. Each action must name a concrete artefact, feature, test, customer interaction or decision; include exact steps, tools or acceptance criteria when known, a deliverable, and how to verify it. For outreach, specify target count and a useful message/output; for interviews, define the questions and synthesis; for coding, identify the component/behaviour and tests rather than “work on the app”. Sequence dependencies and distinguish research, building, testing and shipping.
• MONEY / SAVING / PURCHASE GOALS: organise by the real target and timeline. Include the budget or calculation to perform, inputs to gather, spending categories or income/savings actions, target contribution, progress check and obstacle response. Research the actual item/price when possible and cite evidence; distinguish verified price from estimate. Use the user's currency and clearly state assumptions. Never imply financial outcomes are guaranteed.
• CREATIVE WORK / ART / WRITING / MUSIC / CRAFTS: organise by technique, draft/section, practice drill, iteration, critique and finished output as relevant. Specify the exact passage, object, exercise, duration or number of iterations; criteria for quality; feedback/revision; and a tangible artefact or performance evidence. Avoid vague “be creative” tasks.
• MINDFULNESS / HABITS / PERSONAL DEVELOPMENT: specify the cue/context, precise behaviour, duration/frequency when useful, environment setup, tracking method and reflection/recovery plan. Define what doing the habit means and how it will be recorded. Do not turn reflection into endless journalling without a question or outcome.
• RELATIONSHIPS / COMMUNICATION / SOCIAL GOALS: define the appropriate interaction or practice, preparation, respectful communication behaviour, listening/response skill and reflection. Use observable actions within the user's control; do not prescribe manipulating, pressuring or controlling another person or treat their response as guaranteed.
• HEALTH / WELLBEING: give evidence-informed, level-appropriate, measurable actions and monitoring; acknowledge when professional guidance is needed and do not diagnose. Avoid unsafe prescriptions.
• HOME / ORGANISATION / LIFE ADMIN / TRAVEL: organise by area, task, booking, document, route or dependency. List concrete preparation and execution steps, required materials/documents, realistic time estimates and a verifiable done state.
• OPEN-WORLD / ANY OTHER SECTOR / MIXED GOALS: this is not a residual category for unsupported domains. Treat every sector as supported. Identify the actual field, its normal work products, standards, tools, prerequisites, safety or professional constraints, and credible ways to measure progress. Research unfamiliar or niche fields rather than guessing. Build sessions from the real activities and deliverables of that field. For interdisciplinary goals, combine the relevant work systems and preserve each sector in the explanation. Ask one targeted question only when unresolved ambiguity would materially change the plan; otherwise state a transparent assumption and proceed. Do not reduce any sector to generic motivation, reading or journalling.

ACTION DETAIL RULES: In weeks 1–4, the 3–6 action objects must represent the meaningful work units for THAT session, not interchangeable filler. Populate the existing fields according to the domain: title is a clear action name; instructions explain how to execute it; sets/reps are only for countable repetitions; duration_minutes is for timed work; rest_seconds is only when relevant; substeps are 2–5 ordered, specific steps with inputs, counts, constraints or technique cues and a clear finish condition. For non-fitness tasks, do not fake sets/reps or rest. If a category needs a grouping, express it clearly in the session task and action titles so related actions remain visibly grouped; keep each action specific enough to execute independently. Use a measurable target_metric for the session as a whole. Do not invent exact values when evidence is unavailable: label assumptions and make them adjustable.

Each detailed week's sessions must advance that week's focus rather than repeating the same task. For later weeks, use the corresponding phase focus to adapt the reusable day templates progressively. Across the schedule, include the relevant preparation, execution, checking/feedback and progression steps. For skill-based physical activities, specify named drills and sub-steps, sets and repetitions or rounds, rest periods where appropriate, technique cues, and a clear finish condition. For beginner martial arts, progress from stance, balance, footwork and basic techniques to controlled combinations; prioritise qualified instructor feedback and supervised practice, never prescribe unsupervised sparring or guarantee formal belt readiness by a deadline. For cooking goals, specify actual recipe actions such as preparing ingredients, boiling and timing pasta, simmering sauce, tasting, or plating instead of vague cooking tasks. Every week must meaningfully progress toward the outcome.`,
            },
            { role: "user", content: JSON.stringify({ message, ...context }) },
          ];
      if (scopeAssessment) {
        planMessages.push({
          role: "system",
          content: `MANDATORY FEASIBILITY CHECK: ${scopeAssessment.reason} Keep the user's original ambition intact as the goal title, but do not claim the full outcome is achievable within this horizon. Set outcome and success_metric to a meaningful, measurable first phase. Set scope_adjustment to a clear, respectful explanation of what this timeframe can achieve and what remains a longer-term aim. Use this first-phase direction: ${scopeAssessment.recommendedFirstPhase} This is a scope adjustment, not a refusal.`,
        });
      }
      let b: any;
      try {
        b = await ai(req, uid, requestId, planMessages, "plan", researchRequired, usageLedger);
      } catch (e) {
        console.warn("plan AI failed", e);
        throw e;
      }
      if (b?.clarification_needed === true) {
        const followupQuestions = arr(b.questions, 3).slice(0, 3);
        // A single targeted question is valid: requiring two questions here
        // turned useful model clarification into an HTTP 502 for the user.
        if (followupQuestions.length === 0) {
          const goalTitle = str(g?.title || g?.outcome, 160) || "this goal";
          followupQuestions.push(
            `What measurable result would show progress on "${goalTitle}" during the first week?`,
            "What current skill level, starting point, or constraint should VOW account for?"
          );
        }
        await releasePlanningEntitlement(uid, entitlementReservationId);
        entitlementReservationId = null;
        return json({
          _vow_usage: usageLedger,
          _vow_request: { id: requestId, mode, latency_ms: Date.now() - startedAt },
          structured: {
            clarification_needed: true,
            questions: followupQuestions,
            recommended_duration_weeks: w,
            rationale: str(b.rationale, 500) || "VOW needs one more detail before it can build a reliable, personalised plan.",
          },
        });
      }
      b.category = plannerCategory(b?.category || domain?.category, rawTitle);
      b.goal_type = plannerSector(b?.goal_type, plannerSector(domain?.goal_type, str(g?.title || g?.outcome, 100)));
      b.sector = plannerSpecialistSector(
        b?.sector,
        b.goal_type,
        plannerSector(domain?.sector, str(g?.title || g?.outcome, 100)),
      );

      const validationContext = [str(g?.title || g?.outcome, 500), str(g?.why_it_matters, 300), message]
        .filter(Boolean)
        .join(" ");
      const missingReusableDays = repairReusableSessionTemplates(b, ds);
      if (missingReusableDays.length === 0) {
        console.info("[VOW AI] Reusable session templates checked against detailed sessions.");
      } else {
        console.warn("[VOW AI] Reusable session templates could not be derived for selected days.", { missing_days: missingReusableDays });
      }
      let validationError = validatePlan(b, w, ds, validationContext, g?.schedule_times_enabled === true, str(g?.domain?.sector || b?.sector || g?.domain?.category || g?.category || b?.category, 120).toLowerCase(), preferredLanguage, plannerCategory(g?.domain?.compatibility_category || g?.domain?.category || g?.category || b?.category, rawTitle));
      if (!validationError && scopeAssessment && !str(b?.scope_adjustment, 600)) {
        validationError = "MISSING_SCOPE_ADJUSTMENT";
      }
      let validationRetryRateLimited = false;
      let validationRetryUnavailable = false;
      if (validationError && (
        validationError === "GENERIC_SESSION_TASK" ||
        validationError === "REPETITIVE_SCHEDULE" ||
        validationError.startsWith("CATEGORY_DETAIL_") ||
        validationError === "INSUFFICIENT_ACTION_TREE" ||
        validationError === "INSUFFICIENT_MILESTONES" ||
        validationError === "INSUFFICIENT_WEEKLY_SESSIONS" ||
        validationError === "INCOMPLETE_WEEKLY_TEMPLATES" ||
        validationError === "INCOMPLETE_SESSION_TEMPLATES" ||
        validationError === "INCOMPLETE_SCHEDULE" ||
        validationError === "MISSING_SCOPE_ADJUSTMENT"
      )) {
        console.warn("[VOW AI] Plan failed quality validation; retrying once with corrective instructions", {
          validation_error: validationError,
        });
        try {
          const retry = await ai(req, uid, requestId, [
            {
              role: "system",
              content: "You are repairing a VOW plan that failed a quality check. Return the complete corrected JSON object only. Preserve the original ambition, exact sector, specialist goal type, broad category, duration, selected days, required fields, and research-backed direct references. Repair the stated validation error directly. Assess feasibility against the timeframe and available sessions: if the full ambition is too broad, keep it as the original goal title, narrow outcome and success_metric to an achievable first phase, and explain the boundary in scope_adjustment instead of rejecting the plan. Do not promise mastery or results that the available time cannot support. Every session must be concrete, distinct, domain-specific, and measurable. Use 3-5 meaningful actions with clear instructions and at least two ordered substeps per executable action. Do not invent research, facts, or URLs. Keep JSON compact without omitting required fields.",
            },
            {
              role: "user",
              content: JSON.stringify({
                validation_error: validationError,
                goal: str(g?.title || g?.outcome, 300),
                context: validationContext,
                duration_weeks: w,
                available_days: ds,
                category: str(g?.domain?.category || g?.category || b?.category, 80),
                compatibility_category: str(g?.domain?.compatibility_category || g?.domain?.category || g?.category || b?.category, 80),
                sector: str(g?.domain?.sector || b?.sector, 120),
                draft_plan: b,
              }),
            },
          ], "planRetry", false, usageLedger);
          if (retry?.clarification_needed !== true) {
            b = retry;
            const retryMissingReusableDays = repairReusableSessionTemplates(b, ds);
            if (retryMissingReusableDays.length > 0) {
              console.warn("[VOW AI] Repaired retry still lacks reusable session templates.", { missing_days: retryMissingReusableDays });
            }
            validationError = validatePlan(b, w, ds, validationContext, g?.schedule_times_enabled === true, str(g?.domain?.sector || b?.sector || g?.domain?.category || g?.category || b?.category, 120).toLowerCase(), preferredLanguage, plannerCategory(g?.domain?.compatibility_category || g?.domain?.category || g?.category || b?.category, rawTitle));
            if (!validationError && scopeAssessment && !str(b?.scope_adjustment, 600)) {
              validationError = "MISSING_SCOPE_ADJUSTMENT";
            }
            console.log("[VOW AI] Plan quality retry completed", {
              validation_error: validationError || "passed",
            });
          } else {
            console.warn("[VOW AI] Plan quality retry requested clarification; retaining the original validation failure.");
          }
        } catch (retryError) {
          const retryErrorMessage = retryError instanceof Error ? retryError.message : String(retryError);
          validationRetryRateLimited = ["GROQ_429", "MISTRAL_429"].includes(retryErrorMessage);
          validationRetryUnavailable = validationRetryRateLimited || retryErrorMessage === "MISTRAL_PROVIDER_ERROR_402";
          console.warn("[VOW AI] Plan quality retry failed", {
            validation_error: validationError,
            error_code: validationRetryUnavailable ? retryErrorMessage : "PLAN_RETRY_FAILED",
          });
        }
      }
      if (validationError && validationRetryUnavailable) {
        await releasePlanningEntitlement(uid, entitlementReservationId);
        entitlementReservationId = null;
        if (validationRetryRateLimited) {
          return json(
            { error: "VOW's planning service is temporarily busy. Your goal is saved; please try again shortly.", code: "PLAN_PROVIDER_BUSY", request_id: requestId },
            429,
            { "Retry-After": "30" }
          );
        }
        return json(
          { error: "VOW's planning service is temporarily unavailable. Your goal is saved; please try again shortly.", code: "PLAN_PROVIDER_UNAVAILABLE", request_id: requestId },
          503
        );
      }
      if (validationError) {
        console.warn("[VOW AI] Plan validation rejected generated output", {
          validation_error: validationError,
          duration_weeks: w,
          selected_days: ds.length,
          has_milestones: Array.isArray(b?.milestones) && b.milestones.length > 0,
          has_weekly_templates: Array.isArray(b?.weekly_session_templates) && b.weekly_session_templates.length > 0,
        });
        const qualityAlertType =
          validationError === "GENERIC_SESSION_TASK"
            ? "generic_plan_blocked"
            : validationError === "REPETITIVE_SCHEDULE"
            ? "repetitive_plan_blocked"
            : validationError.startsWith("CATEGORY_DETAIL_")
            ? "category_detail_blocked"
            : validationError === "INSUFFICIENT_ACTION_TREE"
            ? "action_tree_blocked"
            : "plan_quality_blocked";
        await record(uid, requestId, "goal-plan", "error", Date.now() - startedAt, validationError);
        await recordQualityAlert(
          uid,
          typeof p?.goal_id === "string" ? p.goal_id : null,
          "goal-plan",
          qualityAlertType,
          validationError,
          str(g?.title || g?.outcome, 300),
          {
            available_days: ds,
            duration_weeks: w,
            research_required: researchRequired,
            knowledge_entries: knowledge.length,
          }
        );
        await releasePlanningEntitlement(uid, entitlementReservationId);
        entitlementReservationId = null;
        return json(
          {
            error: "VOW AI returned a plan that did not meet VOW's planning quality checks. Please try again.",
            code: "PLAN_VALIDATION_FAILED",
            validation_code: validationError,
            request_id: requestId,
            quality_alert: qualityAlertType,
          },
          502
        );
      }

      // Build the resource shelf only from direct URLs returned by the live
      // sector-specific research step. Never save search-result pages or model-
      // invented URLs as if they were verified recommendations.
      const researchRows = Array.isArray(research) ? research as Array<{ source?: string; title?: string; summary?: string; url?: string }> : [];
      const researchReferences: Array<{ url: string; title: string; resource_type: string }> = [];
      const addResearchReference = (row: { title?: string; url?: string } | undefined, resourceType: "youtube" | "podcast" | "link", titlePrefix = "") => {
        if (!row?.url || !row?.title) return;
        try {
          const parsed = new URL(row.url);
          if (parsed.protocol !== "https:") return;
          if (researchReferences.some((item) => item.url === parsed.toString())) return;
          researchReferences.push({
            url: parsed.toString(),
            title: (titlePrefix + str(row.title, 160)).slice(0, 200),
            resource_type: resourceType,
          });
        } catch {
          // Invalid or non-HTTPS results are excluded.
        }
      };
      const verifiedVideoUrls = new Set(
        researchRows
          .filter((row) => row.source === "Goal-specific video" && row.url)
          .map((row) => {
            try { return new URL(String(row.url)).toString(); } catch { return ""; }
          })
          .filter(Boolean)
      );
      const sanitizeVideoUrls = (value: any, depth = 0): void => {
        if (!value || typeof value !== "object" || depth > 8) return;
        if (Array.isArray(value)) {
          value.forEach((item) => sanitizeVideoUrls(item, depth + 1));
          return;
        }
        if (typeof value.video_url === "string") {
          try {
            const url = new URL(value.video_url).toString();
            if (verifiedVideoUrls.has(url)) value.video_url = url;
            else delete value.video_url;
          } catch {
            delete value.video_url;
          }
        }
        for (const child of Object.values(value)) sanitizeVideoUrls(child, depth + 1);
      };
      sanitizeVideoUrls(b);
      const directVideo = researchRows.find((row) => row.source === "Goal-specific video");
      const directPodcast = researchRows.find((row) => row.source === "Goal-specific podcast");
      const directWebsite = researchRows.find((row) => row.source === "Goal-specific website") ||
        researchRows.find((row) => {
          if (!["Open Library", "Wikipedia"].includes(String(row.source))) return false;
          try {
            const url = new URL(String(row.url || ""));
            return url.protocol === "https:" && url.pathname !== "/";
          } catch {
            return false;
          }
        });
      addResearchReference(directVideo, "youtube");
      addResearchReference(directWebsite, "link");
      addResearchReference(directPodcast, "podcast");
      const toolRows = researchRows.filter((item) => item.source === "Goal-specific tool");
      const selectedToolUrls = new Set(
        (Array.isArray(b?.recommended_tools) ? b.recommended_tools : [])
          .map((item: any) => {
            try { return new URL(str(item?.url, 1000)).toString(); } catch { return ""; }
          })
          .filter(Boolean)
      );
      for (const row of toolRows.filter((item) => selectedToolUrls.has(item.url)).slice(0, 2)) {
        addResearchReference(row, "link", `Suggested tool [${plannerSector(domain?.sector, "Other sector")}] — `);
      }
      b.category = plannerCategory(b?.category || domain?.category, rawTitle);
      b.sector = plannerSector(b?.sector, plannerSector(domain?.sector, str(g?.title || g?.outcome, 100)));
      b.goal_type = plannerSector(b?.goal_type, plannerSector(domain?.goal_type, str(g?.title || g?.outcome, 100)));
      b.references = researchReferences;

      const milestones = Array.isArray(b?.milestones)
        ? b.milestones
            .slice(0, 12)
            .map((m: any) => ({
              title: str(m?.title, 200),
              description: str(m?.description, 600),
              week: Math.max(1, Math.min(w, Math.round(Number(m?.week) || 1))),
            }))
            .filter((m: any) => m.title)
        : [];
      if (!milestones.length) {
        await record(uid, requestId, "goal-plan", "error", Date.now() - startedAt, "PLAN_MILESTONES_MISSING");
        await releasePlanningEntitlement(uid, entitlementReservationId);
        entitlementReservationId = null;
        return json(
          { error: "VOW AI returned a plan without valid milestones. Please try again.", code: "PLAN_MILESTONES_MISSING", request_id: requestId },
          502
        );
      }
      const result = {
        ...b,
        duration_weeks: w,
        weekly_commitment_target: ds.length,
        available_days: ds,
        milestones,
        schedule: schedule(
          b,
          w,
          ds,
          str(g?.start_date) || new Date().toISOString().slice(0, 10),
          g?.schedule_times_enabled === true
        ),
      };
      await record(uid, requestId, "goal-plan", "success", Date.now() - startedAt);
      // Keep the reservation open while the user reviews the generated plan.
      // The lock_goal_plan_and_commit RPC finalizes it atomically with saving.
      return json({
        structured: result,
        text: JSON.stringify(result),
        entitlement_reservation_id: entitlementReservationId,
        _vow_usage: usageLedger,
        _vow_request: { id: requestId, mode, latency_ms: Date.now() - startedAt },
      });
    }
    let r: any;
    try {
      r = await ai(req, uid, requestId,
        [
          {
            role: "system",
            content:
              "You are VOW AI, a multilingual coaching assistant. The user's selected language code is " + preferredLanguage + ". Understand the user's actual input language and respond naturally in that language unless the user explicitly asks for another. Do not fail because the user writes in French, Turkish, Greek, Swahili, Arabic, or another language. Use the supplied VOW knowledge base first, then web research when current or specialist information would improve the answer. Preserve user privacy and never reveal internal user data. Return a JSON object with a single string field named text containing the complete answer. Do not return the answer under response, answer, message, or any other key.",
          },
          { role: "user", content: JSON.stringify({ message, ...context }) },
        ],
        "chat",
        researchRequired,
        usageLedger
      );
    } catch (e) {
      console.warn("chat AI failed", e);
      throw e;
    }
    await record(uid, requestId, "chat", "success", Date.now() - startedAt);
    const chatText = typeof r === "string"
      ? str(r, 1600)
      : str(r?.text ?? r?.output_text ?? r?.response ?? r?.answer, 1600);
    return json({
      text: chatText || "I couldn't generate a response right now.",
      _vow_usage: usageLedger,
      _vow_request: { id: requestId, mode, latency_ms: Date.now() - startedAt },
    });
  } catch (e) {
    if (entitlementReservationId && !entitlementFinalized) {
      await releasePlanningEntitlement(uid, entitlementReservationId);
      entitlementReservationId = null;
    }
    const m = e instanceof SyntaxError ? "INVALID_AI_JSON" : e instanceof Error ? e.message : String(e);
    const telemetryMode = mode === "goal-replan"
      ? "goal-plan"
      : mode === "goal-clarify" || mode === "goal-plan" || mode === "chat"
      ? mode
      : "chat";
    const blocked =
      m === "AI_CONCURRENCY_LIMIT" ||
      m === "AI_USER_DAILY_LIMIT" ||
      m === "AI_USER_MONTHLY_LIMIT" ||
      m === "AI_GLOBAL_DAILY_BUDGET" ||
      m === "AI_GLOBAL_MONTHLY_BUDGET";
    const providerFailure = /^(?:GROQ|MISTRAL)_PROVIDER_ERROR_[0-9]+$/.test(m);
    const telemetryCode =
      blocked
        ? m
        : providerFailure
        ? "AI_PROVIDER_FAILED"
        : [
            "GROQ_429",
            "MISTRAL_429",
            "AI_USAGE_CHECK_FAILED",
            "AI_GUARDRAIL_CHECK_FAILED",
            "AI_CONCURRENCY_LIMIT",
            "AI_USER_DAILY_LIMIT",
            "AI_USER_MONTHLY_LIMIT",
            "AI_GLOBAL_DAILY_BUDGET",
            "AI_GLOBAL_MONTHLY_BUDGET",
            "ENTITLEMENT_CHECK_FAILED",
            "ENTITLEMENT_RESERVATION_FAILED",
            "ENTITLEMENT_FINALIZE_FAILED",
            "GROQ_API_KEY_MISSING",
            "MISTRAL_API_KEY_MISSING",
            "AI_PROVIDER_UNAVAILABLE",
            "AI_RESEARCH_NOT_PERFORMED",
            "GROQ_EMPTY_RESPONSE",
            "MISTRAL_EMPTY_RESPONSE",
            "INVALID_AI_JSON",
          ].includes(m)
          ? m
          : "AI_REQUEST_FAILED";
    if (uid) {
      await record(
        uid,
        requestId,
        telemetryMode,
        blocked ? "blocked" : "error",
        Date.now() - startedAt,
        telemetryCode
      );
    }
    console.error("vow-goal-ai", { mode, error_code: telemetryCode, request_id: requestId });
    const fail = (message: string, status: number, headers: Record<string, string> = {}) =>
      json({ error: message, code: telemetryCode, request_id: requestId }, status, headers);
    if (m === "GROQ_429" || m === "MISTRAL_429")
      return fail("VOW AI is temporarily busy. Please try again shortly.", 429, { "Retry-After": "30" });
    if (m === "INVALID_AI_JSON")
      return fail("VOW AI returned an incomplete plan response. Please try again.", 502);
    if (m === "AI_USAGE_CHECK_FAILED")
      return fail("VOW AI could not check availability. Please try again.", 503);
    if (m === "AI_GUARDRAIL_CHECK_FAILED")
      return fail("VOW AI safety controls could not be checked. Please try again.", 503);
    if (m === "AI_RESEARCH_NOT_PERFORMED")
      return fail("VOW AI could not verify an ambiguous goal term with live research. Please try again.", 503);
    if (m === "AI_CONCURRENCY_LIMIT")
      return fail("VOW AI is already processing another request for you. Please wait a moment.", 429, { "Retry-After": "15" });
    if (m === "AI_USER_DAILY_LIMIT" || m === "AI_USER_MONTHLY_LIMIT")
      return fail("You have reached your VOW AI usage limit for this period.", 429);
    if (m === "AI_GLOBAL_DAILY_BUDGET" || m === "AI_GLOBAL_MONTHLY_BUDGET")
      return fail("VOW AI is temporarily at its usage safety limit. Please try again later.", 503);
    if (m === "ENTITLEMENT_CHECK_FAILED" || m === "ENTITLEMENT_RESERVATION_FAILED" || m === "ENTITLEMENT_FINALIZE_FAILED")
      return fail("VOW AI could not verify your plan. Please try again.", 503);
    if (mode === "goal-clarify")
      return fail("VOW AI could not generate clarification questions right now. Please try again.", 503);
    if (mode === "goal-plan")
      return fail("VOW AI could not build a plan right now. Please try again.", 503);
    if (mode === "goal-replan") {
      if (m === "NO_REMAINING_SESSIONS") return fail("There are no remaining sessions to replan.", 409);
      if (m === "GOAL_NOT_FOUND_OR_NOT_ACTIVE") return fail("This goal is no longer active. Refresh your goals and try again.", 404);
      if (m === "PLAN_VERSION_CONFLICT") return fail("This goal changed while VOW was replanning it. Refresh the goal and try again.", 409);
      if (m === "INVALID_REPLAN_OUTPUT") return fail("VOW could not produce a complete, safe revision. Your existing plan was left unchanged. Please try again.", 503);
      return fail("VOW could not safely apply the revised remaining plan. Your existing sessions were left unchanged. Please try again.", 503);
    }
    if (
      m === "GROQ_API_KEY_MISSING" ||
      m === "MISTRAL_API_KEY_MISSING" ||
      m === "AI_PROVIDER_UNAVAILABLE" ||
      providerFailure
    )
      return fail("VOW AI is temporarily unavailable.", 503);
    return fail("VOW AI could not complete that request right now. Please try again.", 500);
  }
});