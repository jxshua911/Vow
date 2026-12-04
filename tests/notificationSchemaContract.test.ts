import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const notifications = readFileSync(join(root, 'src/lib/notifications.ts'), 'utf8');
const migration = readFileSync(
  join(root, 'supabase/migrations/20261124140000_schedule_remote_notifications.sql'),
  'utf8',
);

test('remote reminder preference columns are backed by the pending schema migration', () => {
  for (const column of [
    'sessions_enabled',
    'weekly_reviews_enabled',
    'deadlines_enabled',
    'streaks_enabled',
  ]) {
    assert.match(notifications, new RegExp(column));
    assert.match(migration, new RegExp(`ADD COLUMN IF NOT EXISTS ${column}`));
  }
});
