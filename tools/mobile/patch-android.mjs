// Patches the Capacitor-generated Android shell for a landscape, immersive, haptic mobile build.
// Run after `npx cap add android` / `npx cap sync android` in CI or locally.
import fs from 'node:fs';
import path from 'node:path';

const root = 'android';
const manifestPath = path.join(root, 'app/src/main/AndroidManifest.xml');
let manifest = fs.readFileSync(manifestPath, 'utf8');
// Haptics need VIBRATE; insert before <application> so the manifest stays valid even without
// any pre-existing self-closing <uses-permission /> elements.
if (!/android\.permission\.VIBRATE/.test(manifest)) {
  if (/<application\b/.test(manifest)) {
    manifest = manifest.replace(/(<application\b)/, '    <uses-permission android:name="android.permission.VIBRATE" />\n    $1');
  } else {
    throw new Error('AndroidManifest.xml has no <application> element');
  }
}
let patchedApp = false;
manifest = manifest.replace(/<application\b([^>]*)>/, (all, attrs) => {
  patchedApp = true;
  let next = attrs;
  if (!/android:hardwareAccelerated=/.test(next)) next += '\n        android:hardwareAccelerated="true"';
  if (!/android:largeHeap=/.test(next)) next += '\n        android:largeHeap="true"';
  return `<application${next}>`;
});
if (!patchedApp) throw new Error('AndroidManifest.xml has no <application> element');
let patchedActivity = false;
manifest = manifest.replace(/<activity\b([^>]*)>/, (all, attrs) => {
  patchedActivity = true;
  let next = attrs;
  if (!/android:screenOrientation=/.test(next)) next += '\n            android:screenOrientation="sensorLandscape"';
  if (!/android:hardwareAccelerated=/.test(next)) next += '\n            android:hardwareAccelerated="true"';
  return `<activity${next}>`;
});
if (!patchedActivity) throw new Error('AndroidManifest.xml has no <activity> element');
fs.writeFileSync(manifestPath, manifest);

const javaPackage = 'com.gab.callofforces';
const javaRel = `${javaPackage.replace(/\./g, '/')}/MainActivity.java`;
const javaPath = path.join(root, 'app/src/main/java', javaRel);
// Remove the legacy upstream package if a previously synced tree still carries it.
const legacyJava = path.join(root, 'app/src/main/java/com/callofforces/mobile/MainActivity.java');
if (legacyJava !== javaPath) fs.rmSync(legacyJava, { force: true });
fs.mkdirSync(path.dirname(javaPath), { recursive: true });
fs.writeFileSync(javaPath, `package ${javaPackage};

import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  @Override
  public void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    applyImmersive();
    applyWebViewLock();
  }

  @Override
  public void onWindowFocusChanged(boolean hasFocus) {
    super.onWindowFocusChanged(hasFocus);
    if (hasFocus) {
      applyImmersive();
      applyWebViewLock();
    }
  }

  // Disable Android WebView overscroll glow, scrollbars, long-press selection and text zoom so
  // the full-screen game canvas behaves like a native app rather than a web page.
  private void applyWebViewLock() {
    try {
      WebView webView = getBridge().getWebView();
      if (webView == null) return;
      webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
      webView.setVerticalScrollBarEnabled(false);
      webView.setHorizontalScrollBarEnabled(false);
      webView.setNestedScrollingEnabled(false);
      webView.setLongClickable(false);
      webView.setHapticFeedbackEnabled(false);
      webView.setOnLongClickListener(v -> true);
      webView.setBackgroundColor(Color.BLACK);
    } catch (RuntimeException ignored) {
      // Bridge is not attached yet; the next focus change retries.
    }
  }

  @SuppressWarnings("deprecation")
  private void applyImmersive() {
    Window window = getWindow();
    window.setStatusBarColor(Color.TRANSPARENT);
    window.setNavigationBarColor(Color.TRANSPARENT);
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      WindowManager.LayoutParams params = window.getAttributes();
      params.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
      window.setAttributes(params);
    }
    window.getDecorView().setSystemUiVisibility(
        View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            | View.SYSTEM_UI_FLAG_FULLSCREEN
            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
  }
}
`);

