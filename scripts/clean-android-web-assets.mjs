import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const androidDirectory = resolve(root, 'android/app/src/main/assets/public');

rmSync(androidDirectory, { recursive: true, force: true });
console.log('Removed previous generated Android web assets before Capacitor sync.');
