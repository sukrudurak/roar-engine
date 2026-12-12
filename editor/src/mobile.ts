/**
 * Phone app project: wraps an exported Roar game with Capacitor, so it can become
 * an Android app (.apk) and an iPhone app. Pure functions (no browser needed), so the
 * same code is used by the editor and by the automatic build check on GitHub.
 */
import type { RoarProject } from 'roar-engine';

/** Capacitor version the app projects use (checked by the mobile build workflow). */
export const CAPACITOR = '^8.7.1';
export const CAPACITOR_ASSETS = '^3.0.5';

export interface AppSettings {
  /** Name under the icon, e.g. "Lion Leap". */
  appName: string;
  /** Unique id like com.yourname.lionleap (letters, numbers, dots). */
  appId: string;
  version: string;
}

export const slugify = (s: string) => s.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'game';

/** A safe default app id from the game name. */
export function defaultAppId(name: string): string {
  const part = name.toLowerCase().replace(/[^a-z0-9]+/g, '').replace(/^[0-9]+/, '') || 'game';
  return `com.roarengine.${part.slice(0, 30)}`;
}

/** Problems with an app id, in plain words (empty = fine). */
export function checkAppId(id: string): string {
  if (!/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(id))
    return 'Use at least two parts separated by dots, each starting with a letter, e.g. com.yourname.mygame (no spaces or dashes).';
  return '';
}

