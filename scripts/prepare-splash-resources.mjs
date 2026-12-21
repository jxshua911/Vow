import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export async function verifyBrandAssets(base = root) {
  const manifest = JSON.parse(await readFile(resolve(base, 'branding/manifest.json'), 'utf8'));
  for (const [path, expected] of Object.entries({
    [manifest.source]: manifest.sourceSha256, ...manifest.files,
  })) {
    const actual = createHash('sha256').update(await readFile(resolve(base, path))).digest('hex');
    if (actual !== expected) {
      throw new Error(`VOW branding asset changed: ${path}. Restore the founder-approved source or regenerate with scripts/prepare-brand-assets.py after reviewing the artwork.`);
    }
  }
  return manifest;
}

const header = '<?xml version="1.0" encoding="utf-8"?>\n';
const logo = `${header}<layer-list xmlns:android="http://schemas.android.com/apk/res/android">\n    <item>\n        <bitmap android:src="@drawable/vow_splash_artwork" android:gravity="fill" android:filter="true" />\n    </item>\n</layer-list>\n`;
const fullScreen = `${header}<layer-list xmlns:android="http://schemas.android.com/apk/res/android">\n    <item android:drawable="@color/vow_splash_background" />\n    <item>\n        <bitmap android:src="@drawable/vow_splash_fullscreen" android:gravity="fill" android:filter="true" />\n    </item>\n</layer-list>\n`;

export function androidBrandResources() {
  const resources = new Map();
  for (const directory of ['drawable', 'drawable-night']) {
    resources.set(`${directory}/vow_splash_logo_source.xml`, logo);
    resources.set(`${directory}/ic_vow_splash.xml`, logo);
    resources.set(`${directory}/splash.xml`, fullScreen);
  }
  resources.set('values/vow_splash_colors.xml', `${header}<resources>\n    <color name="vow_splash_background">#F7F7F5</color>\n</resources>\n`);
  resources.set('values-night/vow_splash_colors.xml', `${header}<resources>\n    <color name="vow_splash_background">#111111</color>\n</resources>\n`);
  resources.set('drawable/vow_splash_logo.xml', logo);
  return resources;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await verifyBrandAssets();
  for (const [path, xml] of androidBrandResources()) {
    const outputPath = resolve(root, 'android/app/src/main/res', path);
    await mkdir(dirname(outputPath), { recursive: true });
    const existing = await readFile(outputPath, 'utf8').catch((error) => {
      if (error.code !== 'ENOENT') throw error;
      return null;
    });
    if (existing?.replace(/\r\n/g, '\n') === xml) continue;
    await writeFile(outputPath, xml);
  }
}
