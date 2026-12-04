import assert from 'node:assert/strict';
import test from 'node:test';
import { getPasswordRecoveryErrorMessage, getPasswordRecoveryRedirect, validatePasswordReset } from '../src/lib/passwordRecovery.ts';
import { userFacingError } from '../src/lib/userFacingError.ts';

test('password recovery uses the native app callback or current web origin', () => {
  assert.equal(getPasswordRecoveryRedirect(true, 'https://vowglobal.online', 'com.vow.app://callback'), 'com.vow.app://callback');
  assert.equal(getPasswordRecoveryRedirect(false, 'https://vowglobal.online', 'com.vow.app://callback'), 'https://vowglobal.online');
});

test('password reset validates password length and confirmation', () => {
  assert.equal(validatePasswordReset('short', 'short'), 'Use a password with at least 12 characters.');
  assert.equal(validatePasswordReset('a'.repeat(129), 'a'.repeat(129)), 'Use a password with 128 characters or fewer.');
  assert.equal(validatePasswordReset('a'.repeat(12), 'b'.repeat(12)), 'The passwords do not match.');
  assert.equal(validatePasswordReset('a'.repeat(12), 'a'.repeat(12)), null);
});

test('password recovery gives specific breach-check errors without implying account creation', () => {
  const compromisedPassword = new Error('That password has appeared in a known data breach. Please choose a different password.');
  assert.equal(
    getPasswordRecoveryErrorMessage(compromisedPassword),
    'That password has appeared in a known data breach. Please choose a different password.',
  );
  assert.equal(userFacingError(compromisedPassword, 'Sign-in failed.'), 'That password has appeared in a known data breach. Please choose a different password.');
  assert.equal(
    getPasswordRecoveryErrorMessage(new Error('Password safety check is temporarily unavailable.')),
    'VOW could not verify this password against known breaches. Check your connection and try again.',
  );
  assert.equal(getPasswordRecoveryErrorMessage(new Error('Something else failed.')), null);
});
