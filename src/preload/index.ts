// The only bridge between the UI and Node. The UI can call exactly these functions
// and nothing else, so a document can never reach the file system on its own.

import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { makeApi } from './make-api'

const api = makeApi(
  {
    invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args),
    send: (channel, ...args) => ipcRenderer.send(channel, ...args),
    on: (channel, cb) => {
      const listener = (_e: unknown, ...args: unknown[]): void => cb(...args)
      ipcRenderer.on(channel, listener)
      return () => ipcRenderer.removeListener(channel, listener)
    }
  },
  (file) => webUtils.getPathForFile(file)
)

contextBridge.exposeInMainWorld('api', api)
