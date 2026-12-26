// Broad categories are compatibility buckets only. The sector itself is
// deliberately open-ended so no finite list can exclude a legitimate goal.
const PLANNER_CATEGORIES = new Set([
  "fitness", "learning", "career", "creative", "mindfulness",
  "relationship", "health", "personal", "money", "home", "business", "general",
]);

function safeText(value: unknown, limit: number): string {
  return typeof value === "string" ? value.trim().slice(0, limit) : "";
}

export function plannerCategory(value: unknown, goalText = ""): string {
  const goal = safeText(goalText, 500).toLowerCase();
  const clearBusinessIntent = /\b(moneti[sz](?:e|ation)?|app\s+(?:monetization|monetisation|revenue)|revenue\s+(?:model|strategy|target)|pricing\s+(?:strategy|model)|business\s+model|paying\s+customers|customer\s+acquisition|subscription\s+(?:model|pricing)|sell\s+subscriptions|payment\s+processing|(?:make|earn|generate)\s+(?:money|income|revenue)\s+(?:from|with)\s+(?:my\s+)?app)\b/i.test(goal);
  if (clearBusinessIntent) return "business";
  const raw = safeText(value, 80).toLowerCase().replace(/[\s/-]+/g, "_");
  const aliases: Record<string, string> = {
    sports: "fitness", sport: "fitness", exercise: "fitness", running: "fitness",
    education: "learning", study: "learning", languages: "learning", reading: "learning",
    practical_skills: "learning", academic: "learning", research: "learning",
    finance: "money", financial: "money", savings: "money", budgeting: "money",
    investing: "money", accounting: "money", property: "money", real_estate: "money",
    business: "business", technology: "career", engineering: "career", professional: "career",
    career_projects: "career", technology_projects: "career", manufacturing: "career",
    construction: "career", architecture: "career", law: "career", legal: "career",
    public_service: "career", government: "career", policy: "career", logistics: "career",
    entrepreneurship: "career", marketing: "career", sales: "career", operations: "career",
    arts: "creative", hobbies: "creative", crafts: "creative", design: "creative",
    crafts_hobbies: "creative", creative_skills: "creative", music: "creative",
    wellbeing: "health", wellness: "health", medical: "health", health_sciences: "health",
    social: "relationship", communication: "relationship", family: "relationship",
    parenting: "relationship", caregiving: "relationship", volunteering: "relationship",
    habits: "personal", productivity: "personal", travel: "personal", life_admin: "personal",
    personal_development: "personal", agriculture: "personal", farming: "personal",
    environment: "personal", sustainability: "personal", conservation: "personal",
  };
  const mapped = aliases[raw] || raw;
  return PLANNER_CATEGORIES.has(mapped) ? mapped : "general";
}

/** Preserve the exact user-facing field independently of the broad compatibility category. */
export function plannerSector(value: unknown, fallback = "Unclassified"): string {
  const sector = safeText(value, 120).normalize("NFKC").replace(/\s+/g, " ");
  return sector || fallback;
}


const BROAD_SECTOR_LABELS = new Set([
  "fitness", "sports", "learning", "education", "career", "creative",
  "mindfulness", "relationship", "personal", "money", "financial",
  "finance", "home", "general", "business", "technology", "arts",
  "hobbies", "wellbeing", "wellness", "productivity", "life admin",
  "life_admin", "travel", "career/projects", "technology/projects",
  "unclassified", "unknown", "unknown field", "specialist goal",
  "general goal", "other", "personal development",
]);

function isNonSpecialistLabel(value: string): boolean {
  const normalized = value.trim().toLowerCase().replace(/\s+/g, " ");
  return !normalized || BROAD_SECTOR_LABELS.has(normalized);
}

/** Reject broad UI buckets when a more useful specialist activity or goal is available. */
export function plannerSpecialistSector(
  value: unknown,
  goalType: unknown,
  fallback: unknown = "Unclassified",
): string {
  const sector = plannerSector(value, "");
  if (!isNonSpecialistLabel(sector)) return sector;

  const specialist = plannerSector(goalType, "");
  if (!isNonSpecialistLabel(specialist)) return specialist;

  const preservedGoal = plannerSector(fallback, "Unclassified");
  return isNonSpecialistLabel(preservedGoal) ? "Unclassified" : preservedGoal;
}
