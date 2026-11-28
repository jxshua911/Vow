import type { JournalEntry, PatternFinding } from '@/types/database';

export type JournalPreview = Pick<JournalEntry, 'id' | 'created_at' | 'tag' | 'linked_goal_id'>;

/** Keep entry text out of list rows and other preview surfaces by construction. */
export function toJournalPreview(entry: JournalEntry): JournalPreview {
  return {
    id: entry.id,
    created_at: entry.created_at,
    tag: entry.tag,
    linked_goal_id: entry.linked_goal_id,
  };
}

/** Hide journal excerpts saved by older review versions from all in-app review surfaces. */
export function withoutPrivateJournalEvidence(
  patterns: PatternFinding[] | null | undefined,
): PatternFinding[] {
  return (patterns || []).filter((pattern) => pattern.type !== 'disruption');
}
