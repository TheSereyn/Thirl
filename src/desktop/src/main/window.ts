import { app, BrowserWindow, Menu, net, protocol, session } from 'electron'
import { isAbsolute, join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'

const APP_ORIGIN = 'app://ui'
const devUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL']
const rendererOrigin = devUrl ? new URL(devUrl).origin : APP_ORIGIN

/** The window's colour before the page is drawn. The same as --color-surface. */
const BACKGROUND = '#0b1016'

// Before the app is ready: gives app:// pages a real origin, like https:// pages have.
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }
])

/** Call once, when the app is ready and before the first window. */
export function secureSession(): void {
  const root = join(__dirname, '../renderer')
  protocol.handle('app', (request) => {
    const { host, pathname } = new URL(request.url)
    const file = join(root, decodeURIComponent(pathname))
    const path = relative(root, file)
    if (host !== 'ui' || !path || path.startsWith('..') || isAbsolute(path)) {
      return new Response('Not found', { status: 404 })
    }
    return net.fetch(pathToFileURL(file).toString())
  })

  // Electron grants every permission request unless the app decides.
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, decide) =>
    decide(false)
  )
  session.defaultSession.setPermissionCheckHandler(() => false)
}

/** Every ipcMain handler calls this first. */
export function assertTrustedSender(event: Electron.IpcMainInvokeEvent): void {
  if (event.senderFrame?.origin !== rendererOrigin) throw new Error('Unexpected sender')
}

export function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1100,
    height: 720,
    minWidth: 480,
    minHeight: 320,
    backgroundColor: BACKGROUND,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      // A minimised window would otherwise read so slowly that it holds up a program on the host.
      backgroundThrottling: false
    }
  })
  window.webContents.on('context-menu', (_event, { editFlags }) => {
    Menu.buildFromTemplate([
      { role: 'copy', enabled: editFlags.canCopy },
      { role: 'paste', enabled: editFlags.canPaste }
    ]).popup({ window })
  })
  // Thirl has no links to follow, so nothing leaves the window.
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  // Reloading the same page is allowed, because Vite does it during development.
  window.webContents.on('will-navigate', (event) => {
    if (event.url !== window.webContents.getURL()) event.preventDefault()
  })
  window.loadURL(devUrl ?? `${APP_ORIGIN}/index.html`).catch(console.error)
  return window
}
