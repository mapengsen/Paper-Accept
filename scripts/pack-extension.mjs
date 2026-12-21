/**
 * Builds:
 *  1) dist/Accept-paper-chrome/  — Clean unpacked folder ready for Chrome "Load unpacked"
 *  2) dist/accept-paper-v<version>.zip — Clean release archive
 *
 * Strictly includes only runtime extension assets and excludes tests, reference folders, and git metadata.
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
const distDir = path.join(ROOT, 'dist');
const unpackedDir = path.join(distDir, 'Accept-paper-chrome');
const outZip = path.join(distDir, `accept-paper-v${manifest.version}.zip`);

const INCLUDE_PATHS = [
  'manifest.json',
  'LICENSE',
  '_locales',
  'assets',
  'pages',
  'src',
];

fs.rmSync(unpackedDir, { recursive: true, force: true });
fs.mkdirSync(unpackedDir, { recursive: true });

for (const rel of INCLUDE_PATHS) {
  const srcPath = path.join(ROOT, rel);
  const dstPath = path.join(unpackedDir, rel);
  fs.cpSync(srcPath, dstPath, { recursive: true });
}

if (fs.existsSync(outZip)) fs.rmSync(outZip);

if (process.platform === 'win32') {
  execFileSync('powershell.exe', [
    '-NoProfile',
    '-Command',
    `Compress-Archive -Path "${unpackedDir}\\*" -DestinationPath "${outZip}" -Force`,
  ]);
} else {
  execFileSync('zip', ['-r', outZip, '.'], { cwd: unpackedDir });
}

console.log(`Ready-to-load Chrome unpacked folder -> ${unpackedDir}`);
console.log(`Packaged extension zip               -> ${outZip}`);
