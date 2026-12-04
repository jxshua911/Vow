import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');

test('Capacitor waits for the app to dismiss native splash', () => {
  const config = read('capacitor.config.ts');
  assert.match(config, /launchAutoHide:\s*false/);
});

test('Android 12+ uses a square branded splash artwork', () => {
  const styles = read('android/app/src/main/res/values-v31/styles.xml');
  assert.match(styles, /windowSplashScreenAnimatedIcon[^]*@drawable\/vow_splash_artwork/);
  assert.doesNotMatch(styles, /vow_splash_logo_source/);
  assert.doesNotMatch(styles, /@drawable\/splash/);
});

test('light and dark splash artwork use matching square canvas colors', () => {
  const light = read('android/app/src/main/res/drawable/vow_splash_artwork.xml');
  const dark = read('android/app/src/main/res/drawable-night/vow_splash_artwork.xml');
  assert.match(light, /108dp/);
  assert.match(light, /#FFFFFF/);
  assert.match(light, /#FF000000/);
  assert.match(dark, /108dp/);
  assert.match(dark, /#000000/);
  assert.match(dark, /#FFFFFFFF/);
});

test('legacy splash keeps a bounded 220dp wordmark', () => {
  const light = read('android/app/src/main/res/drawable/vow_splash_logo_source.xml');
  assert.match(light, /android:width="220dp"/);
  assert.doesNotMatch(light, /android:width="256dp"/);
});
