import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { PasswordQuestion } from '../shared/session'
import { describeNewHost } from './confirm'
import { Engine } from './engine'
import { HostCalls } from './hosts'
import { KeyAccess } from './keyAccess'
import { parseChange, parsePasteChange } from './messages'
import { Sessions } from './sessions'
import { SettingsCalls } from './settings'
import { VaultCalls } from './vault'
import { assertTrustedSender, createWindow, secureSession } from './window'

const APP_ID = 'com.thesereyn.thirl'

function enginePath(): string {
  const name = process.platform === 'win32' ? 'Thirl.Engine.exe' : 'Thirl.Engine'
  if (app.isPackaged) return join(process.resourcesPath, 'engine', name)
  // Decided when the app is built, so that nothing on the user's machine can choose the engine.
  const configuration = import.meta.env.MODE === 'measure' ? 'Release' : 'Debug'
  return join(app.getAppPath(), `../Thirl.Engine/bin/${configuration}/net11.0`, name)
}

/**
 * With .NET's diagnostics or crash dumps, another program of the user could copy the engine's memory, which can
 * hold a password. .NET reads these before any of the engine's own code runs.
 */
const noDiagnostics = { DOTNET_EnableDiagnostics: '0', DOTNET_DbgEnableMiniDump: '0' }

const engine = new Engine({
  path: enginePath(),
  // Where the engine keeps what Thirl remembers.
  args: [app.getPath('userData')],
  env: app.isPackaged ? noDiagnostics : undefined,
  onStatus: (status) => send('engine:status', status),
  onCrash: () => sessions.endAll().forEach((change) => send('session:change', change)),
  onNotification: (method, params) => {
    if (method === 'session/pasteChanged') send('session:paste', parsePasteChange(params))
    // It says nothing more, because the page asks for the state.
    if (method === 'vault/changed') send('vault:change', undefined)
    if (method !== 'session/changed') return
    const change = parseChange(params)
    sessions.follow(change)
    send('session:change', change)
  }
})
const keys = new KeyAccess({ chooseFile: chooseKeyFile, allowAgent })
const sessions = new Sessions(() => engine.connection, confirmHost, keys)
const settings = new SettingsCalls(() => engine.connection)
const hosts = new HostCalls(() => engine.connection, keys)
const vault = new VaultCalls(() => engine.connection, keys)

/** Set once Thirl is on its way out, so that nothing asks any more. */
let quitting = false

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
  handle('session:open', (destination, size) => sessions.open(destination, size))
  handle('session:answerHostKey', (id, answer) => sessions.answerHostKey(id, answer))
  handle('session:answerPassword', (id, password, save) =>
    sessions.answerPassword(id, password, save)
  )
  handle('session:answerPassphrase', (id, passphrase) => sessions.answerPassphrase(id, passphrase))
  handle('session:skipSavedPassword', (id) => sessions.skipSavedPassword(id))
  handle('session:useSavedPassword', (id) => sessions.useSavedPassword(id))
  handle('session:answerQuestions', (id, answers, save) =>
    sessions.answerQuestions(id, answers, save)
  )
  handle('session:saveTypedPassword', (id, hostId, forAll) =>
    sessions.saveTypedPassword(id, hostId, forAll)
  )
  handle('session:forgetTypedPassword', (id) => sessions.forgetTypedPassword(id))
  handle('session:write', (id, data) => sessions.write(id, data))
  handle('session:paste', (id, data) => sessions.paste(id, data))
  handle('session:stopPaste', (id) => sessions.stopPaste(id))
  handle('session:setPasteWait', (id, milliseconds) => sessions.setPasteWait(id, milliseconds))
  handle('session:sendBreak', (id) => sessions.sendBreak(id))
  handle('session:setControlLine', (id, line, isOn) => sessions.setControlLine(id, line, isOn))
  handle('serial:listPorts', () => sessions.listPorts())
  handle('session:resize', (id, size) => sessions.resize(id, size))
  handle('session:readOutput', (id) => sessions.readOutput(id))
  handle('session:reconnectNow', (id) => sessions.reconnectNow(id))
  handle('session:stopRetrying', (id) => sessions.stopRetrying(id))
  handle('session:close', (id) => sessions.close(id))
  handle('hosts:read', () => hosts.read())
  handle('hosts:add', (details, newPassword) => hosts.add(details, newPassword))
  handle('hosts:change', (id, details, newPassword) => hosts.change(id, details, newPassword))
  handle('hosts:pickKeyFile', () => hosts.pickKeyFile())
  handle('hosts:listAgentKeys', () => hosts.listAgentKeys())
  handle('hosts:delete', (id) => hosts.delete(id))
  handle('hosts:addFolder', (name, parentId) => hosts.addFolder(name, parentId))
  handle('hosts:renameFolder', (id, name) => hosts.renameFolder(id, name))
  handle('hosts:moveFolder', (id, parentId) => hosts.moveFolder(id, parentId))
  handle('hosts:deleteFolder', (id, inside, folders) => hosts.deleteFolder(id, inside, folders))
  handle('vault:read', () => vault.read())
  handle('vault:listPasswords', () => vault.listPasswords())
  handle('vault:create', (masterPassword) => vault.create(masterPassword))
  handle('vault:unlock', (masterPassword) => vault.unlock(masterPassword))
  handle('vault:changeMasterPassword', (current, wanted) =>
    vault.changeMasterPassword(current, wanted)
  )
  handle('vault:renamePassword', (id, name) => vault.renamePassword(id, name))
  handle('vault:replacePassword', (id, password) => vault.replacePassword(id, password))
  handle('vault:deletePassword', (id, hosts) => vault.deletePassword(id, hosts))
  handle('settings:read', () => settings.read())
  handle('settings:change', (changes) => settings.change(changes))

  void engine.start()
  askBeforeClosing(createWindow())
}

