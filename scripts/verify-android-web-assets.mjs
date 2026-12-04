import { readdirSync, readFileSync, statSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const distDirectory = resolve(root, 'dist');
const androidDirectory = resolve(root, 'android/app/src/main/assets/public');

function listFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) return listFiles(path);
    if (entry.isFile()) return [path];
    return [];
  });
}

if (!statSync(distDirectory, { throwIfNoEntry: false })?.isDirectory()) {
  throw new Error('Vite output is missing; run the production build before verifying Android assets.');
}

if (!statSync(androidDirectory, { throwIfNoEntry: false })?.isDirectory()) {
  throw new Error('Capacitor Android assets are missing; run `npx cap sync android` before verification.');
}

const files = listFiles(distDirectory);
if (files.length === 0) throw new Error('Vite output contains no files.');
const sourcePaths = new Set(files.map((path) => relative(distDirectory, path).split(sep).join('/')));

for (const sourcePath of files) {
  const assetPath = resolve(androidDirectory, relative(distDirectory, sourcePath));
  const assetRelativePath = relative(androidDirectory, assetPath);
  if (assetRelativePath.startsWith(`..${sep}`) || assetRelativePath === '..') {
    throw new Error(`Vite output path escapes the Android asset directory: ${sourcePath}`);
  }
  const source = readFileSync(sourcePath);
  let packaged;
  try {
    packaged = readFileSync(assetPath);
  } catch {
    throw new Error(`Android assets are missing Vite output file: ${relative(distDirectory, sourcePath)}`);
  }
  if (!source.equals(packaged)) {
    throw new Error(`Android asset differs from Vite output: ${relative(distDirectory, sourcePath)}`);
  }
}

const staleBundles = listFiles(androidDirectory)
  .map((path) => relative(androidDirectory, path).split(sep).join('/'))
  .filter((path) => /^assets\/.*\.(?:js|css)$/.test(path) && !sourcePaths.has(path));
if (staleBundles.length > 0) {
  throw new Error(`Android assets contain stale JavaScript or CSS bundles: ${staleBundles.join(', ')}`);
}

const html = readFileSync(resolve(distDirectory, 'index.html'), 'utf8');
const references = [...html.matchAll(/(?:src|href)=["']([^"']+)["']/g)]
  .map((match) => match[1])
  .filter((reference) => reference.startsWith('./assets/'));

for (const reference of references) {
  const assetPath = reference.slice(2).split(/[?#]/, 1)[0];
  if (!sourcePaths.has(assetPath)) {
    throw new Error(`Vite index.html references a missing bundle: ${reference}`);
  }
}

if (!references.some((reference) => /\.js(?:\?|$)/.test(reference))) {
  throw new Error('Vite index.html does not reference a JavaScript bundle under ./assets/.');
}
if (!references.some((reference) => /\.css(?:\?|$)/.test(reference))) {
  throw new Error('Vite index.html does not reference a CSS bundle under ./assets/.');
}

console.log(`Verified ${files.length} Vite output files match the Capacitor Android web assets.`);
