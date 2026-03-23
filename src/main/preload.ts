import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('electron', {
  openFolder:   ()             => ipcRenderer.invoke('dialog:openFolder'),
  openFile:     ()             => ipcRenderer.invoke('dialog:openFile'),
  saveFile:     (name: string) => ipcRenderer.invoke('dialog:saveFile', name),
  openPath:     (p: string)    => ipcRenderer.invoke('shell:openPath', p),
  readDir:      (p: string)    => ipcRenderer.invoke('fs:readDir', p),
  serverStatus: ()             => ipcRenderer.invoke('servers:status'),
  onServerError: (cb: (data: { script: string; message: string }) => void) =>
    ipcRenderer.on('server:error', (_event, data) => cb(data)),

  // Auto-updater
  onUpdaterStatus: (cb: (data: { status: string; version?: string; percent?: number }) => void) =>
    ipcRenderer.on('updater:status', (_event, data) => cb(data)),
  installUpdate: () => ipcRenderer.invoke('updater:install'),
});
