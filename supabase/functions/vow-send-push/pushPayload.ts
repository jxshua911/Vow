export type PushRequest = {
  user_id: string;
  title: string;
  body: string;
  data?: Record<string, string>;
  validate_only?: boolean;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATA_KEY_PATTERN = /^[A-Za-z0-9_.-]{1,64}$/;
const RESERVED_DATA_KEYS = new Set(["from", "message_type", "collapse_key"]);
const MAX_TITLE_LENGTH = 120;
const MAX_BODY_LENGTH = 1000;
const MAX_DATA_ENTRIES = 25;
const MAX_DATA_VALUE_LENGTH = 512;
const MAX_DATA_BYTES = 2048;

export function parsePushRequest(value: unknown): PushRequest | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;

  if (typeof input.user_id !== "string" || !UUID_PATTERN.test(input.user_id)) return null;
  if (typeof input.title !== "string" || typeof input.body !== "string") return null;
  if (input.validate_only !== undefined && typeof input.validate_only !== "boolean") return null;

  const title = input.title.trim();
  const body = input.body.trim();
  if (!title || title.length > MAX_TITLE_LENGTH || !body || body.length > MAX_BODY_LENGTH) return null;

  let data: Record<string, string> | undefined;
  if (input.data !== undefined) {
    if (!input.data || typeof input.data !== "object" || Array.isArray(input.data)) return null;
    const entries = Object.entries(input.data as Record<string, unknown>);
    if (entries.length > MAX_DATA_ENTRIES) return null;

    const normalized: Record<string, string> = {};
    let dataBytes = 0;
    for (const [key, raw] of entries) {
      if (!DATA_KEY_PATTERN.test(key)) return null;
      const lowerKey = key.toLowerCase();
      if (RESERVED_DATA_KEYS.has(lowerKey) || lowerKey.startsWith("google") || lowerKey.startsWith("gcm")) return null;
      if (typeof raw !== "string" || raw.length > MAX_DATA_VALUE_LENGTH) return null;
      dataBytes += new TextEncoder().encode(key).byteLength + new TextEncoder().encode(raw).byteLength;
      if (dataBytes > MAX_DATA_BYTES) return null;
      normalized[key] = raw;
    }
    data = normalized;
  }

  return {
    user_id: input.user_id,
    title,
    body,
    ...(data ? { data } : {}),
    ...(input.validate_only === true ? { validate_only: true } : {}),
  };
}
