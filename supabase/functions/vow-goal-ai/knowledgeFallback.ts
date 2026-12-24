export type KnowledgeFoundationRow = {
  domain?: unknown;
  topic?: unknown;
  title?: unknown;
  content?: unknown;
  principles?: unknown;
  recommended_actions?: unknown;
  metrics?: unknown;
  cautions?: unknown;
  source_url?: unknown;
};

function text(value: unknown, limit: number): string {
  return typeof value === "string" ? value.trim().slice(0, limit) : "";
}

function shortList(value: unknown, limit: number): unknown[] {
  return Array.isArray(value) ? value.slice(0, limit) : [];
}

/**
 * Selects only the two deliberately generic foundations for goals that have
 * insufficient catalogue matches. They are explicitly marked so the planner
 * cannot mistake them for research about the user's specialist sector.
 */
export function selectCrossDomainKnowledgeFoundations(
  projectRows: KnowledgeFoundationRow[],
  practiceRows: KnowledgeFoundationRow[],
) {
  const project = projectRows.find(
    (row) => row.title === "Outcome-to-deliverable progression",
  );
  const practice = practiceRows.find(
    (row) => row.title === "Deliberate practice",
  );

  return [project, practice].filter((row): row is KnowledgeFoundationRow => Boolean(row))
    .map((row) => ({
      domain: text(row.domain, 80),
      topic: text(row.topic, 120),
      title: text(row.title, 180),
      content: text(row.content, 450),
      principles: shortList(row.principles, 4),
      recommended_actions: shortList(row.recommended_actions, 4),
      metrics: shortList(row.metrics, 4),
      cautions: shortList(row.cautions, 4),
      source_url: text(row.source_url, 500),
      retrieval_scope: "cross_domain_foundation" as const,
      retrieval_note: "General execution foundation only; not specialist-sector evidence.",
    }));
}
