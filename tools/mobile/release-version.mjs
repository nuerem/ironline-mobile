// Emits the version/build environment used by the Android CI release pipeline.
// Usage: node tools/mobile/release-version.mjs >> "$GITHUB_ENV"
import fs from 'node:fs';

const pkg = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
const runNumber = Number.parseInt(process.env.GITHUB_RUN_NUMBER || '', 10);
if (!Number.isSafeInteger(runNumber) || runNumber < 1) {
  console.error('GITHUB_RUN_NUMBER must be a positive integer.');
  process.exit(1);
}
const base = String(pkg.version || '1.0.0').split('.');
if (base.length < 2 || !base.slice(0, 2).every((part) => /^\d+$/.test(part))) {
  console.error('package.json version must start with major.minor.');
  process.exit(1);
}
const versionName = `${base[0]}.${base[1]}.${runNumber}`;
if (versionName.length > 64) {
  console.error('Generated versionName is too long for Android.');
  process.exit(1);
}
console.log(`APP_VERSION_NAME=${versionName}`);
console.log(`APP_VERSION_CODE=${runNumber}`);
console.log(`APP_RELEASE_TAG=v${versionName}`);
