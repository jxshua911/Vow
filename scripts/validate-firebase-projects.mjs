import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

function parseObject(value, label) {
  let parsed = value;
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value);
    } catch {
      throw new Error(`${label} must be valid JSON.`);
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`${label} must be a JSON object.`);
  }
  return parsed;
}

export function validateFirebaseServiceAccount(value) {
  const account = parseObject(value, 'Firebase service-account JSON');
  if (typeof account.project_id !== 'string' || account.project_id.trim().length < 4) {
    throw new Error('Firebase service-account JSON is missing a valid project_id.');
  }
  if (typeof account.client_email !== 'string' || !account.client_email.endsWith('.gserviceaccount.com')) {
    throw new Error('Firebase service-account JSON is missing a valid Google service-account email.');
  }
  if (typeof account.private_key !== 'string' || !account.private_key.startsWith('-----BEGIN PRIVATE KEY-----')) {
    throw new Error('Firebase service-account JSON is missing a valid private key.');
  }
  return account.project_id.trim();
}

export function validateAndroidGoogleServices(value) {
  const config = parseObject(value, 'Android google-services.json');
  const projectId = config.project_info?.project_id;
  if (typeof projectId !== 'string' || projectId.trim().length < 4) {
    throw new Error('Android google-services.json is missing project_info.project_id.');
  }
  const clients = Array.isArray(config.client) ? config.client : [];
  const hasVowClient = clients.some(
    (client) => client?.client_info?.android_client_info?.package_name === 'com.vow.app',
  );
  if (!hasVowClient) {
    throw new Error('Android google-services.json does not contain the com.vow.app client.');
  }
  return projectId.trim();
}

export function validateFirebaseProjectPair(serviceAccountValue, androidConfigValue) {
  const serverProjectId = validateFirebaseServiceAccount(serviceAccountValue);
  const androidProjectId = validateAndroidGoogleServices(androidConfigValue);
  if (serverProjectId !== androidProjectId) {
    throw new Error('Firebase server service account and Android google-services.json belong to different projects.');
  }
  return serverProjectId;
}

const isDirectExecution =
  typeof process.argv[1] === 'string' &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1]);

if (isDirectExecution) {
  try {
    validateFirebaseProjectPair(
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON,
      process.env.ANDROID_GOOGLE_SERVICES_JSON,
    );
    process.stdout.write('Firebase service account and com.vow.app Android config validated.\n');
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : 'Firebase configuration validation failed.'}\n`);
    process.exitCode = 1;
  }
}
