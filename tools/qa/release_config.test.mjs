// node --test tools/qa/release_config.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const PATCH_SCRIPT = fileURLToPath(new URL('../mobile/patch-android.mjs', import.meta.url));
const VERSION_SCRIPT = fileURLToPath(new URL('../mobile/release-version.mjs', import.meta.url));
const PKG = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'callofforces-release-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const android = join(dir, 'android');
  const values = join(android, 'app/src/main/res/values');
  mkdirSync(values, { recursive: true });
  const manifest = join(android, 'app/src/main/AndroidManifest.xml');
  const styles = join(values, 'styles.xml');
  const gradle = join(android, 'app/build.gradle');
  writeFileSync(manifest, `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <application android:allowBackup="true" android:label="@string/app_name">
        <activity android:name=".MainActivity" android:exported="true" android:configChanges="orientation|keyboardHidden">
        </activity>
    </application>
</manifest>
`);
  writeFileSync(styles, `<resources>
    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.DayNight.NoActionBar">
        <item name="windowActionBar">false</item>
    </style>
    <style name="AppTheme.NoActionBarLaunch" parent="AppTheme.NoActionBar">
        <item name="android:windowBackground">@drawable/splash</item>
    </style>
</resources>
`);
  writeFileSync(gradle, `apply plugin: 'com.android.application'

android {
    namespace "com.getcapacitor.myapp"
    compileSdk rootProject.ext.compileSdkVersion
    defaultConfig {
        applicationId "com.getcapacitor.app"
        minSdkVersion rootProject.ext.minSdkVersion
        targetSdkVersion rootProject.ext.targetSdkVersion
        versionCode 1
        versionName "1.0"
    }
    buildTypes {
        release {
            minifyEnabled false
            proguardFiles getDefaultProguardFile('proguard-android.txt'), 'proguard-rules.pro'
        }
    }
}
`);
  return { dir, android, manifest, styles, gradle };
}

test('CI workflow publishes signed GitHub releases with the persistent signing secrets', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/build-apk.yml', import.meta.url), 'utf8');
  assert.match(workflow, /^permissions:\n\s+contents: write$/m);
  for (const secret of ['ANDROID_KEYSTORE_BASE64', 'ANDROID_KEYSTORE_PASSWORD', 'ANDROID_KEY_ALIAS', 'ANDROID_KEY_PASSWORD']) {
    assert.match(workflow, new RegExp(`secrets\\.${secret}\\b`), secret);
  }
  assert.match(workflow, /node tools\/mobile\/release-version\.mjs >> "\$GITHUB_ENV"/);
  assert.match(workflow, /assembleDebug assembleRelease/);
  assert.match(workflow, /APKSIGNER" verify --verbose --print-certs/);
  assert.match(workflow, /CallOfForces-v2\.0\.0\.apk/);
  assert.match(workflow, /name: CallOfForces-v2\.0\.0-debug-apk/);
  assert.match(workflow, /name: CallOfForces-v2\.0\.0-release-apk/);
  assert.match(workflow, /gh release create "\$TAG"/);
  assert.match(workflow, /gh release upload "\$TAG".*--clobber/);
});

test('release version script emits monotonic Android version fields', () => {
  const run = spawnSync(process.execPath, [VERSION_SCRIPT], {
    env: { ...process.env, GITHUB_RUN_NUMBER: '42' },
    encoding: 'utf8',
  });
  assert.equal(run.status, 0, run.stderr);
  const fields = Object.fromEntries(run.stdout.trim().split('\n').map((line) => {
    const at = line.indexOf('=');
    return [line.slice(0, at), line.slice(at + 1)];
  }));
  assert.equal(fields.APP_VERSION_CODE, '42');
  assert.equal(fields.APP_VERSION_NAME, PKG.version);
  assert.equal(fields.APP_VERSION_NAME, '2.0.0');
  assert.equal(fields.APP_RELEASE_TAG, 'v2.0.0');
  assert.equal(fields.APP_RELEASE_TAG, `v${fields.APP_VERSION_NAME}`);

  const missing = spawnSync(process.execPath, [VERSION_SCRIPT], {
    env: { ...process.env, GITHUB_RUN_NUMBER: '' },
    encoding: 'utf8',
  });
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /GITHUB_RUN_NUMBER/);
});

test('Android patch stamps version, persistent signing and immersive config idempotently', (t) => {
  const files = fixture(t);
  const env = { ...process.env, APP_VERSION_NAME: '2.0.0', APP_VERSION_CODE: '42' };
  for (let pass = 0; pass < 2; pass++) {
    const run = spawnSync(process.execPath, [PATCH_SCRIPT], { cwd: files.dir, env, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
  }

  const gradle = readFileSync(files.gradle, 'utf8');
  assert.match(gradle, /versionCode 42\n/);
  assert.match(gradle, /versionName "2\.0\.0"\n/);
  assert.equal((gradle.match(/signingConfigs\s*\{/g) || []).length, 1);
  assert.equal((gradle.match(/signingConfig signingConfigs\.release/g) || []).length, 1);
  assert.match(gradle, /storeFile file\(System\.getenv\("ANDROID_KEYSTORE_FILE"\)\)/);
  assert.match(gradle, /storeType "PKCS12"/);
  assert.match(gradle, /storePassword System\.getenv\("ANDROID_KEYSTORE_PASSWORD"\)/);
  assert.match(gradle, /keyAlias System\.getenv\("ANDROID_KEY_ALIAS"\)/);
  assert.match(gradle, /keyPassword System\.getenv\("ANDROID_KEY_PASSWORD"\)/);
  assert.match(gradle, /if \(System\.getenv\("ANDROID_KEYSTORE_FILE"\)\) \{\s+signingConfig signingConfigs\.release/);

  const manifest = readFileSync(files.manifest, 'utf8');
  assert.match(manifest, /android\.permission\.VIBRATE/);
  assert.match(manifest, /android:hardwareAccelerated="true"/);
  assert.match(manifest, /android:largeHeap="true"/);
  assert.match(manifest, /android:screenOrientation="sensorLandscape"/);

  const styles = readFileSync(files.styles, 'utf8');
  assert.match(styles, /windowLayoutInDisplayCutoutMode">shortEdges/);
  assert.match(styles, /windowFullscreen">true/);

  const java = join(files.android, 'app/src/main/java/com/gab/callofforces/MainActivity.java');
  assert.equal(existsSync(java), true);
  const javaSource = readFileSync(java, 'utf8');
  assert.match(javaSource, /package com\.gab\.callofforces;/);
  assert.match(javaSource, /applyImmersive\(\)/);
  assert.match(javaSource, /setOverScrollMode\(View\.OVER_SCROLL_NEVER\)/);
  assert.match(javaSource, /setOnLongClickListener/);
  assert.match(javaSource, /LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES/);
  assert.equal(existsSync(join(files.android, 'app/src/main/java/com/callofforces/mobile/MainActivity.java')), false);

  const bad = spawnSync(process.execPath, [PATCH_SCRIPT], {
    cwd: files.dir, env: { ...env, APP_VERSION_CODE: '0' }, encoding: 'utf8',
  });
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /Invalid APP_VERSION_CODE/);
  assert.match(readFileSync(files.gradle, 'utf8'), /versionCode 42\n/, 'invalid version must not rewrite Gradle');
});
