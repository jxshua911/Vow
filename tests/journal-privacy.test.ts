import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('weekly reviews never read or analyse private journal entries', async () => {
  const review = await readFile(new URL('../src/components/WeeklyReview.tsx', import.meta.url), 'utf8');
  const patterns = await readFile(new URL('../src/lib/patterns.ts', import.meta.url), 'utf8');
  const journal = await readFile(new URL('../src/components/Journal.tsx', import.meta.url), 'utf8');
  const goalAi = await readFile(new URL('../supabase/functions/vow-goal-ai/index.ts', import.meta.url), 'utf8');
  const goalPlanner = await readFile(new URL('../src/components/GoalPlanner.tsx', import.meta.url), 'utf8');

  assert.doesNotMatch(review, /journal_entries|JournalEntry|journalRes|detectPatterns\(allSessions,\s*journal/);
  assert.doesNotMatch(patterns, /JournalEntry|journalEntries|Journal-linked context/);
  assert.match(review, /Private journal entries are not included/);
  assert.match(journal, /Reflect honestly and keep the story behind your commitments\./);
  assert.match(journal, /Your journal entries are private and are not included in weekly reviews\./);
  assert.doesNotMatch(goalAi, /recent journal context|journal entries as personal context/i);
  assert.match(goalAi, /Journal entries are private and must not be accessed or used for goal planning/);
  assert.match(goalAi, /scope_adjustment/);
  assert.match(goalPlanner, /A realistic first phase/);
});
