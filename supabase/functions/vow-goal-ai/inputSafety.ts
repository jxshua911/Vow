export type GoalSafetyPayload = {
  mode?: unknown;
  message?: unknown;
  goal?: unknown;
  answers?: unknown;
  context?: unknown;
};

function boundedString(value: unknown, limit: number): string {
  return typeof value === "string" ? value.trim().slice(0, limit) : "";
}

function collectTextValues(value: unknown, depth = 0): string[] {
  if (depth > 2 || value == null) return [];
  if (typeof value === "string") return [value.trim().slice(0, 1000)].filter(Boolean);
  if (Array.isArray(value)) {
    return value.slice(0, 12).flatMap((item) => collectTextValues(item, depth + 1));
  }
  if (typeof value === "object") {
    return Object.entries(value as Record<string, unknown>)
      .slice(0, 12)
      .flatMap(([key, item]) => {
        // Do not send opaque identifiers or internal metadata to moderation.
        if (/^(?:id|user_id|goal_id|created_at|updated_at|reservation_id)$/i.test(key)) return [];
        return collectTextValues(item, depth + 1);
      });
  }
  return [];
}

/**
 * Builds a bounded moderation input from every user-authored planning field.
 * It deliberately ignores identifiers and generated plan metadata.
 */
export function collectGoalSafetyText(payload: GoalSafetyPayload): string {
  const goal = payload.goal && typeof payload.goal === "object"
    ? payload.goal as Record<string, unknown>
    : {};
  const parts = [
    boundedString(goal.title, 300),
    boundedString(goal.outcome, 300),
    boundedString(goal.why_it_matters, 500),
    boundedString(goal.description, 1000),
    boundedString(payload.message, 3000),
    ...collectTextValues(payload.answers),
    ...collectTextValues(payload.context),
  ].filter(Boolean);

  return parts.join("\n").slice(0, 12000);
}
