import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

type PushJob = {
  id: string;
  user_id: string;
  title: string;
  body: string;
  data: Record<string, string>;
  attempt_count: number;
};

// The RPCs are introduced by SQL migrations rather than the generated client
// schema. Keep the runtime client typed to this narrow RPC surface so Deno's
// checker does not infer an impossible `undefined` argument type.
type PushAdminClient = {
  rpc: (
    functionName: string,
    args?: Record<string, unknown>,
  ) => Promise<{
    data: unknown;
    error: { message: string } | null;
  }>;
};

const MAX_JOBS_PER_RUN = 50;
const REQUEST_TIMEOUT_MS = 20_000;

function constantTimeEquals(left: string, right: string): boolean {
  const a = new TextEncoder().encode(left);
  const b = new TextEncoder().encode(right);
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let index = 0; index < a.length; index += 1) mismatch |= a[index] ^ b[index];
  return mismatch === 0;
}

function retryDelaySeconds(attempt: number): number {
  return Math.min(3600, 30 * (2 ** Math.max(0, attempt - 1)));
}

async function finishJob(
  admin: PushAdminClient,
  jobId: string,
  outcome: "sent" | "no_devices" | "retry" | "failed",
  attempt: number,
  error?: string,
): Promise<void> {
  const { data, error: finishError } = await admin.rpc("vow_finish_push_job", {
    p_job_id: jobId,
    p_outcome: outcome,
    p_retry_seconds: retryDelaySeconds(attempt),
    p_error: error ?? null,
  });
  if (finishError || data !== true) {
    console.error("[VOW Push Dispatcher] Could not finish a claimed job:", finishError?.message || "Job state changed");
  }
}

async function deliverJob(
  job: PushJob,
  supabaseUrl: string,
  serviceRoleKey: string,
  pushSecret: string,
): Promise<"sent" | "no_devices" | "retry" | "failed"> {
  try {
    const response = await fetch(`${supabaseUrl}/functions/v1/vow-send-push`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        "x-vow-push-secret": pushSecret,
      },
      body: JSON.stringify({
        user_id: job.user_id,
        title: job.title,
        body: job.body,
        data: job.data ?? {},
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.warn("[VOW Push Dispatcher] Sender rejected a delivery:", response.status);
      return response.status >= 500 ? "retry" : "failed";
    }
    if (result.no_devices === true) return "no_devices";

    const sent = Number.isInteger(result.sent) ? result.sent : 0;
    const failed = Number.isInteger(result.failed) ? result.failed : 0;
    if (sent > 0) return "sent";
    if (failed > 0) return "retry";
    return "no_devices";
  } catch (error) {
    console.warn("[VOW Push Dispatcher] Delivery attempt failed:", error instanceof Error ? error.name : "UnknownError");
    return "retry";
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  const expectedSecret = Deno.env.get("VOW_PUSH_INTERNAL_SECRET");
  if (!expectedSecret) {
    return Response.json({ error: "Push dispatcher is not configured" }, { status: 503 });
  }
  const suppliedSecret = req.headers.get("x-vow-push-secret") ?? "";
  if (!constantTimeEquals(suppliedSecret, expectedSecret)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return Response.json({ error: "Push dispatcher is not configured" }, { status: 503 });
  }

  try {
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const pushAdmin = admin as unknown as PushAdminClient;
    const { data, error } = await pushAdmin.rpc("vow_claim_push_jobs", {
      p_limit: MAX_JOBS_PER_RUN,
    });
    if (error) throw new Error("Unable to claim scheduled push jobs");

    const jobs = (Array.isArray(data) ? data : []) as PushJob[];
    const totals = { claimed: jobs.length, sent: 0, no_devices: 0, retrying: 0, failed: 0 };

    // Bound concurrency to avoid an unbounded burst against FCM and the Edge Runtime.
    for (let offset = 0; offset < jobs.length; offset += 10) {
      const batch = jobs.slice(offset, offset + 10);
      await Promise.all(batch.map(async (job) => {
        const outcome = await deliverJob(job, supabaseUrl, serviceRoleKey, expectedSecret);
        await finishJob(
          pushAdmin,
          job.id,
          outcome,
          Number.isInteger(job.attempt_count) ? job.attempt_count : 1,
          outcome === "retry" ? "Temporary push delivery failure" : undefined,
        );
        if (outcome === "sent") totals.sent += 1;
        else if (outcome === "no_devices") totals.no_devices += 1;
        else if (outcome === "retry") totals.retrying += 1;
        else totals.failed += 1;
      }));
    }

    return Response.json({ ok: true, ...totals });
  } catch (error) {
    console.error("[VOW Push Dispatcher] Dispatch run failed:", error instanceof Error ? error.message : "UnknownError");
    return Response.json({ error: "Push dispatch failed" }, { status: 502 });
  }
});
