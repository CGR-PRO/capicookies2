/** Ponte segura entre o app e o sistema (sem expor Node.js à página). */
import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('agendaNative', {
  kind: 'desktop',
  async saveFile(name: string, data: Blob): Promise<string | null> {
    const bytes = new Uint8Array(await data.arrayBuffer());
    return ipcRenderer.invoke('agenda:save-file', name, bytes);
  },
  openExternal: (url: string) => ipcRenderer.invoke('agenda:open-external', url),
  openDataFolder: () => ipcRenderer.invoke('agenda:open-data-folder'),
  getUpdateToken: () => ipcRenderer.invoke('agenda:get-token'),
  setUpdateToken: (token: string | null) => ipcRenderer.invoke('agenda:set-token', token),
  appInfo: () => ipcRenderer.invoke('agenda:app-info'),
});
