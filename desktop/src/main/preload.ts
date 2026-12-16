import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('bridge', {
  api: (name: string, input: unknown) => ipcRenderer.invoke('api', name, input),
  native: (name: string, input: unknown) => ipcRenderer.invoke('native', name, input),
});
