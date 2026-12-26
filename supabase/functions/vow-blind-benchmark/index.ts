import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { hasServiceRoleAuthorization, parseBenchmarkRequest } from "./requestGuard.ts";

type BenchmarkPlan = {
  milestones?: unknown[];
  sessions?: unknown[];
  schedule?: unknown[];
  [key: string]: unknown;
};

const MAX_BODY_BYTES = 8 * 1024;
const response = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.method !== "POST") return response({ error: "POST required" }, 405);

  // The gateway verifies the JWT signature (verify_jwt=true); this endpoint
  // additionally requires the service_role claim to prevent user-triggered spend.
  if (!hasServiceRoleAuthorization(req.headers.get("authorization"))) {
    return response({ error: "Service authorization required" }, 403);
  }

  const contentLength = Number(req.headers.get("content-length") || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return response({ error: "Request body too large" }, 413);
  }

  let rawBody: string;
  try {
    rawBody = await req.text();
  } catch {
    return response({ error: "Could not read request body" }, 400);
  }
  if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
    return response({ error: "Request body too large" }, 413);
  }

  let decoded: unknown;
  try {
    decoded = JSON.parse(rawBody);
  } catch {
    return response({ error: "Invalid JSON body" }, 400);
  }
  const body = parseBenchmarkRequest(decoded);
  if (!body) return response({ error: "Invalid benchmark request" }, 400);

  const started = Date.now();
  const runId = body.run_id ?? crypto.randomUUID();
  const groqKey = Deno.env.get("GROQ_API_KEY");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!groqKey || !supabaseUrl || !serviceKey) {
    return response({ error: "Benchmark configuration missing" }, 500);
  }

  let status = "failed";
  let qualityCode = "MODEL_ERROR";
  let output: unknown = null;
  let errorCode: string | null = null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 35000);
    let groqResponse: Response;
    try {
      groqResponse = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        signal: controller.signal,
        headers: {
          authorization: `Bearer ${groqKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: "openai/gpt-oss-20b",
          reasoning_effort: "low",
          temperature: 0.4,
          max_tokens: 2500,
          messages: [
            {
              role: "system",
              content:
                "Create a practical two-week goal-plan shape diagnostic. Return JSON with goal, summary, milestones, focus_areas, sessions, and schedule. Use concrete measurable actions. Avoid generic filler and repetitive daily tasks. This diagnostic is not VOW's complete goal-generation or research pipeline.",
            },
            {
              role: "user",
              content: `Goal category: ${body.goal_category}\nGoal: ${body.goal_text}`,
            },
          ],
          response_format: { type: "json_object" },
        }),
      });
    } finally {
      clearTimeout(timer);
    }

    if (!groqResponse.ok) {
      errorCode = `GROQ_HTTP_${groqResponse.status}`;
      throw new Error(errorCode);
    }

    const raw = await groqResponse.json();
    const content = raw?.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content) throw new Error("EMPTY_MODEL_OUTPUT");

    let plan: BenchmarkPlan;
    try {
      const parsed: unknown = JSON.parse(content);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("INVALID_JSON");
      }
      plan = parsed as BenchmarkPlan;
    } catch {
      throw new Error("INVALID_JSON");
    }

    const hasMilestones = Array.isArray(plan.milestones) && plan.milestones.length >= 2;
    const hasSessions = Array.isArray(plan.sessions) && plan.sessions.length >= 3;
    const hasSchedule = Array.isArray(plan.schedule) && plan.schedule.length >= 7;

    const serialized = JSON.stringify(plan).toLowerCase();
    const genericPhrases = ["work on it", "keep going", "stay consistent", "make progress"];
    const genericCount = genericPhrases.filter((phrase) => serialized.includes(phrase)).length;
    output = plan;

    if (!hasMilestones || !hasSessions || !hasSchedule) {
      qualityCode = "QUALITY_INSUFFICIENT_STRUCTURE";
    } else if (genericCount >= 2) {
      qualityCode = "QUALITY_GENERIC";
    } else {
      status = "success";
      qualityCode = "PASS";
    }
  } catch (error) {
    if (!errorCode) {
      errorCode =
        error instanceof Error && error.name === "AbortError"
          ? "MODEL_TIMEOUT"
          : error instanceof Error
            ? error.message
            : "UNKNOWN_ERROR";
    }
  }

  const latencyMs = Date.now() - started;
  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const saved = await admin.from("vow_live_benchmark_results").insert({
    run_id: runId,
    seq: body.seq,
    // Explicitly label this as a provider smoke test, not a VOW E2E benchmark.
    goal_category: `provider-smoke:${body.goal_category}`,
    goal_text: body.goal_text,
    status,
    latency_ms: latencyMs,
    quality_code: qualityCode,
    research_used: false,
    error_code: errorCode,
    output,
  });

  if (saved.error) {
    console.error("[VOW benchmark] Result persistence failed:", saved.error.code);
    return response(
      { error: "Result persistence failed", status, quality_code: qualityCode, latency_ms: latencyMs },
      500,
    );
  }

  return response({
    run_id: runId,
    seq: body.seq,
    status,
    quality_code: qualityCode,
    latency_ms: latencyMs,
    benchmark_scope: "groq_provider_smoke_test_only",
  });
});
