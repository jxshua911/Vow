import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveAndroidVersionMetadata } from '../scripts/verify-android-version.mjs';

const gradle = `
def vowVersionCode = System.getenv("VOW_VERSION_CODE") ?: "35"
def vowVersionName = System.getenv("VOW_VERSION_NAME") ?: "2.0.7"
`;

test('accepts matching package and Android versions', () => {
  assert.deepEqual(resolveAndroidVersionMetadata('2.0.7', gradle), {
    versionName: '2.0.7',
    versionCode: '35',
  });
});

test('rejects package and Android version-name drift', () => {
  assert.throws(
    () => resolveAndroidVersionMetadata('2.0.8', gradle),
    /Version mismatch/,
  );
});

test('rejects missing version metadata in Gradle', () => {
  assert.throws(() => resolveAndroidVersionMetadata('2.0.7', 'android { }'), /must declare/);
});

test('rejects non-positive or unsafe Android version codes', () => {
  const invalidGradle = gradle.replace('"35"', '"0"');
  assert.throws(() => resolveAndroidVersionMetadata('2.0.7', invalidGradle), /positive integer/);
});
