/* Driftpage — desktop (PC) shell.
   Loads the same web build from ../ so there is only one codebase.
   Run:   cd electron && npm install && npm start
   Build: npm run dist         (installers land in electron/release/) */
const { app, BrowserWindow, Menu, shell, dialog, ipcMain } = require('electron');
const path = require('node:path');

const APP_ROOT = path.join(__dirname, '..');
let win;

function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 920,
    minWidth: 820,
    minHeight: 600,
    backgroundColor: '#15171c',
    title: 'Driftpage',
    icon: path.join(APP_ROOT, 'assets', 'icons', 'icon-512.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: true,
      // the pen/eraser layer benefits from the same pointer events as the browser
      enableBlinkFeatures: 'PointerEventExtensions',
    },
  });

  win.loadFile(path.join(APP_ROOT, 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.on('closed', () => { win = null; });
}

const send = (channel) => () => win?.webContents.send(channel);

function buildMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    {
      label: 'File',
      submenu: [
        { label: 'New document', accelerator: 'CmdOrCtrl+Alt+N', click: send('iw:new') },
        { label: 'Open…', accelerator: 'CmdOrCtrl+O', click: send('iw:open') },
        { label: 'Save', accelerator: 'CmdOrCtrl+S', click: send('iw:save') },
        { label: 'Export…', accelerator: 'CmdOrCtrl+Shift+E', click: send('iw:export') },
        { label: 'Convert files…', click: send('iw:convert') },
        { type: 'separator' },
        { label: 'Print / Save as PDF', accelerator: 'CmdOrCtrl+P', click: () => win?.webContents.print({}) },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    {
      label: 'View',
      submenu: [
        { role: 'reload' }, { role: 'forceReload' }, { type: 'separator' },
        { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' },
        { role: 'togglefullscreen' }, { role: 'toggleDevTools' },
      ],
    },
    {
      role: 'help',
      submenu: [
        { label: 'Keyboard shortcuts', click: send('iw:shortcuts') },
        {
          label: 'About Driftpage',
          click: () => dialog.showMessageBox(win, {
            type: 'info',
            title: 'Driftpage',
            message: 'Driftpage 2.0 (desktop)',
            detail: 'Word processing with a pressure-sensitive pen layer, a universal reader and an offline file converter.\n\nEverything runs locally — no account, no server, no uploads.',
          }),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.whenReady().then(() => {
  createWindow();
  buildMenu();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
