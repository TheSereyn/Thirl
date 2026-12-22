import { app, BrowserWindow, ipcMain, Menu, nativeTheme } from 'electron'
import { join } from 'node:path'
import { Engine } from './engine'
import { assertTrustedSender, createWindow, secureSession } from './window'

const APP_ID = 'com.thesereyn.thirl'

function enginePath(): string {
  const name = process.platform === 'win32' ? 'Thirl.Engine.exe' : 'Thirl.Engine'
  return app.isPackaged
    ? join(process.resourcesPath, 'engine', name)
    : join(app.getAppPath(), '../Thirl.Engine/bin/Debug/net11.0', name)
}

const engine = new Engine({
  path: enginePath(),
  onStatus: (status) => {
    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send('engine:status', status)
    }
  }
})

function start(): void {
  secureSession()
  // The default menu takes keys that belong to the terminal, such as Ctrl+W and Ctrl+R.
  Menu.setApplicationMenu(null)
  nativeTheme.themeSource = 'dark'

  ipcMain.handle('engine:status', (event) => {
    assertTrustedSender(event)
    return engine.status
  })

  void engine.start()
  createWindow()
}

app.setAppUserModelId(APP_ID)
app
  .whenReady()
  .then(start)
  .catch((error) => {
    console.error(error)
    app.exit(1)
  })

app.on('window-all-closed', () => app.quit())

// Give the engine time to finish before the app exits.
let stopped = false
app.on('before-quit', (event) => {
  if (stopped) return
  event.preventDefault()
  void engine.stop().finally(() => {
    stopped = true
    app.quit()
  })
})
