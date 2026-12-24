import assert from "node:assert/strict";
import test from "node:test";
import {
  hasServiceRoleAuthorization,
  parseBenchmarkRequest,
} from "../supabase/functions/vow-blind-benchmark/requestGuard.ts";

function tokenWithRole(role: string) {
  const payload = Buffer.from(JSON.stringify({ role, exp: 2_000_000_000 })).toString("base64url");
  return `Bearer e30.${payload}.signature`;
}

test("benchmark endpoint accepts only a service-role JWT claim", () => {
  assert.equal(hasServiceRoleAuthorization(tokenWithRole("service_role")), true);
  assert.equal(hasServiceRoleAuthorization(tokenWithRole("authenticated")), false);
  assert.equal(hasServiceRoleAuthorization(tokenWithRole("anon")), false);
  assert.equal(hasServiceRoleAuthorization(null), false);
  assert.equal(hasServiceRoleAuthorization("Bearer malformed"), false);
});

test("benchmark request requires bounded, valid goal inputs", () => {
  assert.deepEqual(
    parseBenchmarkRequest({ goal_category: "aerospace", goal_text: "Build a model aircraft" }),
    { seq: 1, goal_category: "aerospace", goal_text: "Build a model aircraft" },
  );
  assert.equal(parseBenchmarkRequest({ goal_text: "" }), null);
  assert.equal(parseBenchmarkRequest({ goal_text: "x".repeat(601) }), null);
  assert.equal(parseBenchmarkRequest({ goal_category: "x".repeat(81), goal_text: "Goal" }), null);
  assert.equal(parseBenchmarkRequest({ goal_category: "general", goal_text: "Goal", seq: 0 }), null);
  assert.equal(parseBenchmarkRequest({ goal_category: "general", goal_text: "Goal", seq: 1.5 }), null);
  assert.equal(parseBenchmarkRequest({ goal_category: "general", goal_text: "Goal", run_id: "not-a-uuid" }), null);
});
