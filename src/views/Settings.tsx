import { useEffect, useState } from 'react'
import { Download, FolderOpen, HardDrive, Moon, RotateCcw, Sun, Upload } from 'lucide-react'
import { db } from '../db'
import { useStore } from '../store'
import { toast } from '../ui'
import {
  backupDirState,
  backupDirSupported,
  chooseBackupDir,
  createBackup,
  download,
  entriesFromFiles,
  exportJSON,
  exportMarkdownZip,
  forgetBackupDir,
  importMarkdown,
  parseSnapshot,
  regrantBackupDir,
  restoreSnapshot,
} from '../lib/io'

const fmt = (ts: number) => new Date(ts).toLocaleString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const mb = (b: number) => (b / 1048576).toFixed(1) + ' МБ'

const desktop = navigator.userAgent.includes('Electron')
const HOTKEYS: [string, string][] = desktop
  ? [
      ['Cmd + K', 'Поиск по всей базе'],
      ['Cmd + N', 'Новая заметка рядом с текущей / в текущей папке'],
      ['Cmd + Shift + N', 'Вложенная страница в текущей заметке'],
      ['Cmd + Shift + F', 'Новая папка'],
      ['Cmd + T / Cmd + W', 'Новая вкладка / закрыть вкладку'],
      ['Cmd + Shift + [  /  ]', 'Предыдущая / следующая вкладка'],
      ['Cmd + [  /  Cmd + ]', 'Назад / вперёд'],
      ['Cmd + G', 'Карта связей'],
      ['Cmd + ,', 'Настройки'],
      ['Cmd + \\', 'Показать / скрыть боковую панель'],
      ['/', 'Меню блоков в редакторе'],
      ['[[', 'Ссылка на заметку'],
      ['F2 / двойной клик', 'Переименовать в дереве'],
      ['Cmd + клик', 'Открыть в новой вкладке'],
    ]
  : [
  ['Cmd/Ctrl + K', 'Поиск по всей базе'],
  ['Alt + N', 'Новая заметка рядом с текущей / в текущей папке'],
  ['Alt + Shift + N', 'Вложенная страница в текущей заметке'],
  ['Alt + Shift + F', 'Новая папка'],
  ['Alt + T / Alt + W', 'Новая вкладка / закрыть вкладку'],
  ['Alt + [  /  Alt + ]', 'Предыдущая / следующая вкладка'],
  ['Alt + ← / Alt + →', 'Назад / вперёд'],
  ['Alt + G', 'Карта связей'],
  ['Cmd/Ctrl + \\', 'Показать / скрыть боковую панель'],
  ['/', 'Меню блоков в редакторе'],
  ['[[', 'Ссылка на заметку'],
  ['F2 / двойной клик', 'Переименовать в дереве'],
  ['Cmd/Ctrl + клик', 'Открыть в новой вкладке'],
    ]

function pickFiles(opts: { accept?: string; dir?: boolean }): Promise<File[]> {
  return new Promise((resolve) => {
    const i = document.createElement('input')
    i.type = 'file'
    i.multiple = true
    if (opts.accept) i.accept = opts.accept
    if (opts.dir) i.setAttribute('webkitdirectory', '')
    i.onchange = () => resolve([...(i.files ?? [])])
    i.click()
  })
}

