// km — talk to the running KeepMind app (starts it in the background if needed). See `km --help`.
const fs = require('fs')
const os = require('os')
const path = require('path')
const { execFileSync } = require('child_process')

const HELP = `km ping
km tree [path]                 folders/pages under path (JSON lines: kind, path, tags, updatedAt)
km search <query>              full-text search; "#tag" searches tags
km read <path>                 a page as Markdown (a folder lists its children)
km write <path> [--append] [--tags a,b] [--file F]
                               create/replace (or append to) a page from Markdown on stdin or --file;
                               missing folders on the path are created
Paths are titles joined by "/", case-insensitive: "Разработка/KeepMind/Журнал изменений".`

const API_FILE = path.join(os.homedir(), 'Library/Application Support/KeepMind/api.json')
const die = (msg) => {
  process.stderr.write(msg + '\n')
  process.exit(1)
}
// KeepMind runs as this user, so a pid we cannot signal (EPERM) is someone else's
const alive = (pid) => {
  try {
    return Number.isInteger(pid) && process.kill(pid, 0)
  } catch {
    return false
  }
}
const readCfg = () => {
  try {
    const c = JSON.parse(fs.readFileSync(API_FILE, 'utf8'))
    return alive(c.pid) ? c : undefined
  } catch {}
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function call(method, arg, launched = false) {
  // a crash leaves api.json behind; then anything listening on that port would get the token and our data
  const cfg = readCfg()
  let res
  if (cfg) {
    try {
      res = await fetch(`http://127.0.0.1:${cfg.port}/api/${method}`, {
        method: 'POST',
        headers: { 'X-KeepMind-Token': cfg.token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ arg: arg ?? null }),
      })
    } catch {}
  }
  if (!res) {
    if (launched) die('KeepMind не отвечает. Откройте программу KeepMind и повторите.')
    try {
      // open passes our environment on: with ELECTRON_RUN_AS_NODE the app would start as plain Node and exit
      const env = { ...process.env }
      delete env.ELECTRON_RUN_AS_NODE
      execFileSync('open', ['-g', '-b', 'local.keepmind.app'], { env })
    } catch {
      die('Не удалось запустить KeepMind.')
    }
    for (let i = 0; i < 40; i++) {
      await sleep(500)
      const c = readCfg()
      if (c && c.token !== cfg?.token) break
    }
    return call(method, arg, true)
  }
  const body = await res.json()
  if (!res.ok) die('KeepMind: ' + (body.error || res.status))
  return body.result
}

const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k]]))

async function main(a) {
  const [cmd, ...rest] = a
  if (!cmd || cmd === '-h' || cmd === '--help') return console.log(HELP)
  if (cmd === 'ping') return console.log(await call('ping'))
  if (cmd === 'tree') {
    for (const n of await call('tree', rest[0] || null)) console.log(JSON.stringify(pick(n, ['kind', 'path', 'tags', 'updatedAt'])))
    return
  }
  if (cmd === 'search') {
    for (const n of await call('search', rest.join(' '))) console.log(JSON.stringify(pick(n, ['kind', 'path', 'tags', 'snippet'])))
    return
  }
  if (cmd === 'read') {
    const r = await call('read', rest.join(' '))
    return console.log(r.markdown ?? r.children.map((c) => `${c.kind}\t${c.path}`).join('\n'))
  }
  if (cmd === 'write') {
    let p = null
    let mode = 'replace'
    let tags = []
    let file = null
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === '--append') mode = 'append'
      else if (rest[i] === '--tags') tags = (rest[++i] || '').split(',').filter((t) => t.trim())
      else if (rest[i] === '--file') file = rest[++i]
      // a mistyped flag must not end up in the page title
      else if (rest[i].startsWith('--')) die(`km write: неизвестный флаг ${rest[i]} (есть --append, --tags, --file)`)
      // the text goes on stdin or --file; a second argument used to be glued to the path, and its "/" made folders
      else if (p === null) p = rest[i]
      else die('km write: лишний аргумент. Путь — один аргумент в кавычках, текст — через stdin или --file')
    }
    if (!p) die('km write: нужен путь')
    if (/[\r\n]/.test(p)) die('km write: в пути перенос строки — текст передаётся через stdin или --file, не в пути')
    // flags quoted together with the path ("…/Обзор --tags x") would become part of the title
    if (/\s--\w/.test(p)) die('km write: флаги попали в путь — передайте их отдельно от пути в кавычках')
    const markdown = fs.readFileSync(file ?? 0, 'utf8')
    const r = await call('write', { path: p, markdown, mode, tags })
    return console.log((r.created ? 'создано: ' : 'обновлено: ') + r.path)
  }
  die(`km: неизвестная команда ${cmd}. km --help`)
}

main(process.argv.slice(2)).catch((e) => die(String(e && e.message ? e.message : e)))
