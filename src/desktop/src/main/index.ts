import { app, BrowserWindow, ipcMain, Menu, nativeTheme } from 'electron'
import { join } from 'node:path'
import { Engine } from './engine'
import { parseChange } from './messages'
import { Sessions } from './sessions'
import { assertTrustedSender, createWindow, secureSession } from './window'

const APP_ID = 'com.thesereyn.thirl'

function enginePath(): string {
  const name = process.platform === 'win32' ? 'Thirl.Engine.exe' : 'Thirl.Engine'
  if (app.isPackaged) return join(process.resourcesPath, 'engine', name)
  // Decided when the app is built, so that nothing on the user's machine can choose the engine.
  const configuration = import.meta.env.MODE === 'measure' ? 'Release' : 'Debug'
  return join(app.getAppPath(), `../Thirl.Engine/bin/${configuration}/net11.0`, name)
}

const engine = new Engine({
  path: enginePath(),
  // Where the engine keeps what Thirl remembers.
  args: [app.getPath('userData')],
  onStatus: (status) => send('engine:status', status),
  onNotification: (method, params) => {
    if (method === 'session/changed') send('session:change', parseChange(params))
  }
})
const sessions = new Sessions(() => engine.connection)

function send(channel: string, value: unknown): void {
  for (const window of BrowserWindow.getAllWindows()) window.webContents.send(channel, value)
}

/** Answers a call from the page, once it is sure that the page made it. */
function handle(channel: string, answer: (...values: unknown[]) => unknown): void {
  ipcMain.handle(channel, (event, ...values: unknown[]) => {
    assertTrustedSender(event)
    return answer(...values)
  })
}

function start(): void {
  secureSession()
  // The default menu takes keys that belong to the terminal, such as Ctrl+W and Ctrl+R.
  Menu.setApplicationMenu(null)
  nativeTheme.themeSource = 'dark'

  handle('engine:status', () => engine.status)
  handle('session:open', (address, size) => sessions.open(address, size))
  handle('session:answerHostKey', (id, answer) => sessions.answerHostKey(id, answer))
  handle('session:answerPassword', (id, password) => sessions.answerPassword(id, password))
  handle('session:answerQuestions', (id, answers) => sessions.answerQuestions(id, answers))
  handle('session:write', (id, data) => sessions.write(id, data))
  handle('session:resize', (id, size) => sessions.resize(id, size))
  handle('session:readOutput', (id) => sessions.readOutput(id))
  handle('session:close', (id) => sessions.close(id))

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
