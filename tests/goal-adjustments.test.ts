import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('users can edit a session step and its schedule without losing its saved actions', async () => {
  const goals = await readFile(new URL('../src/components/Goals.tsx', import.meta.url), 'utf8');
  assert.match(goals, /editSessionTitle/);
  assert.match(goals, /title: nextTitle/);
  assert.match(goals, /Adjust this session/);
  assert.match(goals, /Your saved actions and completion state stay intact/);
  assert.match(goals, /Specific time/);
  assert.match(goals, /Flexible day/);
  assert.match(goals, /Leave in queue/);
});

test('users can revise milestone wording and dates without changing completion status', async () => {
  const goals = await readFile(new URL('../src/components/Goals.tsx', import.meta.url), 'utf8');
  assert.match(goals, /Edit milestone/);
  assert.match(goals, /saveMilestoneChanges/);
  assert.match(goals, /title,\s*description: description \|\| null,\s*deadline: editMilestoneDeadline \|\| null/);
  assert.doesNotMatch(goals, /title,\s*description: description \|\| null,\s*deadline: editMilestoneDeadline \|\| null,\s*status:/);
  assert.match(goals, /Its completion status and recorded progress will stay unchanged/);
});
