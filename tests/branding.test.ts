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
  const logo = await readFile(new URL('public/vow-logo.png', root));
  assert.equal(logo.readUInt32BE(16), 967);
  assert.equal(logo.readUInt32BE(20), 294);
  for (const mode of ['light', 'dark']) {
    const splash = await readFile(new URL(`public/vow-splash-${mode}.webp`, root));
    assert.equal(createHash('sha256').update(splash).digest('hex'), manifest.files[`public/vow-splash-${mode}.webp`]);
    const source = await readFile(new URL(`assets/branding/vow-splash-${mode}-approved.webp`, root));
    assert.deepEqual(splash, source);
  }
});

test('native splash uses the matching light or dark artwork without stretching', async () => {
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
  // The full-screen image inherits the Android splash bounds without fixed inner dimensions.
  assert.doesNotMatch(resources.get('drawable/splash.xml'), /android:width|android:height/);
  assert.equal(resources.get('drawable-night/vow_splash_logo_source.xml'), splash);
  assert.match(splash, /vow_splash_artwork/);
  assert.match(resources.get('values/vow_splash_colors.xml'), /vow_splash_background.*#F7F7F5/s);
  assert.match(resources.get('values-night/vow_splash_colors.xml'), /vow_splash_background.*#111111/s);
  const lightArtwork = await readFile(new URL('android/app/src/main/res/drawable-nodpi/vow_splash_artwork.png', root));
  const darkArtwork = await readFile(new URL('android/app/src/main/res/drawable-night-nodpi/vow_splash_artwork.png', root));
  assert.equal(lightArtwork.readUInt32BE(16), darkArtwork.readUInt32BE(16));
  assert.equal(lightArtwork.readUInt32BE(20), darkArtwork.readUInt32BE(20));
  assert.notEqual(createHash('sha256').update(lightArtwork).digest('hex'), createHash('sha256').update(darkArtwork).digest('hex'));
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


test('light and dark splash assets are selected explicitly and native launch has one splash', async () => {
  const css = await readFile(new URL('../src/index.css', import.meta.url), 'utf8');
  const theme = await readFile(new URL('../src/lib/theme.tsx', import.meta.url), 'utf8');
  const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const capacitor = await readFile(new URL('../capacitor.config.ts', import.meta.url), 'utf8');
  assert.match(css, /\.vow-splash-overlay\[data-theme='dark'\] \{ background: #111111; \}/);
  assert.match(css, /\.vow-theme-splash\[data-theme='dark'\] \{ background: #111111; \}/);
  assert.match(theme, /theme === 'dark' \? '\/vow-splash-dark\.webp' : '\/vow-splash-light\.webp'/);
  assert.match(app, /SplashScreen\.hide\(\)/);
  assert.match(app, /useState\(\(\) => !Capacitor\.isNativePlatform\(\)\)/);
  assert.match(capacitor, /launchAutoHide: false/);
  assert.match(capacitor, /androidScaleType: 'CENTER_CROP'/);
  assert.match(css, /\.vow-splash-logo \{[^}]*width: 100%; height: 100%;[^}]*object-fit: contain/s);
  assert.doesNotMatch(app, /SplashOverlay.*Capacitor\.isNativePlatform/);
});
