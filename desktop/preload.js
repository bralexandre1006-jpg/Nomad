const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('pc', {
  win: a => ipcRenderer.send('win', a),
  onMax: f => ipcRenderer.on('max', (e, on) => f(on)),
  onWidget: f => ipcRenderer.on('widget', () => f()),
  page: u => ipcRenderer.invoke('page', u),
  image: u => ipcRenderer.invoke('image', u),
  widget: (...a) => ipcRenderer.invoke('widget', ...a),
  drive: (f, ...a) => ipcRenderer.invoke('drive', f, ...a)
});
