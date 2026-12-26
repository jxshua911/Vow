import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";
const corsHeaders = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const API = "https://www.googleapis.com/calendar/v3";
function json(data: unknown, status = 200) { return new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } }); }
function tagged(message: string, code: string) { return Object.assign(new Error(message), { code }); }
async function hashHex(value: string) { const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)); return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join(""); }
async function refresh(connection: Record<string, unknown>, saveConnection: (values: Record<string, unknown>) => Promise<void>) {
  let token = connection.access_token as string | null;
  if (!connection.expires_at || new Date(String(connection.expires_at)).getTime() > Date.now()) return token;
  if (!connection.refresh_token) throw tagged("Google Calendar authorization has expired. Please reconnect Google Calendar.", "REAUTH_REQUIRED");
  const clientId = Deno.env.get("GOOGLE_CALENDAR_CLIENT_ID"), clientSecret = Deno.env.get("GOOGLE_CALENDAR_CLIENT_SECRET");
  if (!clientId || !clientSecret) throw new Error("Google OAuth configuration is missing");
  const response = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: String(connection.refresh_token), grant_type: "refresh_token" }) });
  const data = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok || typeof data.access_token !== "string" || !data.access_token) throw tagged("Google Calendar authorization is no longer valid. Please reconnect Google Calendar.", "REAUTH_REQUIRED");
  token = data.access_token;
  const expiresIn = typeof data.expires_in === "number" && Number.isFinite(data.expires_in) ? data.expires_in : null;
  await saveConnection({ access_token: token, refresh_token: typeof data.refresh_token === "string" ? data.refresh_token : connection.refresh_token, expires_at: expiresIn ? new Date(Date.now() + expiresIn * 1000).toISOString() : connection.expires_at as string | null, updated_at: new Date().toISOString() });
  return token;
}
async function request(path: string, token: string, init?: RequestInit) {
  const response = await fetch(API + path, { ...init, headers: { Authorization: "Bearer " + token, ...(init?.headers || {}) } });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401) throw tagged("Google Calendar authorization is no longer valid. Please reconnect Google Calendar.", "REAUTH_REQUIRED");
    if (response.status === 404 || response.status === 410) throw tagged("Event no longer exists.", "NOT_FOUND");
    if (response.status === 409) throw tagged("Event already exists.", "ALREADY_EXISTS");
    throw new Error(data.error?.message || "Google Calendar request failed");
  }
  return data;
}
async function upsertEvent(id: string, event: Record<string, unknown>, token: string) {
  const path = "/calendars/primary/events/" + encodeURIComponent(id);
  try { return await request(path, token, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(event) }); }
  catch (error) { if (!(error instanceof Error) || !("code" in error) || (error as Error & {code?:string}).code !== "NOT_FOUND") throw error; }
  try { return await request("/calendars/primary/events", token, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...event, id }) }); }
  catch (error) { if (!(error instanceof Error) || !("code" in error) || (error as Error & {code?:string}).code !== "ALREADY_EXISTS") throw error; return await request(path, token); }
}
serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
    const auth = req.headers.get("Authorization");
    if (!auth?.startsWith("Bearer ")) return json({ error: "Missing authorization header" }, 401);
    const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY"), service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anon || !service) throw new Error("Supabase environment variables are missing");
    const userClient = createClient(url, anon, { global: { headers: { Authorization: auth } } });
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) return json({ error: "Not authenticated" }, 401);
    const admin = createClient(url, service);
    const body = await req.json().catch(() => ({})), goalId = typeof body?.goalId === "string" ? body.goalId : "";
    if (!goalId) return json({ error: "goalId is required" }, 400);
    const { data: goal, error: goalError } = await admin.from("goals").select("id,title").eq("id", goalId).eq("user_id", user.id).eq("status", "active").maybeSingle();
    if (goalError) throw goalError;
    if (!goal) return json({ error: "Active goal not found" }, 404);
    const { data: connection, error: connError } = await admin.from("google_calendar_connections").select("*").eq("user_id", user.id).maybeSingle();
    if (connError) throw connError;
    if (!connection) return json({ connected: false, created_count: 0, updated_count: 0, deleted_count: 0 });
    const granted = new Set(String(connection.scope || "").split(/\s+/).filter(Boolean));
    const required = ["https://www.googleapis.com/auth/calendar.events","https://www.googleapis.com/auth/calendar.calendarlist.readonly"];
    if (!required.every((scope) => granted.has(scope))) return json({ connected: false, needsReauth: true, code: "REAUTH_REQUIRED" }, 401);
    const adminDb = admin as unknown as { from: (table: string) => { update: (values: Record<string, unknown>) => { eq: (column: string, value: unknown) => Promise<{ error: unknown | null }> } } };
    const token = await refresh(connection as Record<string, unknown>, async (values) => {
      const { error } = await adminDb.from("google_calendar_connections").update(values).eq("user_id", user.id);
      if (error) throw error;
    });
    if (!token) return json({ connected: false, needsReauth: true }, 401);
    const [{ data: sessions, error: se }, { data: items, error: ie }] = await Promise.all([
      admin.from("sessions").select("id,title,scheduled_at,duration_minutes,notes,external_event_id,status").eq("goal_id", goalId).eq("user_id", user.id),
      admin.from("goal_plan_items").select("id,week_number,day_of_week,scheduled_at,task,purpose,target_metric,duration_minutes,status,external_event_id").eq("goal_id", goalId).eq("user_id", user.id),
    ]);
    if (se) throw se; if (ie) throw ie;
    const byTime = new Map<number, Array<Record<string, any>>>();
    for (const session of sessions || []) if (session.status === "scheduled" && session.scheduled_at) {
      const time = new Date(session.scheduled_at).getTime(); if (Number.isFinite(time)) byTime.set(time, [...(byTime.get(time) || []), session]);
    }
    const activeIds = new Set<string>(); let created = 0, updated = 0;
    for (const item of items || []) {
      if (item.status !== "scheduled" || !item.scheduled_at) continue;
      const start = new Date(item.scheduled_at); if (!Number.isFinite(start.getTime())) continue;
      const session = (byTime.get(start.getTime()) || []).shift() || null;
      const lines = String(session?.notes || "").split("\n");
      const task = lines.find((line) => line.startsWith("Task: "))?.slice(6) || item.task;
      const steps = lines.filter((line) => /^Step \d+: /.test(line));
      const duration = Math.max(5, Number(session?.duration_minutes || item.duration_minutes) || 60);
      const end = new Date(start.getTime() + duration * 60000);
      const description = [`Goal: ${goal.title}`, `Session: ${task}`, item.purpose ? `Purpose: ${item.purpose}` : null, item.target_metric ? `Finish condition: ${item.target_metric}` : null, `Week ${item.week_number} · ${item.day_of_week || "Flexible"}`, steps.length ? steps.map((line,i)=>`${i+1}. ${line.replace(/^Step \d+: /,"")}`).join("\n") : null, lines.find((line)=>line.startsWith("Video: ")) || null].filter(Boolean).join("\n");
      const stableId = "vo" + await hashHex(user.id + ":" + goalId + ":" + item.id);
      const oldId = item.external_event_id || session?.external_event_id;
      const eventId = String(oldId || stableId);
      const event = await upsertEvent(eventId, { summary: `VOW · ${session?.title || `Practice · W${item.week_number}`}`, description, start: { dateTime: start.toISOString() }, end: { dateTime: end.toISOString() }, reminders: { useDefault: true } }, token);
      const savedId = String(event?.id || eventId); activeIds.add(savedId);
      if (item.external_event_id !== savedId) {
        const { error } = await admin.from("goal_plan_items").update({ external_event_id: savedId, updated_at: new Date().toISOString() }).eq("id", item.id).eq("goal_id", goalId).eq("user_id", user.id);
        if (error) throw error;
      }
      if (session?.id && session.external_event_id !== savedId) {
        const { error } = await admin.from("sessions").update({ external_event_id: savedId, updated_at: new Date().toISOString() }).eq("id", session.id).eq("goal_id", goalId).eq("user_id", user.id);
        if (error) throw error;
      }
      if (oldId) updated++; else created++;
    }
    const stale = new Set<string>();
    for (const item of items || []) if (item.external_event_id && !activeIds.has(item.external_event_id)) stale.add(item.external_event_id);
    for (const session of sessions || []) if (session.external_event_id && !activeIds.has(session.external_event_id)) stale.add(session.external_event_id);
    let deleted = 0;
    for (const id of stale) try { await request("/calendars/primary/events/" + encodeURIComponent(id), token, { method: "DELETE" }); deleted++; } catch (error) { if (!(error instanceof Error) || !("code" in error) || (error as Error & {code?:string}).code !== "NOT_FOUND") throw error; }
    if (stale.size) {
      const ids = [...stale];
      const { error: a } = await admin.from("goal_plan_items").update({ external_event_id: null, updated_at: new Date().toISOString() }).eq("goal_id", goalId).eq("user_id", user.id).in("external_event_id", ids); if (a) throw a;
      const { error: b } = await admin.from("sessions").update({ external_event_id: null, updated_at: new Date().toISOString() }).eq("goal_id", goalId).eq("user_id", user.id).in("external_event_id", ids); if (b) throw b;
    }
    return json({ connected: true, created_count: created, updated_count: updated, deleted_count: deleted });
  } catch (error) {
    console.error("[VOW Calendar Goal Sync]", error);
    if (error instanceof Error && "code" in error && (error as Error & {code?:string}).code === "REAUTH_REQUIRED") return json({ connected: false, needsReauth: true, code: "REAUTH_REQUIRED", error: error.message }, 401);
    return json({ error: "Google Calendar sync could not be completed right now. Please try again." }, 500);
  }
});