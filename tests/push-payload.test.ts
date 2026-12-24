import assert from 'node:assert/strict';
import test from 'node:test';
import { parsePushRequest } from '../supabase/functions/vow-send-push/pushPayload.ts';

const userId = '123e4567-e89b-42d3-a456-426614174000';

test('accepts a bounded FCM notification with string data', () => {
  assert.deepEqual(parsePushRequest({
    user_id: userId,
    title: '  VOW · Reminder  ',
    body: '  Your session starts now.  ',
    data: { sessionId: userId, kind: 'session' },
  }), {
    user_id: userId,
    title: 'VOW · Reminder',
    body: 'Your session starts now.',
    data: { sessionId: userId, kind: 'session' },
  });
});

test('rejects malformed users and empty notification content', () => {
  assert.equal(parsePushRequest({ user_id: 'not-a-uuid', title: 'VOW', body: 'Reminder' }), null);
  assert.equal(parsePushRequest({ user_id: userId, title: '  ', body: 'Reminder' }), null);
  assert.equal(parsePushRequest({ user_id: userId, title: 'VOW', body: '' }), null);
});

test('rejects oversized notification content and payloads', () => {
  assert.equal(parsePushRequest({ user_id: userId, title: 'x'.repeat(121), body: 'Reminder' }), null);
  assert.equal(parsePushRequest({ user_id: userId, title: 'VOW', body: 'x'.repeat(1001) }), null);
  assert.equal(parsePushRequest({ user_id: userId, title: 'VOW', body: 'Reminder', data: Object.fromEntries(Array.from({ length: 26 }, (_, i) => ['k' + i, 'v'])) }), null);
});

test('rejects non-string, invalid, reserved and oversized FCM data fields', () => {
  assert.equal(parsePushRequest({ user_id: userId, title: 'VOW', body: 'Reminder', data: { count: 1 } }), null);
  assert.equal(parsePushRequest({ user_id: userId, title: 'VOW', body: 'Reminder', data: { 'bad key': 'value' } }), null);
  assert.equal(parsePushRequest({ user_id: userId, title: 'VOW', body: 'Reminder', data: { from: 'vow' } }), null);
  assert.equal(parsePushRequest({ user_id: userId, title: 'VOW', body: 'Reminder', data: { googleKey: 'vow' } }), null);
  assert.equal(parsePushRequest({ user_id: userId, title: 'VOW', body: 'Reminder', data: { value: 'x'.repeat(513) } }), null);
});

test('accepts validation-only FCM requests without changing normal delivery payloads', () => {
  assert.deepEqual(parsePushRequest({
    user_id: userId,
    title: 'VOW',
    body: 'Credential validation',
    validate_only: true,
  }), {
    user_id: userId,
    title: 'VOW',
    body: 'Credential validation',
    validate_only: true,
  });

  assert.deepEqual(parsePushRequest({
    user_id: userId,
    title: 'VOW',
    body: 'Normal delivery',
    validate_only: false,
  }), {
    user_id: userId,
    title: 'VOW',
    body: 'Normal delivery',
  });

  assert.equal(parsePushRequest({
    user_id: userId,
    title: 'VOW',
    body: 'Invalid validation flag',
    validate_only: 'true',
  }), null);
});
