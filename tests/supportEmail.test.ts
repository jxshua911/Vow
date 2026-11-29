import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSupportEmail } from '../supabase/functions/vow-support/emailTemplate.ts';

test('support email normalizes its subject and formats a UTC plain-text body', () => {
  const result = buildSupportEmail({
    name: 'VOW User',
    email: 'person@example.com',
    issue: 'Privacy\r\nrequest\t',
    message: 'First line\nSecond line',
    submissionId: 'submission-123',
    receivedAt: '2026-11-28T18:00:00+01:00',
  });

  assert.equal(result.subject, '[VOW Support] Privacy request');
  assert.equal(result.text, [
    'New support request',
    '',
    'Name: VOW User',
    'Email: person@example.com',
    'Issue: Privacy request',
    '',
    'Message',
    'First line\nSecond line',
    '',
    'Reference: submission-123',
    'Received: 2026-11-28T17:00:00.000Z',
  ].join('\n'));
  assert.doesNotMatch(result.text, /reply directly|no reply email/i);
});

test('support email HTML escapes supplied fields and preserves message line breaks', () => {
  const message = '<script>alert("x")</script> & first line\nsecond line';
  const result = buildSupportEmail({
    name: '<Name & Co>',
    email: 'person&other@example.com',
    issue: '<Privacy>',
    message,
    submissionId: 'id<&',
    receivedAt: '2026-11-28T17:00:00.000Z',
  });

  assert.equal(result.html.includes('<script>'), false);
  assert.match(result.html, /&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt; &amp; first line\nsecond line/);
  assert.match(result.html, /&lt;Name &amp; Co&gt;/);
  assert.match(result.html, /person&amp;other@example\.com/);
  assert.match(result.html, /Issue<\/th><td style="padding:7px 0">&lt;Privacy&gt;/);
  assert.match(result.html, /Reference: id&lt;&amp;/);
  assert.match(result.html, /Received: 2026-11-28T17:00:00\.000Z/);
});
