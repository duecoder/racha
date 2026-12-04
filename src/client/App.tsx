import { useEffect, useRef, useState } from 'react'
import { Layout } from './components/Layout'
import { Sheet } from './components/Sheet'
import { Skeleton } from './components/Skeleton'
import { isTab, replaceRoute, useRoute } from './router'
import { AcertoSheet } from './screens/AcertoSheet'
import { Atividade } from './screens/Atividade'
import { DespesaSheet } from './screens/DespesaSheet'
import { Entrar } from './screens/Entrar'
import { IdentityPicker, IdentityScreen } from './screens/Identity'
import { Pessoas } from './screens/Pessoas'
import { Resumo } from './screens/Resumo'
import { AppProvider, useApp } from './store'
import { ToastProvider } from './toast'

function Splash() {
  return (
    <div className="mx-auto max-w-[640px] space-y-4 p-4" aria-busy="true" aria-label="Carregando">
      <Skeleton className="h-14" />
      <Skeleton className="h-36" />
      <Skeleton className="h-64" />
    </div>
  )
}

function Offline() {
  const { retryBoot } = useApp()
  return (
    <div className="flex min-h-dvh items-center justify-center px-4">
      <div className="card w-full max-w-sm space-y-3 p-6 text-center">
        <h1 className="text-xl font-bold">Sem conexão</h1>
        <p className="text-sm text-muted">Não consegui falar com o servidor. Confira a internet e tente de novo.</p>
        <button type="button" className="btn-primary w-full" onClick={retryBoot}>
          Tentar de novo
        </button>
      </div>
    </div>
  )
}

function Main() {
  const route = useRoute()
  const [changingMe, setChangingMe] = useState(false)
  const lastTab = useRef('/')

  if (isTab(route.path)) lastTab.current = route.path
  const activeTab = lastTab.current

  const [, entryParam] = /^\/(?:despesa|acerto)\/(.+)$/.exec(route.path) ?? []
  const sheet = route.path.startsWith('/despesa') ? 'despesa' : route.path.startsWith('/acerto') ? 'acerto' : null

  let screen = <Resumo />
  if (activeTab === '/atividade') screen = <Atividade />
  else if (activeTab === '/pessoas') screen = <Pessoas />

  return (
    <>
      <Layout activeTab={activeTab} onChangeMe={() => setChangingMe(true)}>
        {screen}
      </Layout>
      {sheet === 'despesa' ? (
        <DespesaSheet key={route.path} entryId={entryParam ?? null} fallback={activeTab} />
      ) : null}
      {sheet === 'acerto' ? (
        <AcertoSheet key={route.path + route.query.toString()} entryId={entryParam ?? null} query={route.query} fallback={activeTab} />
      ) : null}
      {changingMe ? (
        <Sheet title="Quem é você?" onClose={() => setChangingMe(false)}>
          <IdentityPicker onPicked={() => setChangingMe(false)} />
        </Sheet>
      ) : null}
    </>
  )
}

function Shell() {
  const { phase, state, meId } = useApp()
  const route = useRoute()

  useEffect(() => {
    if (phase === 'locked' && route.path !== '/entrar') replaceRoute('/entrar')
    if (phase === 'ready' && route.path === '/entrar') replaceRoute('/')
  }, [phase, route.path])

  if (phase === 'boot') return <Splash />
  if (phase === 'offline') return <Offline />
  if (phase === 'locked') return <Entrar />
  if (!state) return <Splash />
  if (!meId || !state.members.some((member) => member.id === meId)) return <IdentityScreen />
  return <Main />
}

export function App() {
  return (
    <ToastProvider>
      <AppProvider>
        <Shell />
      </AppProvider>
    </ToastProvider>
  )
}
