import test from 'node:test';
import assert from 'node:assert/strict';
import { resolvePushInternalSecret } from '../scripts/resolve-push-internal-secret.mjs';

test('uses the configured GitHub secret when supplied', () => {
  assert.equal(
    resolvePushInternalSecret({
      configuredSecret: ' configured-secret-value-0123456789 ',
      vaultSecret: 'existing-vault-secret-0123456789',
      generateSecret: () => {
        throw new Error('generator should not run');
      },
    }),
    'configured-secret-value-0123456789',
  );
});

test('reuses the existing Vault secret when no GitHub secret is configured', () => {
  assert.equal(
    resolvePushInternalSecret({
      vaultSecret: 'existing-vault-secret-value-0123456789',
      generateSecret: () => {
        throw new Error('generator should not run');
      },
    }),
    'existing-vault-secret-value-0123456789',
  );
});

test('generates a new high-entropy value only when neither source exists', () => {
  assert.equal(
    resolvePushInternalSecret({
      generateSecret: () => 'a'.repeat(64),
    }),
    'a'.repeat(64),
  );
});

test('rejects configured secrets that are too short', () => {
  assert.throws(
    () => resolvePushInternalSecret({ configuredSecret: 'too-short' }),
    /at least 32 characters/,
  );
});

test('rejects Vault values containing line breaks', () => {
  assert.throws(
    () => resolvePushInternalSecret({ vaultSecret: 'a'.repeat(16) + String.fromCharCode(10) + 'b'.repeat(16) }),
    /no line breaks/,
  );
});

test('rejects an invalid generated secret', () => {
  assert.throws(
    () => resolvePushInternalSecret({ generateSecret: () => 'short' }),
    /at least 32 characters/,
  );
});
