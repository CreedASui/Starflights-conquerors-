'use strict';

// Keep Electron APIs inside the isolated preload. Only the main process can
// send progress. The ordinary browser game has no updater or extra UI.
const { ipcRenderer } = require('electron');
let current = null;
let panel;

function size(bytes) {
  if (bytes < 1024) return Math.floor(bytes) + ' B';
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / 1048576).toFixed(1) + ' MB';
}

function paintDownload() {
  if (!panel) return;
  panel.hidden = !current;
  if (!current) return;
  const { version, percent, total, transferred, bytesPerSecond } = current;
  const bar = panel.querySelector('progress');
  const label = percent === 100 ? 'Finishing update' : 'Downloading update';
  panel.querySelector('strong').textContent = label + (version ? ' ' + version : '');
  panel.querySelector('b').textContent = percent == null ? '…' : Math.floor(percent) + '%';
  if (percent == null) bar.removeAttribute('value');
  else bar.value = percent;
  const details = [];
  if (Number.isFinite(transferred)) details.push(size(transferred) + (total > 0 ? ' of ' + size(total) : ''));
  if (bytesPerSecond > 0) details.push(size(bytesPerSecond) + '/s');
  panel.querySelector('small').textContent = details.join('  ·  ') || 'Preparing download';
}

ipcRenderer.on('game:update-progress', (_event, state) => {
  current = state;
  paintDownload();
});

window.addEventListener('DOMContentLoaded', () => {
  panel = document.createElement('aside');
  panel.id = 'updateDownload';
  panel.hidden = true;
  panel.innerHTML = `<strong role="status"></strong><b></b>
    <progress max="100" aria-label="Game update download"></progress><small></small>`;
  document.body.append(panel);
  paintDownload();
}, { once: true });
