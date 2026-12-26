export type BenchmarkRequest = {
  run_id?: string;
  seq: number;
  goal_category: string;
  goal_text: string;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split(".");
  if (parts.length !== 3 || !parts[1]) return null;

  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    const payload: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return payload && typeof payload === "object" && !Array.isArray(payload)
      ? payload as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

/**
 * Supabase's Edge gateway verifies the JWT signature before the request reaches
 * this function when verify_jwt=true. This second check limits the endpoint to
 * service-role callers instead of every authenticated VOW user.
 */
export function hasServiceRoleAuthorization(authorization: string | null): boolean {
  if (!authorization?.startsWith("Bearer ")) return false;
  const token = authorization.slice("Bearer ".length).trim();
  if (!token) return false;
  return decodeJwtPayload(token)?.role === "service_role";
}

export function parseBenchmarkRequest(value: unknown): BenchmarkRequest | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const body = value as Record<string, unknown>;

  const runId = typeof body.run_id === "string" ? body.run_id.trim() : undefined;
  if (runId !== undefined && !UUID_PATTERN.test(runId)) return null;

  const seq = body.seq === undefined ? 1 : body.seq;
  if (!Number.isSafeInteger(seq) || (seq as number) < 1 || (seq as number) > 1_000_000) return null;

  const goalCategory = typeof body.goal_category === "string"
    ? body.goal_category.trim()
    : "general";
  const goalText = typeof body.goal_text === "string" ? body.goal_text.trim() : "";

  if (!goalCategory || goalCategory.length > 80) return null;
  if (!goalText || goalText.length > 600) return null;

  return {
    ...(runId ? { run_id: runId } : {}),
    seq: seq as number,
    goal_category: goalCategory,
    goal_text: goalText,
  };
}
