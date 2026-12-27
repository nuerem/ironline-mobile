// Emits the version/build environment used by the Android CI release pipeline.
// Usage: node tools/mobile/release-version.mjs >> "$GITHUB_ENV"
import fs from 'node:fs';

const pkg = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
const runNumber = Number.parseInt(process.env.GITHUB_RUN_NUMBER || '', 10);
if (!Number.isSafeInteger(runNumber) || runNumber < 1) {
  console.error('GITHUB_RUN_NUMBER must be a positive integer.');
  process.exit(1);
}
const versionName = String(pkg.version || '').trim();
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(versionName)) {
  console.error('package.json version must be a semantic major.minor.patch version.');
  process.exit(1);
}
if (versionName.length > 64) {
  console.error('package.json version is too long for Android.');
  process.exit(1);
}
console.log(`APP_VERSION_NAME=${versionName}`);
console.log(`APP_VERSION_CODE=${runNumber}`);
console.log(`APP_RELEASE_TAG=v${versionName}`);
