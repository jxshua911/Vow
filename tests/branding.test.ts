import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { androidBrandResources, verifyBrandAssets } from '../scripts/prepare-splash-resources.mjs';

const root = new URL('../', import.meta.url);

test('all shipped branding resources match the supplied artwork manifest', async () => {
  const manifest = await verifyBrandAssets();
  assert.equal(manifest.source, 'branding/vow-logo-approved.png');
  assert.equal(manifest.sourceSha256, '4819b80b2e7d4f4086b4cfac2e6abef9dda7200af173587a3e5b935e0dc863c0');
  assert.deepEqual(manifest.logoCrop, [180, 504, 1147, 798]);
  const logo = await readFile(new URL('public/vow-logo.png', root));
  assert.equal(logo.readUInt32BE(16), 967);
  assert.equal(logo.readUInt32BE(20), 294);
  const splash = await readFile(new URL('public/vow-splash.png', root));
  assert.equal(createHash('sha256').update(splash).digest('hex'), manifest.sourceSha256);
  // The complete wordmark fits inside the Android system splash safe circle.
  const width = 967 * manifest.nativeArtworkHeight / 1300;
  const height = 294 * manifest.nativeArtworkHeight / 1300;
  assert.ok(Math.hypot(width, height) < manifest.nativeCanvas * 2 / 3);
});

test('native splash uses the full artwork without stretching or night-mode inversion', async () => {
  const resources = androidBrandResources();
  for (const [path, expected] of resources) {
    const actual = await readFile(new URL(`android/app/src/main/res/${path}`, root), 'utf8');
    assert.equal(actual.replace(/\r\n/g, '\n'), expected, `${path} is stale; run npm run prebuild`);
    assert.doesNotMatch(actual, /pathData|vow-logo|wordmark/);
  }
  const splash = resources.get('drawable/vow_splash_logo_source.xml');
  // A fixed inner width stays 288dp even when Android bounds are smaller;
  // that clips the mark. The system controls modern splash dimensions.
  assert.doesNotMatch(splash, /android:width|android:height/);
  // The full padded source bitmap must inherit Android drawable bounds; a fixed inner size can clip on smaller splash surfaces.\n  assert.doesNotMatch(resources.get('drawable/splash.xml'), /android:width|android:height/);
  assert.equal(resources.get('drawable-night/vow_splash_logo_source.xml'), splash);
  assert.match(splash, /vow_splash_artwork/);
});

test('all app icon resources remain exactly as before the splash repair', async () => {
  const baseline = JSON.parse(await readFile(new URL('branding/unchanged-icons.json', root), 'utf8'));
  for (const [path, hash] of Object.entries(baseline)) {
    const data = (await readFile(new URL(path, root), 'utf8')).replace(/\r\n/g, '\n');
    assert.equal(createHash('sha256').update(data).digest('hex'), hash, `${path} changed`);
  }
});

test('build refuses artwork drift instead of silently shipping a replacement', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'vow-brand-test-'));
  try {
    await mkdir(join(dir, 'branding'));
    await writeFile(join(dir, 'source.png'), 'incorrect artwork');
    await writeFile(join(dir, 'branding/manifest.json'), JSON.stringify({
      source: 'source.png', sourceSha256: 'not-the-approved-hash', files: {},
    }));
    await assert.rejects(verifyBrandAssets(dir), /VOW branding asset changed: source.png/);
  } finally {
    await rm(dir, { recursive: true });
  }
});


test('dark mode never inverts the splash wordmark against its white background', async () => {
  const css = await readFile(new URL('../src/index.css', import.meta.url), 'utf8');
  assert.match(
    css,
    /\[data-theme='dark'\] \.vow-brand-logo:not\(\.vow-splash-logo\) \{ filter: invert\(1\); \}/,
  );
});
