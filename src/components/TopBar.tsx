import { ArrowLeft, ArrowRight, ChevronRight, PanelLeftOpen, Plus, X } from 'lucide-react'
import { activeTab, closeTab, navigate, openTarget, useStore, uid } from '../store'
import { ancestors, colorOf, displayTitle } from '../lib/tree'
import { openMenu } from '../ui'
import { nodeMenu } from './nodeMenu'
import { VIEWS, NodeIcon } from './Sidebar'
import type { Target } from '../types'

function targetLabel(target: Target, nodes: ReturnType<typeof useStore.getState>['nodes']) {
  if (target.startsWith('view:')) return VIEWS.find((v) => 'view:' + v.key === target)?.label ?? ''
  return displayTitle(nodes[target])
}

export function Tabs() {
  const tabs = useStore((s) => s.tabs)
  const act = useStore((s) => s.activeTab)
  const nodes = useStore((s) => s.nodes)
  const sidebarOpen = useStore((s) => s.sidebarOpen)
  return (
    <div className="tabs">
      {!sidebarOpen && (
        <button className="icon-btn" title="Показать панель (Cmd/Ctrl+\)" onClick={() => useStore.setState({ sidebarOpen: true })}>
          <PanelLeftOpen size={16} />
        </button>
      )}
      <div className="tabs-scroll">
        {tabs.map((t) => {
          const n = nodes[t.target]
          return (
            <div
              key={t.key}
              className={'tab' + (t.key === act ? ' active' : '')}
              onClick={() => useStore.setState({ activeTab: t.key })}
              onAuxClick={(e) => e.button === 1 && closeTab(t.key)}
              onContextMenu={(e) => n && openMenu(e, nodeMenu(n.id))}
              title={targetLabel(t.target, nodes)}
            >
              {n ? <NodeIcon node={n} size={14} /> : VIEWS.find((v) => 'view:' + v.key === t.target)?.icon}
              <span className="ellipsis">{targetLabel(t.target, nodes)}</span>
              <button
                className="tab-close"
                title="Закрыть (Alt+W)"
                onClick={(e) => {
                  e.stopPropagation()
                  closeTab(t.key)
                }}
              >
                <X size={13} />
              </button>
            </div>
          )
        })}
        <button
          className="icon-btn"
          title="Новая вкладка (Alt+T)"
          onClick={() => {
            const key = uid()
            useStore.setState((s) => ({ tabs: [...s.tabs, { key, target: 'view:home', back: [], fwd: [] }], activeTab: key }))
          }}
        >
          <Plus size={15} />
        </button>
      </div>
    </div>
  )
}

export function Breadcrumbs() {
  const tab = useStore((s) => activeTab(s))
  const nodes = useStore((s) => s.nodes)
  const node = nodes[tab.target]
  const trail = node ? ancestors(nodes, node.id) : []
  return (
    <div className="crumbs-bar">
      <button className="icon-btn" disabled={!tab.back.length} title="Назад (Alt+←)" onClick={() => navigate('back')}>
        <ArrowLeft size={16} />
      </button>
      <button className="icon-btn" disabled={!tab.fwd.length} title="Вперёд (Alt+→)" onClick={() => navigate('fwd')}>
        <ArrowRight size={16} />
      </button>
      <nav className="crumbs" aria-label="Путь">
        {node ? (
          <>
            {/* the folder's colour, like the spine of an index card */}
            <span className="spine" style={{ background: colorOf(nodes, node.id) }} />
            {trail.map((a) => (
              <span key={a.id} className="crumb-wrap">
                <button className="crumb" onClick={(e) => openTarget(a.id, e.metaKey || e.ctrlKey)}>
                  {displayTitle(a)}
                </button>
                <ChevronRight size={13} className="muted" />
              </span>
            ))}
            <span className="crumb current">{displayTitle(node)}</span>
          </>
        ) : (
          <span className="crumb current">{targetLabel(tab.target, nodes)}</span>
        )}
      </nav>
    </div>
  )
}
