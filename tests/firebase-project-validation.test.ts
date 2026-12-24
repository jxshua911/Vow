import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateAndroidGoogleServices,
  validateFirebaseProjectPair,
  validateFirebaseServiceAccount,
} from '../scripts/validate-firebase-projects.mjs';

const serviceAccount = {
  project_id: 'vowglobal',
  client_email: 'vow-fcm@vowglobal.iam.gserviceaccount.com',
  private_key: '-----BEGIN PRIVATE KEY-----\\nTEST\\n-----END PRIVATE KEY-----',
};

const androidConfig = {
  project_info: { project_id: 'vowglobal' },
  client: [{
    client_info: {
      android_client_info: { package_name: 'com.vow.app' },
    },
  }],
};

test('accepts matching Firebase server and VOW Android project configuration', () => {
  assert.equal(validateFirebaseProjectPair(serviceAccount, androidConfig), 'vowglobal');
});

test('accepts valid JSON strings from GitHub Actions secrets', () => {
  assert.equal(
    validateFirebaseProjectPair(JSON.stringify(serviceAccount), JSON.stringify(androidConfig)),
    'vowglobal',
  );
});

test('rejects a mismatched Firebase project', () => {
  assert.throws(
    () => validateFirebaseProjectPair(serviceAccount, {
      ...androidConfig,
      project_info: { project_id: 'another-project' },
    }),
    /different projects/,
  );
});

test('rejects Android configuration without the VOW package name', () => {
  assert.throws(
    () => validateAndroidGoogleServices({
      ...androidConfig,
      client: [{
        client_info: {
          android_client_info: { package_name: 'com.example.other' },
        },
      }],
    }),
    /does not contain the com.vow.app client/,
  );
});

test('rejects service accounts without a private key', () => {
  const invalid = { ...serviceAccount };
  delete invalid.private_key;
  assert.throws(() => validateFirebaseServiceAccount(invalid), /missing a valid private key/);
});

test('rejects malformed or non-object Firebase configuration', () => {
  assert.throws(() => validateFirebaseProjectPair('{bad json', androidConfig), /must be valid JSON/);
  assert.throws(() => validateAndroidGoogleServices([]), /must be a JSON object/);
});
