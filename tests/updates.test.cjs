'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function boot(response = 1) {
  const desktop = path.join(__dirname, '..', 'desktop');
  const updater = new EventEmitter(), contents = new EventEmitter();
  const calls = { checks: 0, installs: 0, dialogs: 0, progress: [], messages: [] };
  updater.checkForUpdates = async () => { calls.checks++; };
  updater.quitAndInstall = () => calls.installs++;
  contents.setWindowOpenHandler = () => {};
  contents.send = (name, value) => {
    assert.equal(name, 'game:update-progress');
    calls.messages.push(value);
  };
  const electron = {
    app: { commandLine: { appendSwitch() {} }, isPackaged: true, whenReady: () => ({ then: fn => fn() }), on() {} },
    protocol: { registerSchemesAsPrivileged() {}, handle() {} },
    Menu: { setApplicationMenu() {} },
    dialog: { showMessageBox: async () => { calls.dialogs++; return { response }; } },
    BrowserWindow: class extends EventEmitter {
      constructor(options) {
        super();
        assert.equal(options.webPreferences.preload, path.join(desktop, 'preload.js'));
        this.webContents = contents;
      }
      isDestroyed() { return false; }
      setProgressBar(value) { calls.progress.push(value); }
      loadURL() {}
    }
  };
  vm.runInNewContext(fs.readFileSync(path.join(desktop, 'main.js'), 'utf8'), {
    __dirname: desktop, console: { warn() {} }, setInterval(fn) { calls.check = fn; },
    require: name => name === 'electron' ? electron : name === 'electron-updater' ? { autoUpdater: updater } : require(name)
  });
  return { updater, calls, contents };
}

test('desktop reports real transfer progress, restores after reload, and respects Later', async () => {
  const { updater, calls, contents } = boot();
  assert.equal(calls.messages.length, 0);
  updater.emit('update-available', { version: '1.4' });
  assert.equal(calls.progress.at(-1), 2);
  updater.emit('download-progress', { transferred: 125, total: 500, bytesPerSecond: 35 });
  assert.equal(calls.progress.at(-1), .25);
  contents.emit('did-finish-load');
  assert.deepEqual({ ...calls.messages.at(-1) }, { version: '1.4', percent: 25, total: 500, transferred: 125, bytesPerSecond: 35 });
  calls.check();
  assert.equal(calls.checks, 1);
  updater.emit('update-downloaded', { version: '1.4' });
  await Promise.resolve();
  assert.equal(calls.dialogs, 1);
  assert.equal(calls.progress.at(-1), -1);
  assert.equal(calls.messages.at(-1), null);
  calls.check();
  assert.equal(calls.checks, 1);
  assert.equal(calls.installs, 0);
});
test('unknown totals, cancellation, failure, retry and Restart now', async () => {
  const { updater, calls } = boot(0);
  updater.emit('download-progress', { total: 0, transferred: 25 });
  assert.equal(calls.messages.at(-1).percent, null);
  updater.emit('update-cancelled');
  assert.equal(calls.progress.at(-1), -1);
  updater.emit('download-progress', { percent: 61 });
  assert.equal(calls.progress.at(-1), .61);
  updater.emit('error', new Error('offline'));
  assert.equal(calls.messages.at(-1), null);
  calls.check();
  assert.equal(calls.checks, 2);
  updater.emit('update-downloaded', { version: '2' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.installs, 1);
});
