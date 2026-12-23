import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { resolveAndroidVersionMetadata } from '../scripts/verify-android-version.mjs';

const repoRoot = resolve(new URL('..', import.meta.url).pathname);
const packageJson = JSON.parse(readFileSync(resolve(repoRoot, 'package.json'), 'utf8'));
const gradleBuildFile = readFileSync(resolve(repoRoot, 'android/app/build.gradle'), 'utf8');

const gradle = `
def vowVersionCode = System.getenv("VOW_VERSION_CODE") ?: "35"
def vowVersionName = System.getenv("VOW_VERSION_NAME") ?: "2.0.7"
`;

test('checked-in package and Android Gradle versions stay synchronized', () => {
  const metadata = resolveAndroidVersionMetadata(packageJson.version, gradleBuildFile);
  assert.equal(metadata.versionName, packageJson.version);
  assert.ok(Number(metadata.versionCode) > 0);
});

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
