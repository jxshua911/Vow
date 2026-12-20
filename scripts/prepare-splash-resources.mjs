import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Derived by prepare-brand-assets.py from the founder's supplied PNG.
// Keep the full supplied image proportional inside Android's square splash slot.
export async function verifyBrandAssets(base = root) {
  const manifest = JSON.parse(await readFile(resolve(base, 'branding/manifest.json'), 'utf8'));
  for (const [path, expected] of Object.entries({
    [manifest.source]: manifest.sourceSha256, ...manifest.files,
  })) {
    const actual = createHash('sha256').update(await readFile(resolve(base, path))).digest('hex');
    if (actual !== expected) {
      throw new Error(`VOW branding asset changed: ${path}. Restore the approved source or regenerate with scripts/prepare-brand-assets.py after reviewing the artwork.`);
    }
  }
  return manifest;
}

const header = '<?xml version="1.0" encoding="utf-8"?>\n';
const bitmap = (tint = '') => `${header}<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
    <item>
        <bitmap android:src="@drawable/vow_splash_artwork" android:gravity="fill" android:filter="true"${tint} />
    </item>
</layer-list>
`;

export function androidBrandResources() {
  const resources = new Map();
  // Android controls the drawable bounds; fixed inner sizes cause clipping.
  // The same resource name resolves to light artwork by day and the inverted artwork in drawable-night-nodpi.
  for (const directory of ['drawable', 'drawable-night']) {
    resources.set(`${directory}/vow_splash_logo_source.xml`, bitmap());
    resources.set(`${directory}/ic_vow_splash.xml`, bitmap());
    resources.set(`${directory}/splash.xml`, `${header}<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
    <item android:drawable="@color/vow_splash_background" />
    <item android:drawable="@drawable/vow_splash_logo_source" />
</layer-list>
`);
  }
  resources.set('values/vow_splash_colors.xml', `${header}<resources>
    <color name="vow_splash_background">#FFFFFF</color>
</resources>
`);
  resources.set('values-night/vow_splash_colors.xml', `${header}<resources>
    <color name="vow_splash_background">#101010</color>
</resources>
`);
  resources.set('drawable/vow_splash_logo.xml', bitmap());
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
    // AAPT may retain Windows read handles; avoid touching identical resources.
    if (existing?.replace(/\r\n/g, '\n') === xml) continue;
    await writeFile(outputPath, xml);
  }
}
