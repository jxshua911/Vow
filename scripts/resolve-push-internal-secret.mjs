import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const MIN_SECRET_LENGTH = 32;

function normalizeSecret(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function assertUsableSecret(value, source) {
  if (value.length < MIN_SECRET_LENGTH || /[\r\n]/.test(value)) {
    throw new Error(`${source} must contain at least ${MIN_SECRET_LENGTH} characters and no line breaks.`);
  }
  return value;
}

/**
 * Prefer an explicitly configured GitHub secret. Otherwise reuse the value
 * already held in Supabase Vault, and only generate a new key when neither
 * source is available. This prevents needless dispatcher-secret rotation.
 */
export function resolvePushInternalSecret({
  configuredSecret = '',
  vaultSecret = '',
  generateSecret = () => randomBytes(32).toString('hex'),
} = {}) {
  const configured = normalizeSecret(configuredSecret);
  if (configured) return assertUsableSecret(configured, 'VOW_PUSH_INTERNAL_SECRET');

  const existingVault = normalizeSecret(vaultSecret);
  if (existingVault) return assertUsableSecret(existingVault, 'Vault push secret');

  return assertUsableSecret(generateSecret(), 'Generated push secret');
}

const isDirectExecution =
  typeof process.argv[1] === 'string' &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1]);

if (isDirectExecution) {
  try {
    const secret = resolvePushInternalSecret({
      configuredSecret: process.env.VOW_PUSH_INTERNAL_SECRET,
      vaultSecret: process.env.EXISTING_VAULT_PUSH_SECRET,
    });

    if (process.argv.includes('--stdout')) {
      process.stdout.write(secret);
    } else {
      process.stdout.write('Push dispatcher secret resolved.\n');
    }
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : 'Unable to resolve push secret.'}\n`);
    process.exitCode = 1;
  }
}
