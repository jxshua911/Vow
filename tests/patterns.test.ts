import test from 'node:test';
import assert from 'node:assert/strict';
import { withoutPrivateJournalEvidence } from '../src/lib/journalPrivacy.ts';
import type { PatternFinding } from '../src/types/database.ts';

test('legacy weekly review journal excerpts are removed before display', () => {
  const legacy: PatternFinding[] = [
    {
      type: 'disruption',
      description: 'Journal entries near a missed session',
      evidence: ['private reflection text'],
      hypothesis: 'A private note may explain the missed session.',
      proposed_adjustment: 'Consider a smaller commitment.',
    },
    {
      type: 'time_pattern',
      description: 'Monday evening sessions are often skipped',
      evidence: ['Monday — session (moved 0x, status: skipped)'],
      hypothesis: 'That time may be difficult.',
      proposed_adjustment: 'Choose a different time.',
    },
  ];

  assert.deepEqual(withoutPrivateJournalEvidence(legacy), [legacy[1]]);
  assert.deepEqual(withoutPrivateJournalEvidence(null), []);
});
