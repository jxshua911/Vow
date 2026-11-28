import test from 'node:test';
import assert from 'node:assert/strict';
import { supportSubmissionOutcome } from '../src/lib/supportSubmission.ts';

test('an accepted support email uses the submitted confirmation copy', () => {
  assert.deepEqual(
    supportSubmissionOutcome({ persisted: true, accepted: true, delivery_status: 'accepted' }),
    {
      status: 'success',
      message: "Your request has been submitted. We'll get back to you.",
      clearForm: true,
    },
  );
});

test('accepted duplicate delivery statuses remain successful', () => {
  for (const delivery_status of ['delivered', 'delivery_delayed']) {
    assert.equal(supportSubmissionOutcome({ persisted: true, accepted: true, delivery_status }).status, 'success');
  }
});

test('a saved request with failed delivery does not invite a duplicate submission', () => {
  assert.deepEqual(
    supportSubmissionOutcome({ persisted: true, accepted: false, delivery_status: 'failed', delivery_configured: true }),
    {
      status: 'saved',
      message: "Your request has been saved, but email delivery failed. You don't need to submit it again.",
      clearForm: true,
    },
  );
});

test('a saved request with missing email configuration is reported accurately', () => {
  assert.equal(
    supportSubmissionOutcome({ persisted: true, accepted: false, delivery_status: 'failed', delivery_configured: false }).message,
    'Your request has been saved, but email notifications are temporarily unavailable.',
  );
});

test('persistence failure never claims that the request was saved', () => {
  assert.deepEqual(supportSubmissionOutcome({ persisted: false, error: 'database details must not be shown' }), {
    status: 'error',
    message: "We couldn't submit your request. Please try again.",
    clearForm: false,
  });
});

test('invalid and rate-limited requests get safe, actionable messages', () => {
  assert.equal(
    supportSubmissionOutcome({ error: 'Please enter a message before submitting.' }, 422).message,
    'Please enter a message before submitting.',
  );
  assert.equal(
    supportSubmissionOutcome({ error: 'provider or database detail' }, 429).message,
    'You can send one support request per hour. Please wait before submitting another.',
  );
});

test('a persisted request with unknown delivery state is not described as sent', () => {
  const outcome = supportSubmissionOutcome({ persisted: true, accepted: false, delivery_status: 'unknown' });
  assert.equal(outcome.status, 'saved');
  assert.match(outcome.message, /couldn't confirm email delivery/);
  assert.doesNotMatch(outcome.message, /sent|submitted/i);
});