export function Settings() {
  const theme = useStore((s) => s.theme)
  const [backups, setBackups] = useState<{ id?: number; ts: number; reason: string; size: number }[]>([])
  const [dir, setDir] = useState<{ name: string; permission: string } | null>(null)
  const [usage, setUsage] = useState<{ usage?: number; quota?: number; persisted?: boolean }>({})
  const [busy, setBusy] = useState(false)

  const refresh = async () => {
    const list = await db.backups.orderBy('ts').reverse().toArray()
    setBackups(list.map((b) => ({ id: b.id, ts: b.ts, reason: b.reason, size: b.data.nodes.length })))
    if (backupDirSupported) setDir(await backupDirState())
    const est = await navigator.storage?.estimate?.()
    setUsage({ ...est, persisted: await navigator.storage?.persisted?.() })
  }
  useEffect(() => {
    refresh()
  }, [])

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true)
    try {
      await fn()
      if (ok) toast(ok)
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') toast('Ошибка: ' + ((e as Error)?.message ?? e))
    } finally {
      setBusy(false)
      refresh()
    }
  }

  const importJSON = async () => {
    const [f] = await pickFiles({ accept: '.json,application/json' })
    if (!f) return
    run(async () => {
      const snap = parseSnapshot(await f.text())
      if (!confirm(`Восстановить копию от ${fmt(snap.createdAt)} (${snap.nodes.length} элементов)?\nТекущие данные будут заменены, но перед этим сохранятся в резервной копии.`)) return
      await restoreSnapshot(snap)
    })
  }

  const importMd = async (dirMode: boolean) => {
    const files = await pickFiles(dirMode ? { dir: true } : { accept: '.md,.markdown,.txt,.zip' })
    if (!files.length) return
    run(async () => {
      const n = await importMarkdown(await entriesFromFiles(files), null)
      toast(`Импортировано элементов: ${n}`)
    })
  }

  return (
    <div className="page wide settings">
      <h1 className="view-title">Настройки</h1>

      <section className="panel">
        <div className="panel-head">
          <span>Оформление</span>
        </div>
        <div className="seg">
          <button className={theme === 'dark' ? 'on' : ''} onClick={() => useStore.setState({ theme: 'dark' })}>
            <Moon size={14} /> Тёмная
          </button>
          <button className={theme === 'light' ? 'on' : ''} onClick={() => useStore.setState({ theme: 'light' })}>
            <Sun size={14} /> Светлая
          </button>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <span>Экспорт</span>
        </div>
        <p className="muted small">Markdown-архив совместим с Obsidian: папки сохраняются, внутренние ссылки становятся [[ссылками]], вложения — файлами. Полная копия JSON сохраняет всё без потерь.</p>
        <div className="quick-row">
          <button className="btn" disabled={busy} onClick={() => run(exportMarkdownZip)}>
            <Download size={15} /> Markdown (.zip)
          </button>
          <button className="btn" disabled={busy} onClick={() => run(exportJSON)}>
            <Download size={15} /> Полная копия (.json)
          </button>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <span>Импорт</span>
        </div>
        <p className="muted small">Markdown-файлы, архив .zip или целая папка (например, хранилище Obsidian) добавляются в корень пространства. Восстановление из .json заменяет все данные.</p>
        <div className="quick-row">
          <button className="btn" disabled={busy} onClick={() => importMd(false)}>
            <Upload size={15} /> Файлы .md / .zip
          </button>
          <button className="btn" disabled={busy} onClick={() => importMd(true)}>
            <FolderOpen size={15} /> Папку с Markdown
          </button>
          <button className="btn" disabled={busy} onClick={importJSON}>
            <RotateCcw size={15} /> Восстановить из .json
          </button>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <span>Резервные копии</span>
          <button className="btn ghost small" disabled={busy} onClick={() => run(() => createBackup('вручную'), 'Копия создана')}>
            Создать сейчас
          </button>
        </div>
        <p className="muted small">Снимок базы создаётся автоматически каждые 30 минут, если были изменения, и перед каждым восстановлением. Хранятся последние 30.</p>
        {backupDirSupported ? (
          <div className="backup-dir">
            <HardDrive size={15} />
            {dir ? (
              <>
                <span>
                  Папка на диске: <b>{dir.name}</b> {dir.permission !== 'granted' && <span className="warn">— нужен повторный доступ</span>}
                </span>
                {dir.permission !== 'granted' && (
                  <button className="btn small" onClick={() => run(regrantBackupDir)}>
                    Разрешить
                  </button>
                )}
                <button className="btn ghost small" onClick={() => run(forgetBackupDir)}>
                  Отключить
                </button>
              </>
            ) : (
              <>
                <span>Копии хранятся внутри браузера. Подключите папку на диске — туда будет записываться файл копии за каждый день.</span>
                <button className="btn small" onClick={() => run(async () => toast('Папка подключена: ' + (await chooseBackupDir())))}>
                  Выбрать папку
                </button>
              </>
            )}
          </div>
        ) : (
          <p className="muted small">Запись копий в папку на диске доступна в Chrome, Edge и других браузерах на Chromium. Здесь используйте экспорт .json.</p>
        )}
        <div className="list">
          {backups.map((b) => (
            <div key={b.id} className="list-row static">
              <div className="list-main">
                <div>{fmt(b.ts)}</div>
                <div className="muted small">
                  {b.reason} · {b.size} элементов
                </div>
              </div>
              <button
                className="btn small"
                onClick={() =>
                  run(async () => {
                    const row = await db.backups.get(b.id!)
                    if (row) download(new Blob([JSON.stringify(row.data)], { type: 'application/json' }), `keepmind-backup-${new Date(b.ts).toISOString().slice(0, 16)}.json`)
                  })
                }
              >
                Скачать
              </button>
              <button
                className="btn small"
                onClick={() =>
                  run(async () => {
                    const row = await db.backups.get(b.id!)
                    if (row && confirm(`Вернуть базу к состоянию на ${fmt(b.ts)}? Текущее состояние сохранится отдельной копией.`)) await restoreSnapshot(row.data)
                  })
                }
              >
                Восстановить
              </button>
            </div>
          ))}
          {!backups.length && <div className="empty small">Копий пока нет.</div>}
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <span>Хранилище</span>
        </div>
        <p className="muted small">
          {desktop ? 'Данные лежат локально в папке программы (~/Library/Application Support/KeepMind)' : 'Данные лежат локально в IndexedDB этого браузера'} и никуда не отправляются.
          {usage.usage !== undefined && ` Занято ${mb(usage.usage)} из доступных ${mb(usage.quota ?? 0)}.`}{' '}
          {usage.persisted ? 'Браузер пометил хранилище как постоянное: он не очистит его сам при нехватке места.' : 'Браузер не подтвердил постоянное хранение — регулярно делайте экспорт или подключите папку копий.'}
        </p>
      </section>

      <section className="panel">
        <div className="panel-head">
          <span>Горячие клавиши</span>
        </div>
        <div className="hotkeys">
          {HOTKEYS.map(([k, d]) => (
            <div key={k} className="hotkey">
              <kbd>{k}</kbd>
              <span>{d}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
