/* Starflight Conquerors — desktop app shell (Electron).
   Opens the game in its own window, serves the game files through the app's own "game://" address
   (so models and textures load without a web server), and keeps the app up to date from GitHub releases. */
const { app, BrowserWindow, protocol, net, dialog, Menu } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
protocol.registerSchemesAsPrivileged([{ scheme: 'game', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

let win = null;
function createWindow() {
  win = new BrowserWindow({
    width: 1600, height: 900, minWidth: 1024, minHeight: 640, backgroundColor: '#03050b', show: false,
    title: 'Starflight Conquerors', autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  Menu.setApplicationMenu(null);
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  win.webContents.on('before-input-event', (ev, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') { win.setFullScreen(!win.isFullScreen()); ev.preventDefault(); }
    if (input.key === 'F12' && !app.isPackaged) win.webContents.toggleDevTools();
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));        // the game never opens other windows or sites
  win.webContents.on('will-navigate', (ev, url) => { if (!url.startsWith('game://app/')) ev.preventDefault(); });
  win.loadURL('game://app/index.html');
}

// Update quietly in the background; ask before restarting so a match is never interrupted.
function checkForUpdates() {
  if (!app.isPackaged) return;
  let autoUpdater;
  try { ({ autoUpdater } = require('electron-updater')); } catch (e) { return; }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;                                  // if the player says "later", it installs when they close the game
  autoUpdater.on('error', e => console.warn('update check failed:', e && e.message));
  autoUpdater.on('update-downloaded', async info => {
    if (!win || win.isDestroyed()) return;
    const r = await dialog.showMessageBox(win, {
      type: 'info', buttons: ['Restart now', 'Later'], defaultId: 1, cancelId: 1, title: 'Update ready',
      message: 'Starflight Conquerors ' + info.version + ' has been downloaded.',
      detail: 'Restart now to use it, or keep playing — it will be installed when you close the game.',
    });
    if (r.response === 0) autoUpdater.quitAndInstall();
  });
  autoUpdater.checkForUpdates().catch(() => {});
  setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 2 * 60 * 60 * 1000);
}

app.whenReady().then(() => {
  protocol.handle('game', req => {
    const rel = decodeURIComponent(new URL(req.url).pathname);
    const file = path.normalize(path.join(ROOT, rel));
    if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return new Response('Not found', { status: 404 });   // never serve files outside the game folder
    return net.fetch(pathToFileURL(file).toString());
  });
  createWindow();
  checkForUpdates();
});
app.on('window-all-closed', () => app.quit());