// Keep the launcher label on-brand even if a custom strings.xml was synced from an older tree.
const stringsPath = path.join(root, 'app/src/main/res/values/strings.xml');
if (fs.existsSync(stringsPath)) {
  let strings = fs.readFileSync(stringsPath, 'utf8');
  if (/<string name="app_name">[^<]*<\/string>/.test(strings)) {
    strings = strings.replace(/<string name="app_name">[^<]*<\/string>/, '<string name="app_name">Call of Forces</string>');
  }
  if (!/<string name="app_name">/.test(strings)) {
    strings = strings.replace(/<resources>/, '<resources>\n    <string name="app_name">Call of Forces</string>');
  }
  fs.writeFileSync(stringsPath, strings);
}
const stylesPath = path.join(root, 'app/src/main/res/values/styles.xml');
let styles = fs.readFileSync(stylesPath, 'utf8');
styles = styles.replace(/(<style name="AppTheme\.NoActionBar"[^>]*>)([\s\S]*?)(<\/style>)/, (all, open, body, close) => {
  let extra = '';
  if (!body.includes('windowLayoutInDisplayCutoutMode')) extra += '\n        <item name="android:windowLayoutInDisplayCutoutMode">shortEdges</item>';
  if (!body.includes('windowFullscreen')) extra += '\n        <item name="android:windowFullscreen">true</item>';
  if (!body.includes('windowActionModeOverlay')) extra += '\n        <item name="android:windowActionModeOverlay">true</item>';
  return open + body + extra + '\n    ' + close;
});
styles = styles.replace(/(<style name="AppTheme\.NoActionBarLaunch"[^>]*>)([\s\S]*?)(<\/style>)/, (all, open, body, close) => {
  let extra = '';
  if (!body.includes('windowLayoutInDisplayCutoutMode')) extra += '\n        <item name="android:windowLayoutInDisplayCutoutMode">shortEdges</item>';
  if (!body.includes('windowFullscreen')) extra += '\n        <item name="android:windowFullscreen">true</item>';
  return open + body + extra + '\n    ' + close;
});
fs.writeFileSync(stylesPath, styles);

// Stamp the CI version and a persistent release signing config into the generated module.
const buildGradlePath = path.join(root, 'app/build.gradle');
let buildGradle = fs.readFileSync(buildGradlePath, 'utf8');
const appVersionName = process.env.APP_VERSION_NAME || '2.0.0';
const appVersionCode = process.env.APP_VERSION_CODE || '1';
if (!/^[0-9A-Za-z][0-9A-Za-z._-]{0,63}$/.test(appVersionName)) {
  throw new Error(`Invalid APP_VERSION_NAME: ${appVersionName}`);
}
if (!/^[1-9]\d{0,8}$/.test(appVersionCode)) {
  throw new Error(`Invalid APP_VERSION_CODE: ${appVersionCode}`);
}
if (!/versionCode\s+\d+/.test(buildGradle)) throw new Error('app/build.gradle has no versionCode');
if (!/versionName\s+"[^"]*"/.test(buildGradle)) throw new Error('app/build.gradle has no versionName');
buildGradle = buildGradle
  .replace(/versionCode\s+\d+/, `versionCode ${appVersionCode}`)
  .replace(/versionName\s+"[^"]*"/, `versionName "${appVersionName}"`);
if (!/signingConfigs\s*\{/.test(buildGradle)) {
  if (!/android\s*\{/.test(buildGradle)) throw new Error('app/build.gradle has no android block');
  const signing = `    signingConfigs {
        release {
            if (System.getenv("ANDROID_KEYSTORE_FILE")) {
                storeFile file(System.getenv("ANDROID_KEYSTORE_FILE"))
                storeType "PKCS12"
                storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias System.getenv("ANDROID_KEY_ALIAS")
                keyPassword System.getenv("ANDROID_KEY_PASSWORD")
            }
        }
    }
`;
  buildGradle = buildGradle.replace(/android\s*\{/, (match) => `${match}\n${signing}`);
}
if (!/signingConfig\s+signingConfigs\.release/.test(buildGradle)) {
  let patchedRelease = false;
  buildGradle = buildGradle.replace(/(buildTypes\s*\{\s*release\s*\{)/, (match) => {
    patchedRelease = true;
    return `${match}
            if (System.getenv("ANDROID_KEYSTORE_FILE")) {
                signingConfig signingConfigs.release
            }`;
  });
  if (!patchedRelease) throw new Error('app/build.gradle has no release buildType');
}
fs.writeFileSync(buildGradlePath, buildGradle);
