/**
 * Desktop app project: wraps an exported Roar game with Electron, so GitHub can build
 * a Windows .exe, a Mac .dmg and a Linux AppImage for free. Pure functions (no browser needed).
 */
import type { RoarProject } from 'roar-engine';
import { slugify, type AppSettings } from './mobile';

export const ELECTRON = '^45.7.0';
export const ELECTRON_BUILDER = '^26.18.0';

function mainJs(p: RoarProject, s: AppSettings): string {
  const w = Math.max(320, p.game.width), h = Math.max(240, p.game.height);
  return `// ${s.appName} — desktop app made with Roar Engine.
// Opens the game in its own window. F11 = full screen, Esc leaves full screen.
const { app, BrowserWindow, Menu } = require('electron');
const path = require('node:path');

function createWindow() {
  const win = new BrowserWindow({
    width: ${w},
    height: ${h},
    useContentSize: true,
    backgroundColor: '#000000',
    title: ${JSON.stringify(s.appName)},
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadFile(path.join(__dirname, 'www', 'index.html'));
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') win.setFullScreen(!win.isFullScreen());
    if (input.key === 'Escape' && win.isFullScreen()) win.setFullScreen(false);
  });
  // Links open in the normal web browser, never inside the game window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    require('electron').shell.openExternal(url);
    return { action: 'deny' };
  });
}

Menu.setApplicationMenu(null);
app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
`;
}

function gamePage(p: RoarProject): string {
  const t = (p.name || 'Roar game').replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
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

const WORKFLOW = `# Builds your game as desktop apps on GitHub's computers (free).
# Open the "Actions" tab of your repository to watch it and download the results.
name: Build desktop apps

on:
  push:
    branches: [main, master]
  workflow_dispatch:

jobs:
  build:
    strategy:
      fail-fast: false
      matrix:
        include:
          - os: windows-latest
            name: windows-app
            files: dist/*.exe
          - os: macos-latest
            name: mac-app
            files: dist/*.dmg
          - os: ubuntu-latest
            name: linux-app
            files: dist/*.AppImage
    runs-on: \${{ matrix.os }}
    env:
      CSC_IDENTITY_AUTO_DISCOVERY: false   # no code signing (see GUIDE.md)
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm install
      - run: npx electron-builder --publish never
      - uses: actions/upload-artifact@v4
        with:
          name: \${{ matrix.name }}
          path: \${{ matrix.files }}
`;

export function desktopGuide(s: AppSettings): string {
  return `# ${s.appName} — desktop app project

Made with Roar Engine. This folder turns your game into apps for **Windows (.exe)**, **Mac (.dmg)**
and **Linux (AppImage)** using Electron (free, open source). The game itself is in the \`www\` folder.

## Build in the cloud with GitHub — free, any computer

1. Make a free account at https://github.com and create a **new repository**.
2. **Add file → Upload files**: drag in **everything** from this folder, including the hidden \`.github\` folder
   (Mac: Cmd+Shift+. shows hidden files; Windows: View → Show → Hidden items). Press **Commit changes**.
   No "Build desktop apps" in the Actions tab? Choose **Add file → Create new file**, name it
   \`.github/workflows/build-desktop.yml\` and paste in the text of that file from this folder.
3. Open **Actions** → "Build desktop apps" (about 5–10 minutes) → download **windows-app**, **mac-app** or **linux-app**.

## Opening the app the first time

The apps are not "signed" (signing certificates cost money), so the computer asks you to confirm once:
- **Windows:** "Windows protected your PC" → **More info** → **Run anyway**.
- **Mac:** open the .dmg, drag the app to Applications, open it; when macOS refuses, go to
  **System Settings → Privacy & Security** → **Open Anyway**.
- **Linux:** right-click the AppImage → Properties → allow running as a program, then double-click it.

F11 switches full screen on and off.

## Build on your own computer (advanced)

Install Node.js 22 or newer (https://nodejs.org), open a terminal in this folder and run:

\`\`\`
npm install
npm start        # try the game in a window
npm run dist     # make the app for this computer (in the dist folder)
\`\`\`

## Selling it later
Steam, the Microsoft Store and the Mac App Store need their own developer accounts and signed apps.
itch.io accepts these files as they are (and the web version too).

## What is inside
- \`www/\` your game · \`main.js\` the window · \`package.json\` app settings · \`build/icon.png\` the icon
- \`.github/workflows/build-desktop.yml\` the free cloud build
`;
}

export function desktopFiles(
  p: RoarProject,
  s: AppSettings,
  parts: { player: string; licences: string; icon: Uint8Array },
): Record<string, string | Uint8Array> {
  const name = slugify(s.appName);
  return {
    'package.json': JSON.stringify({
      name: `${name}-desktop`,
      productName: s.appName,
      version: s.version,
      description: `${s.appName} — made with Roar Engine`,
      author: 'Made with Roar Engine',
      main: 'main.js',
      private: true,
      scripts: { start: 'electron .', dist: 'electron-builder --publish never' },
      devDependencies: { electron: ELECTRON, 'electron-builder': ELECTRON_BUILDER },
      build: {
        appId: s.appId,
        productName: s.appName,
        directories: { output: 'dist', buildResources: 'build' },
        files: ['main.js', 'www/**/*'],
        win: { target: ['portable'] },
        mac: { target: ['dmg'], identity: null },
        linux: { target: ['AppImage'], category: 'Game' },
      },
    }, null, 2) + '\n',
    'main.js': mainJs(p, s),
    'www/index.html': gamePage(p),
    'www/project.js': `/* ${p.name} — made with Roar Engine */\nwindow.ROAR_PROJECT = ${JSON.stringify(p)};\n`,
    'www/roar-player.js': parts.player,
    'www/LICENSES.txt': parts.licences,
    'build/icon.png': parts.icon,
    '.github/workflows/build-desktop.yml': WORKFLOW,
    '.gitignore': 'node_modules/\ndist/\n',
    'GUIDE.md': desktopGuide(s),
  };
}