/** Closing the window ends the shells in it, and what runs there. So the user confirms that first. */
function askBeforeClosing(window: BrowserWindow): void {
  let asking = false
  window.on('close', (event) => {
    const count = sessions.shellCount
    if (quitting || count === 0) return
    event.preventDefault()
    if (asking) return
    const ended = count === 1 ? 'the session' : `${count} sessions`
    asking = true
    dialog
      .showMessageBox(window, {
        type: 'warning',
        message: `Close Thirl and end ${ended}?`,
        detail: 'Programs that still run there can stop.',
        buttons: [`End ${ended} and close`, 'Keep open'],
        defaultId: 1,
        cancelId: 1,
        noLink: true
      })
      .then(({ response }) => {
        if (response === 0) window.destroy()
      })
      .catch(console.error)
      .finally(() => (asking = false))
  })
}

/** Asks in a window of the system, which the page can neither answer nor change. */
async function confirmHost(question: PasswordQuestion): Promise<boolean> {
  const [window] = BrowserWindow.getAllWindows()
  if (!window) return false
  const { response } = await dialog.showMessageBox(window, {
    type: 'warning',
    ...describeNewHost(question),
    buttons: ['Send it', 'Don’t send it'],
    defaultId: 1,
    cancelId: 1,
    noLink: true
  })
  return response === 0
}

/** Asks whether Thirl may use the SSH agent, likewise. */
async function allowAgent(): Promise<boolean> {
  const [window] = BrowserWindow.getAllWindows()
  if (!window) return false
  const { response } = await dialog.showMessageBox(window, {
    type: 'question',
    message: 'Let Thirl use your SSH agent?',
    detail:
      'Thirl can then sign you in to hosts with the keys in the agent. The private keys stay in the agent. Thirl does not ask again once a saved host uses the agent.',
    buttons: ['Allow', 'Don’t allow'],
    defaultId: 1,
    cancelId: 1,
    noLink: true
  })
  return response === 0
}

/** Lets the user choose a private key in a window of the system. */
async function chooseKeyFile(): Promise<string | undefined> {
  const [window] = BrowserWindow.getAllWindows()
  if (!window) return undefined
  const folder = join(app.getPath('home'), '.ssh')
  const { filePaths } = await dialog.showOpenDialog(window, {
    title: 'Choose a private key',
    // Where OpenSSH keeps them. Linux hides the folder.
    ...(existsSync(folder) && { defaultPath: folder }),
    properties: ['openFile', 'showHiddenFiles']
  })
  return filePaths[0]
}

app.setAppUserModelId(APP_ID)
// The page collects its garbage once it holds 10% more than it needs. By itself it would wait much longer,
// and with 100 full terminals that is hundreds of megabytes. A V8 that does not know this ignores it.
app.commandLine.appendSwitch('js-flags', '--heap-growing-percent=10')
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
  quitting = true
  if (stopped) return
  event.preventDefault()
  void engine.stop().finally(() => {
    stopped = true
    app.quit()
  })
})
