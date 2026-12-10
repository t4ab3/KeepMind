import { useEffect } from 'react'
import { activeTab, closeTab, contextParent, createNode, cycleTab, navigate, openTarget, uid, useStore } from './store'
import { Sidebar } from './components/Sidebar'
import { Breadcrumbs, Tabs } from './components/TopBar'
import { ContextMenu, HistoryModal, Picker, SearchPalette, Toasts } from './components/Overlays'
import { SuggestPopup } from './editor/suggest'
import { NodeView } from './views/PageView'
import { AllNotes, Dashboard, Favorites, Projects, Recent, Trash } from './views/Lists'
import { GraphView } from './views/GraphView'
import { Settings } from './views/Settings'
import { useModals } from './ui'

export const isDesktop = navigator.userAgent.includes('Electron')

function Main() {
  const target = useStore((s) => activeTab(s).target)
  const tabKey = useStore((s) => s.activeTab)
  let view: React.ReactNode
  switch (target) {
    case 'view:home':
      view = <Dashboard />
      break
    case 'view:projects':
      view = <Projects />
      break
    case 'view:notes':
      view = <AllNotes />
      break
    case 'view:graph':
      view = <GraphView />
      break
    case 'view:favorites':
      view = <Favorites />
      break
    case 'view:recent':
      view = <Recent />
      break
    case 'view:trash':
      view = <Trash />
      break
    case 'view:settings':
      view = <Settings />
      break
    default:
      view = <NodeView id={target} />
  }
  return (
    <main className="main">
      <Tabs />
      <Breadcrumbs />
      <div className={'content' + (target === 'view:graph' ? ' no-scroll' : '')} key={tabKey + target}>
        {view}
      </div>
    </main>
  )
}

function useHotkeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey
      if (mod && e.code === 'KeyK') {
        e.preventDefault()
        useModals.setState((s) => ({ search: !s.search }))
        return
      }
      if (mod && e.code === 'Backslash') {
        e.preventDefault()
        useStore.setState((s) => ({ sidebarOpen: !s.sidebarOpen }))
        return
      }
      const s = useStore.getState()
      const cur0 = s.nodes[activeTab(s).target]
      // Desktop app: Mac-style Cmd shortcuts (the browser keeps these for itself, so there we only have Alt).
      if (isDesktop && e.metaKey && !e.altKey) {
        const mac: Record<string, () => void> = {
          KeyN: () => (e.shiftKey ? createNode('page', cur0 ? cur0.id : null) : createNode('page', contextParent())),
          KeyF: () => e.shiftKey && createNode('folder', contextParent()),
          KeyT: () => {
            const key = uid()
            useStore.setState((st) => ({ tabs: [...st.tabs, { key, target: 'view:home', back: [], fwd: [] }], activeTab: key }))
          },
          KeyW: () => closeTab(s.activeTab),
          BracketLeft: () => (e.shiftKey ? cycleTab(-1) : navigate('back')),
          BracketRight: () => (e.shiftKey ? cycleTab(1) : navigate('fwd')),
          KeyG: () => openTarget('view:graph'),
          Comma: () => openTarget('view:settings'),
        }
        const a = mac[e.code]
        if (a) {
          e.preventDefault()
          a()
          return
        }
      }
      if (!e.altKey || mod) return
      const cur = s.nodes[activeTab(s).target]
      // e.code: Alt+letter produces special characters on macOS, so match physical keys.
      const actions: Record<string, () => void> = {
        KeyN: () => (e.shiftKey ? createNode('page', cur ? cur.id : null) : createNode('page', contextParent())),
        KeyF: () => e.shiftKey && createNode('folder', contextParent()),
        KeyT: () => {
          const key = uid()
          useStore.setState((st) => ({ tabs: [...st.tabs, { key, target: 'view:home', back: [], fwd: [] }], activeTab: key }))
        },
        KeyW: () => closeTab(s.activeTab),
        BracketLeft: () => cycleTab(-1),
        BracketRight: () => cycleTab(1),
        ArrowLeft: () => navigate('back'),
        ArrowRight: () => navigate('fwd'),
        KeyG: () => openTarget('view:graph'),
      }
      const a = actions[e.code]
      if (a) {
        e.preventDefault()
        a()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

export function App() {
  const ready = useStore((s) => s.ready)
  const theme = useStore((s) => s.theme)
  useHotkeys()
  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])
  useEffect(() => {
    document.documentElement.classList.toggle('desktop', isDesktop)
  }, [])
  if (!ready) return <div className="boot" />
  return (
    <div className="app">
      <Sidebar />
      <Main />
      <ContextMenu />
      <Picker />
      <SearchPalette />
      <HistoryModal />
      <SuggestPopup />
      <Toasts />
    </div>
  )
}
