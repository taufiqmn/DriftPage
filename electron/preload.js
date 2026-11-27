/* Bridges the native menu to the web app without exposing Node to the page. */
const { ipcRenderer, contextBridge } = require('electron');
const CHANNELS = ['iw:new', 'iw:open', 'iw:save', 'iw:export', 'iw:convert', 'iw:shortcuts'];
for (const ch of CHANNELS) ipcRenderer.on(ch, () => window.dispatchEvent(new CustomEvent(ch)));
contextBridge.exposeInMainWorld('driftpageDesktop', { platform: process.platform, electron: process.versions.electron });
