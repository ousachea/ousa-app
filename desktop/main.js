// Ousa's Apps as a Mac and Windows app: runs the built site (.output) on this computer only and shows it in a window.
import { existsSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { app, BrowserWindow, dialog, shell, utilityProcess } from 'electron'

const HOST = '127.0.0.1'
// Never change this: saved data belongs to the address, so a new port would open an empty app
const PORT = 47826
const ORIGIN = `http://${HOST}:${PORT}`
const SERVER = app.isPackaged
  ? join(process.resourcesPath, 'app-server/server/index.mjs')
  : join(import.meta.dirname, '../.output/server/index.mjs')

let win
let quitting = false

function fail(message) {
  if (quitting) return
  dialog.showErrorBox('Ousa’s Apps can’t start', message)
  app.exit(1)
}

// Without this check, another program on the port would be shown as if it were the app
const portFree = () => new Promise((resolve) => {
  const probe = createServer()
  probe.once('error', () => resolve(false))
  probe.listen(PORT, HOST, () => probe.close(() => resolve(true)))
})

async function serverReady() {
  for (const until = Date.now() + 30_000; Date.now() < until;) {
    if (await fetch(`${ORIGIN}/manifest.webmanifest`).then(r => r.ok, () => false)) return true
    await new Promise(r => setTimeout(r, 100))
  }
  return false
}

function openOutside(url) {
  if (/^(https?|mailto|tel):/.test(url)) shell.openExternal(url)
}

const isOurs = url => URL.canParse(url) && new URL(url).origin === ORIGIN

function openWindow() {
  win = new BrowserWindow({ width: 1280, height: 860, minWidth: 360, minHeight: 500, autoHideMenuBar: true })
  win.on('closed', () => (win = undefined))
  win.loadURL(ORIGIN)
}

async function start() {
  if (!existsSync(SERVER)) fail('Its files are missing. Download and install it again (from the source code: run npm run build first).')
  else if (!await portFree()) fail(`Another program is using port ${PORT}. Close it, then open Ousa’s Apps again.`)
  else {
    utilityProcess
      .fork(SERVER, [], { env: { ...process.env, NODE_ENV: 'production', HOST, NITRO_HOST: HOST, PORT: String(PORT), NITRO_PORT: String(PORT) } })
      .on('exit', () => fail('It stopped unexpectedly. Open it again.'))
    if (await serverReady()) {
      openWindow()
      app.on('activate', () => {
        if (!win) openWindow()
      })
    } else fail('It took too long to open. Try again.')
  }
}

// Other sites open in the person's own browser, never inside the app
app.on('web-contents-created', (_, contents) => {
  contents.setWindowOpenHandler(({ url }) => {
    if (isOurs(url) || /^(blob:|about:blank)/.test(url)) return { action: 'allow' }
    openOutside(url)
    return { action: 'deny' }
  })
  contents.on('will-navigate', (e, url) => {
    if (isOurs(url) || url.startsWith('blob:')) return
    e.preventDefault()
    openOutside(url)
  })
})

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (win?.isMinimized()) win.restore()
    win?.focus()
  })
  app.on('before-quit', () => (quitting = true))
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })

  // Not a top-level await: Electron is only ready once this file has finished loading
  app.whenReady().then(start)
}
