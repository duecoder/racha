import { useEffect, useRef } from 'react'
import { Layout } from './components/Layout'
import { AppSkeleton } from './components/Skeleton'
import { isTab, replaceRoute, useRoute } from './router'
import { AcertoSheet } from './screens/AcertoSheet'
import { Atividade } from './screens/Atividade'
import { DespesaSheet } from './screens/DespesaSheet'
import { Entrar } from './screens/Entrar'
import { IdentityScreen } from './screens/Identity'
import { PerfilSheet } from './screens/PerfilSheet'
import { Pessoas } from './screens/Pessoas'
import { Resumo } from './screens/Resumo'
import { AppProvider, useApp } from './store'
import { ToastProvider } from './toast'

function Splash() {
  return <AppSkeleton />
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
  const lastTab = useRef('/')

  if (isTab(route.path)) lastTab.current = route.path
  const activeTab = lastTab.current

  const [, entryParam] = /^\/(?:despesa|acerto)\/(.+)$/.exec(route.path) ?? []
  const sheet = route.path.startsWith('/despesa') ? 'despesa' : route.path.startsWith('/acerto') ? 'acerto' : route.path === '/perfil' ? 'perfil' : null

  let screen = <Resumo />
  if (activeTab === '/atividade') screen = <Atividade />
  else if (activeTab === '/pessoas') screen = <Pessoas />

  return (
    <>
      <Layout activeTab={activeTab}>
        {screen}
      </Layout>
      {sheet === 'despesa' ? (
        <DespesaSheet key={route.path} entryId={entryParam ?? null} fallback={activeTab} />
      ) : null}
      {sheet === 'perfil' ? <PerfilSheet key={route.path} fallback={activeTab} /> : null}
      {sheet === 'acerto' ? (
        <AcertoSheet key={route.path + route.query.toString()} entryId={entryParam ?? null} query={route.query} fallback={activeTab} />
      ) : null}
    </>
  )
}

function Shell() {
  const { phase, state } = useApp()
  const route = useRoute()

  useEffect(() => {
    if (phase === 'anonymous' && route.path !== '/entrar') replaceRoute('/entrar')
    if (phase === 'claim' && route.path !== '/quem') replaceRoute('/quem')
    if (phase === 'ready' && (route.path === '/entrar' || route.path === '/quem')) replaceRoute('/')
  }, [phase, route.path])

  if (phase === 'boot') return <Splash />
  if (phase === 'offline') return <Offline />
  if (phase === 'anonymous') return <Entrar />
  if (!state) return <Splash />
  if (phase === 'claim') return <IdentityScreen />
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
