const { app, BrowserWindow, Menu, shell } = require('electron')
const path = require('path')
const http = require('http')
const fs = require('fs')
const crypto = require('crypto')

if (!app.requestSingleInstanceLock()) app.quit()

let win = null
let quitting = false
app.on('before-quit', () => (quitting = true))

/** Asks the page to write any unsaved edits to IndexedDB before the window or app goes away. */
async function flush(w) {
  try {
    await Promise.race([w.webContents.executeJavaScript('window.__kmFlush ? window.__kmFlush() : null'), new Promise((r) => setTimeout(r, 3000))])
  } catch {
    // page already gone or errored: nothing more can be saved
  }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 720,
    minHeight: 480,
    title: 'KeepMind',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 14, y: 13 },
    backgroundColor: '#151517',
    show: false,
    webPreferences: { contextIsolation: true, sandbox: true, spellcheck: true },
  })
  win.once('ready-to-show', () => win.show())
  const indexFile = path.join(__dirname, '../dist/index.html')
  const indexUrl = require('url').pathToFileURL(indexFile).href
  win.loadFile(indexFile)

  // external links open in the default browser, never inside the app window
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?|mailto):/i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    // only the app's own page: any other local file would get the notes' origin and window.__kmApi
    if (url.split('#')[0] === indexUrl) return
    e.preventDefault()
    if (/^(https?|mailto):/i.test(url)) shell.openExternal(url)
  })

  let flushed = false
  win.on('close', (e) => {
    if (flushed) return
    e.preventDefault()
    const w = win
    flush(w).finally(() => {
      flushed = true
      // preventDefault above cancelled a pending quit, so resume it instead of only closing the window
      if (quitting) app.quit()
      else w.close()
    })
  })
  win.on('closed', () => (win = null))
}

Menu.setApplicationMenu(
  Menu.buildFromTemplate([
    { role: 'appMenu' },
    { role: 'editMenu' },
    {
      label: 'Вид',
      submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }],
    },
    // no Cmd+W here: inside the app it closes the current tab
    { label: 'Окно', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, { role: 'front' }] },
  ]),
)

app.on('second-instance', () => {
  if (!win) return createWindow()
  if (win.isMinimized()) win.restore()
  win.focus()
})
// ---------- local automation API (used by Claude Code's `km` command) ----------
// Listens on 127.0.0.1 only; every request needs the token from api.json (readable by this user only),
// so web pages cannot reach it (they can neither read the token nor send the custom header without CORS).
const API_FILE = path.join(app.getPath('userData'), 'api.json')
const METHODS = new Set(['ping', 'tree', 'search', 'read', 'write'])

async function pageReady() {
  if (!win) createWindow()
  for (let i = 0; i < 100; i++) {
    try {
      if ((await win.webContents.executeJavaScript("window.__kmApi ? window.__kmApi.ping() : 'loading'")) === 'ok') return
    } catch {
      // page still loading
    }
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error('KeepMind не загрузился за 10 секунд')
}

function startApi() {
  const token = crypto.randomBytes(24).toString('hex')
  const server = http.createServer((req, res) => {
    const send = (code, body) => {
      res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(body))
    }
    const method = (req.url || '').replace(/^\/api\//, '')
    const given = Buffer.from(String(req.headers['x-keepmind-token'] || ''))
    if (given.length !== token.length || !crypto.timingSafeEqual(given, Buffer.from(token))) return send(401, { error: 'bad token' })
    if (req.method !== 'POST' || !METHODS.has(method)) return send(404, { error: 'unknown method' })
    let body = ''
    req.on('data', (c) => {
      body += c
      if (body.length > 20e6) req.destroy()
    })
    req.on('end', async () => {
      try {
        const arg = body ? JSON.parse(body).arg : undefined
        await pageReady()
        // errors come back as values: executeJavaScript would replace their message with a generic one
        const r = await win.webContents.executeJavaScript(
          `Promise.resolve().then(() => window.__kmApi.${method}(${JSON.stringify(arg ?? null)} ?? undefined)).then((result) => ({ result }), (e) => ({ error: String((e && e.message) || e) }))`,
        )
        send(r.error ? 400 : 200, r)
      } catch (e) {
        send(400, { error: String((e && e.message) || e) })
      }
    })
  })
  server.listen(0, '127.0.0.1', () => {
    fs.writeFileSync(API_FILE, JSON.stringify({ port: server.address().port, token, pid: process.pid }), { mode: 0o600 })
  })
  app.on('will-quit', () => fs.rmSync(API_FILE, { force: true }))
}

app.whenReady().then(() => {
  createWindow()
  startApi()
})
app.on('activate', () => !win && createWindow())
app.on('window-all-closed', () => process.platform !== 'darwin' && app.quit())
