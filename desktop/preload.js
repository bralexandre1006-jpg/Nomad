const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('pc', {
  win: a => ipcRenderer.send('win', a),
  onMax: f => ipcRenderer.on('max', (e, on) => f(on)),
  page: u => ipcRenderer.invoke('page', u),
  image: u => ipcRenderer.invoke('image', u),
  drive: (f, ...a) => ipcRenderer.invoke('drive', f, ...a)
});
