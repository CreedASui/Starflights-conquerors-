/* Starflight Conquerors — desktop app shell (Electron).
   Opens the game in its own window, serves the game files through the app's own "game://" address
   (so models and textures load without a web server), and keeps the app up to date from GitHub releases. */
const { app, BrowserWindow, protocol, net, dialog, Menu } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');

// Graphics: on laptops with two graphics chips, ask for the fast one (Chromium otherwise starts on the power-saving
// chip). Vertical sync stays on; the frame-rate limit and the quality presets are in the game's own Settings.
// The game also asks WebGL for 'high-performance' itself and stops drawing while the window is hidden, which is
// why backgroundThrottling can stay off below (a match keeps running when the window is minimised).
// If Chromium ends up drawing without a graphics card (blocklisted or crashed driver), the menu says so (see __shell below).
// (No other Chromium switches: the remaining candidates are either already the default or can crash old drivers.)
app.commandLine.appendSwitch('force_high_performance_gpu');
protocol.registerSchemesAsPrivileged([{ scheme: 'game', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

let win = null;
function createWindow() {
  win = new BrowserWindow({
    width: 1600, height: 900, minWidth: 1024, minHeight: 640, backgroundColor: '#03050b', show: false,
    title: 'Starflight Conquerors', autoHideMenuBar: true, fullscreen: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  Menu.setApplicationMenu(null);
  win.once('ready-to-show', () => win.show());
  win.webContents.on('before-input-event', (ev, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') { if (!input.isAutoRepeat) win.setFullScreen(!win.isFullScreen()); ev.preventDefault(); }
    if (input.key === 'F12' && !app.isPackaged) win.webContents.toggleDevTools();
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));        // the game never opens other windows or sites
  win.webContents.on('will-navigate', (ev, url) => { if (!url.startsWith('game://app/')) ev.preventDefault(); });
  // A download can start before the page loads or survive a window reload.
  win.webContents.on('did-finish-load', () => {
    if (download) showDownload(download);
  });
  win.loadURL('game://app/index.html');
}

let download = null;
function showDownload(state) {
  download = state;
  if (!win || win.isDestroyed()) return;
  win.setProgressBar(state ? (state.percent == null ? 2 : state.percent / 100) : -1);
  win.webContents.send('game:update-progress', state);
}

// Update quietly in the background; ask before restarting so a match is never interrupted.
function checkForUpdates() {
  if (!app.isPackaged) return;
  let autoUpdater;
  try { ({ autoUpdater } = require('electron-updater')); } catch (e) { return; }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;                                  // if the player says "later", it installs when they close the game
  let ready = false;
  autoUpdater.on('update-available', info => {
    showDownload({ version: info.version, percent: null });
  });
  autoUpdater.on('download-progress', progress => {
    const { total, transferred, bytesPerSecond } = progress;
    const ratio = total > 0 && Number.isFinite(transferred)
      ? transferred * 100 / total : progress.percent;
    const percent = Number.isFinite(ratio) && (ratio > 0 || total > 0)
      ? Math.max(0, Math.min(100, ratio)) : null;
    showDownload({ version: download?.version, percent, total, transferred, bytesPerSecond });
  });
  autoUpdater.on('update-cancelled', () => showDownload(null));
  autoUpdater.on('error', e => {
    console.warn('update check failed:', e && e.message);
    if (download) showDownload(null);
  });
  autoUpdater.on('update-downloaded', async info => {
    ready = true;
    showDownload(null);
    if (!win || win.isDestroyed()) return;
    const r = await dialog.showMessageBox(win, {
      type: 'info', buttons: ['Restart now', 'Later'], defaultId: 1, cancelId: 1, title: 'Update ready',
      message: 'Starflight Conquerors ' + info.version + ' has been downloaded.',
      detail: 'Restart now to use it, or keep playing — it will be installed when you close the game.',
    });
    if (r.response === 0) autoUpdater.quitAndInstall();
  });
  function check() {
    if (!download && !ready) autoUpdater.checkForUpdates().catch(() => {});
  }
  check();
  setInterval(check, 2 * 60 * 60 * 1000);
}

// The page talks to the shell through its own address, so no preload script is needed and the window keeps its sandbox:
//   game://app/__shell/status      -> { software, fullscreen }  (software = no usable graphics card, Chromium draws on the CPU)
//   game://app/__shell/fullscreen  -> toggles the window's own fullscreen (the same as F11), so Esc stays a game key
// Only the "software" states count: a real card without WebGL 2 reports webgl2 'unavailable_off', and a switched-off
// feature is 'disabled_off'; neither means the game is drawn on the CPU.
function softwareRendering() {
  const s = app.getGPUFeatureStatus() || {};
  return ['webgl', 'webgl2', 'gpu_compositing'].some(k => /software/.test(String(s[k] || '')));
}
function shellReply(name) {
  if (name === 'fullscreen' && win && !win.isDestroyed()) win.setFullScreen(!win.isFullScreen());
  const body = { software: softwareRendering(), fullscreen: !!(win && !win.isDestroyed() && win.isFullScreen()) };
  return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}

app.whenReady().then(() => {
  protocol.handle('game', req => {
    const rel = decodeURIComponent(new URL(req.url).pathname);
    const shell = /^\/__shell\/(status|fullscreen)$/.exec(rel);
    if (shell) return shellReply(shell[1]);
    const file = path.normalize(path.join(ROOT, rel));
    if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return new Response('Not found', { status: 404 });   // never serve files outside the game folder
    return net.fetch(pathToFileURL(file).toString());
  });
  createWindow();
  checkForUpdates();
});
app.on('window-all-closed', () => app.quit());
