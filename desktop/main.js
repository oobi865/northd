// NorthD desktop shell (Electron). Bundles the NorthD web app + its local server.
// The server (server/server.js) resolves paths from its own location, so the whole
// app/ server/ web folders are shipped side-by-side (asar:false).
const { app, BrowserWindow } = require('electron');
const path = require('node:path');

let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({ width: 1280, height: 820, show: false });
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.loadURL('http://127.0.0.1:8787/NorthD/');
  return mainWindow;
}

app.whenReady().then(() => {
  try {
    // Start the bundled NorthD server in this process (Electron main runs on Node).
    // Packaged builds place server/ next to main.js; a dev checkout keeps it one level up.
    const candidates = [
      path.join(__dirname, 'server', 'server.js'),
      path.join(__dirname, '..', 'server', 'server.js'),
    ];
    const entry = candidates.find((p) => require('node:fs').existsSync(p));
    if (!entry) throw new Error('server/server.js was not found next to the app');
    require(entry);
  } catch (e) {
    console.error('Failed to start bundled server:', e && e.message);
  }
  createWindow();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