function gamePage(p: RoarProject): string {
  const t = (p.name || 'Roar game').replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no">
<title>${t}</title>
<style>
  html, body { margin: 0; height: 100%; background: #000; overflow: hidden; }
  #game { width: 100vw; height: 100vh; display: flex; align-items: center; justify-content: center; color: #fff; font: 16px system-ui, sans-serif; }
</style>
</head>
<body>
<div id="game"></div>
<script src="project.js"></script>
<script src="roar-player.js"></script>
</body>
</html>
`;
}

const WORKFLOW = `# Builds your game as phone apps on GitHub's computers (free).
# Open the "Actions" tab of your repository to watch it and download the results.
name: Build apps

on:
  push:
    branches: [main, master]
  workflow_dispatch:

jobs:
  android:
    name: Android app (.apk)
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: 21
      - name: Keep Android downloads between builds (fewer requests to Maven Central)
        uses: actions/cache@v4
        with:
          path: |
            ~/.gradle/caches
            ~/.gradle/wrapper
          key: roar-gradle-capacitor8-v1
      - name: Install (tries again if a download times out)
        run: |
          for wait in 20 60 0; do npm install && break; [ "$wait" = 0 ] && exit 1; echo "npm install failed (a download timed out), trying again in $wait seconds…"; sleep $wait; done
      - run: npx cap add android
      - name: App icon and splash screen
        run: npx capacitor-assets generate --android
        continue-on-error: true
      - run: npx cap sync android
      - name: Build the app (tries again if a download server is busy)
        working-directory: android
        run: |
          # Maven Central sometimes answers "429 Too Many Requests": wait longer each time.
          for wait in 60 120 240 0; do
            ./gradlew assembleDebug --no-daemon && exit 0
            [ "$wait" = 0 ] && break
            echo "Build failed (a download server may be busy), trying again in $wait seconds…"; sleep $wait
          done
          exit 1
      - uses: actions/upload-artifact@v4
        with:
          name: android-app
          path: android/app/build/outputs/apk/debug/app-debug.apk

  iphone-check:
    name: iPhone app (test build for the simulator)
    runs-on: macos-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - name: Install (tries again if a download times out)
        run: |
          for wait in 20 60 0; do npm install && break; [ "$wait" = 0 ] && exit 1; echo "npm install failed (a download timed out), trying again in $wait seconds…"; sleep $wait; done
      - run: npx cap add ios
      - name: App icon and splash screen
        run: npx capacitor-assets generate --ios
        continue-on-error: true
      - run: npx cap sync ios
      - name: Build for the iPhone simulator (no Apple account needed)
        run: >
          xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Debug
          -sdk iphonesimulator -destination 'generic/platform=iOS Simulator'
          -derivedDataPath build CODE_SIGNING_ALLOWED=NO build
      - run: cd build/Build/Products/Debug-iphonesimulator && zip -qr ../../../../iphone-simulator-app.zip App.app
      - uses: actions/upload-artifact@v4
        with:
          name: iphone-simulator-app
          path: iphone-simulator-app.zip
`;

function codemagic(s: AppSettings): string {
  return `# Codemagic (https://codemagic.io): builds a real iPhone app and sends it to TestFlight.
# Needs a paid Apple Developer Program membership and an App Store Connect API key
# added in Codemagic (Teams/Personal settings -> Integrations -> Developer Portal).
# Personal Codemagic accounts get free macOS build minutes every month.
workflows:
  ios-testflight:
    name: iPhone app to TestFlight
    max_build_duration: 60
    integrations:
      app_store_connect: YOUR_API_KEY_NAME   # the name you gave the key in Codemagic
    environment:
      node: 22
      ios_signing:
        distribution_type: app_store
        bundle_identifier: ${s.appId}
    scripts:
      - npm install
      - npx cap add ios
      - npx capacitor-assets generate --ios || true
      - npx cap sync ios
      - xcode-project use-profiles
      - xcode-project build-ipa --project "ios/App/App.xcodeproj" --scheme "App"
    artifacts:
      - build/ios/ipa/*.ipa
    publishing:
      app_store_connect:
        auth: integration
        submit_to_testflight: true

  android-release:
    name: Android app bundle for Google Play
    max_build_duration: 60
    environment:
      node: 22
      java: 21
      android_signing:
        - YOUR_KEYSTORE_NAME    # upload your keystore in Codemagic first
    scripts:
      - npm install
      - npx cap add android
      - npx capacitor-assets generate --android || true
      - npx cap sync android
      - cd android && ./gradlew bundleRelease
    artifacts:
      - android/app/build/outputs/**/*.aab
`;
}

export function guideText(p: RoarProject, s: AppSettings): string {
  return `# ${s.appName} — phone app project

Made with Roar Engine. This folder turns your game into an Android app and an iPhone app
using Capacitor (free, open source). The game itself is in the \`www\` folder.

App id: \`${s.appId}\` · version ${s.version}

## The easy way (any computer): build in the cloud with GitHub — free

1. Make a free account at https://github.com and create a **new repository**.
2. In the repository choose **Add file → Upload files** and drag in **everything** from this folder,
   including the hidden \`.github\` folder (Mac: press Cmd+Shift+. to show hidden files;
   Windows: View → Show → Hidden items). Press **Commit changes**.
3. Open the **Actions** tab. If GitHub asks, allow workflows to run. "Build apps" starts by itself.
   No "Build apps"? The hidden folder was not uploaded: choose **Add file → Create new file**, name it
   \`.github/workflows/build-apps.yml\` and paste in the text of that file from this folder.
4. Wait for the green tick (about 5–15 minutes), open the run and download:
   - **android-app** → unzip → \`app-debug.apk\`
   - **iphone-simulator-app** → a test build that proves the iPhone version works

### Put the Android app on a phone
Send \`app-debug.apk\` to the phone (email, Google Drive or USB cable), open it and allow
"Install unknown apps" for the app you opened it with. This is a test version: perfect for
yourself, friends and classmates.

### Put the iPhone app on an iPhone
Apple only lets signed apps onto real iPhones:
- **Free, own iPhone, on a Mac:** see "On your own computer" below (a free Apple account works for 7 days at a time).
- **TestFlight / App Store:** needs the Apple Developer Program (99 USD a year; schools and colleges can ask Apple
  for a fee waiver). Then use \`codemagic.yaml\` with Codemagic, which builds on Macs in the cloud
  (personal accounts get free minutes every month) — no Mac needed.
- **Free today on any iPhone:** export the game as a **Web game with the Installable app** option, put it online
  and choose "Add to Home Screen" in Safari.

## On your own computer (advanced)

You need Node.js 22 or newer (https://nodejs.org).

**Android (Windows, Mac or Linux):** install Android Studio (https://developer.android.com/studio), then in this folder:

\`\`\`
npm install
npx cap add android
npx capacitor-assets generate --android
npx cap sync android
npx cap open android
\`\`\`
Android Studio opens: plug in your phone (with USB debugging on) or start an emulator and press ▶ Run.

**iPhone (Mac only):** install Xcode from the App Store, then:

\`\`\`
npm install
npx cap add ios
npx capacitor-assets generate --ios
npx cap sync ios
npx cap open ios
\`\`\`
In Xcode choose the App target → Signing & Capabilities → your Team (your Apple account),
plug in the iPhone and press ▶ Run.

## Google Play and the App Store

- **Google Play:** a Google Play developer account costs 25 USD once. Build a signed app bundle (.aab):
  in Android Studio Build → Generate Signed Bundle, or the \`android-release\` workflow in \`codemagic.yaml\`.
- **App Store:** the Apple Developer Program costs 99 USD a year. Use the \`ios-testflight\` workflow in \`codemagic.yaml\`,
  or Xcode Product → Archive on a Mac.

## Changing the game later
Export again from the Roar Engine editor and replace the files in \`www\` (or upload the new zip to GitHub).

## What is inside
- \`www/\` your game (index.html, project.js, roar-player.js, LICENSES.txt)
- \`package.json\`, \`capacitor.config.json\` the app settings
- \`assets/\` the app icon and splash picture
- \`.github/workflows/build-apps.yml\` the free cloud build
- \`codemagic.yaml\` store builds with Codemagic
`;
}

/** All files of the phone app project (paths inside the zip folder). */
export function mobileFiles(
  p: RoarProject,
  s: AppSettings,
  parts: { player: string; licences: string; icon: Uint8Array; splash: Uint8Array },
): Record<string, string | Uint8Array> {
  const name = slugify(s.appName);
  return {
    'package.json': JSON.stringify({
      name: `${name}-app`,
      version: s.version,
      private: true,
      description: `${s.appName} — made with Roar Engine`,
      scripts: { sync: 'cap sync', android: 'cap open android', ios: 'cap open ios' },
      dependencies: { '@capacitor/core': CAPACITOR, '@capacitor/android': CAPACITOR, '@capacitor/ios': CAPACITOR },
      devDependencies: { '@capacitor/cli': CAPACITOR, '@capacitor/assets': CAPACITOR_ASSETS },
    }, null, 2) + '\n',
    'capacitor.config.json': JSON.stringify({
      appId: s.appId,
      appName: s.appName,
      webDir: 'www',
      backgroundColor: '#000000',
      android: { allowMixedContent: false },
      ios: { contentInset: 'never' },
    }, null, 2) + '\n',
    'www/index.html': gamePage(p),
    'www/project.js': `/* ${p.name} — made with Roar Engine */\nwindow.ROAR_PROJECT = ${JSON.stringify(p)};\n`,
    'www/roar-player.js': parts.player,
    'www/LICENSES.txt': parts.licences,
    'assets/icon-only.png': parts.icon,
    'assets/splash.png': parts.splash,
    'assets/splash-dark.png': parts.splash,
    '.github/workflows/build-apps.yml': WORKFLOW,
    'codemagic.yaml': codemagic(s),
    '.gitignore': 'node_modules/\nandroid/\nios/\nbuild/\n',
    'GUIDE.md': guideText(p, s),
  };
}
