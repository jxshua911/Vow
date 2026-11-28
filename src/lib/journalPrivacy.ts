import type { PatternFinding } from '@/types/database';

/** Hide journal excerpts saved by older review versions from all in-app review surfaces. */
export function withoutPrivateJournalEvidence(
  patterns: PatternFinding[] | null | undefined,
): PatternFinding[] {
  return (patterns || []).filter((pattern) => pattern.type !== 'disruption');
}
