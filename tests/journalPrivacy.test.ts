import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { toJournalPreview, withoutPrivateJournalEvidence } from '../src/lib/journalPrivacy.ts';
import type { JournalEntry, PatternFinding } from '../src/types/database.ts';

test('journal list previews contain metadata only and never expose entry text', () => {
  const entry: JournalEntry = {
    id: 'entry-1',
    user_id: 'user-1',
    body: 'private reflection that must remain hidden',
    tag: 'reflection',
    linked_goal_id: 'goal-1',
    embedding: 'private embedding payload',
    created_at: '2026-11-29T00:00:00.000Z',
  };

  const preview = toJournalPreview(entry);
  assert.deepEqual(preview, {
    id: 'entry-1',
    created_at: '2026-11-29T00:00:00.000Z',
    tag: 'reflection',
    linked_goal_id: 'goal-1',
  });
  assert.equal('body' in preview, false);
  assert.equal('embedding' in preview, false);
});

test('legacy review journal excerpts are removed while operational patterns remain', () => {
  const patterns: PatternFinding[] = [
    {
      type: 'disruption',
      description: 'Private journal excerpt',
      evidence: ['private reflection text'],
      hypothesis: 'Private context',
      proposed_adjustment: 'Private adjustment',
    },
    {
      type: 'time_pattern',
      description: 'Monday sessions are often skipped',
      evidence: ['Monday session was skipped'],
      hypothesis: 'That time may be difficult',
      proposed_adjustment: 'Choose a different time',
    },
  ];

  assert.deepEqual(withoutPrivateJournalEvidence(patterns), [patterns[1]]);
  assert.deepEqual(withoutPrivateJournalEvidence(null), []);
});

test('goal planning does not read or include private journal entries', async () => {
  const source = await readFile(new URL('../supabase/functions/vow-goal-ai/index.ts', import.meta.url), 'utf8');

  assert.doesNotMatch(source, /from\(["']journal_entries["']\)/);
  assert.doesNotMatch(source, /\bjournalEntries\s*:/);
  assert.doesNotMatch(source, /\b(?:journalResult|userJournal)\b/);
});
