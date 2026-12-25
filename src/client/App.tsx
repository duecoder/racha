import { useEffect, useLayoutEffect, useRef } from 'react'
import { Layout } from './components/Layout'
import { AppSkeleton } from './components/Skeleton'
import { groupPath, isTab, parseGroupRoute, parseListas, rememberListas, replaceRoute, useRoute } from './router'
import type { ListasRoute } from './router'
import { readLastGroup } from './storage'
import { BackOffice } from './screens/BackOffice'
import { AcertoSheet } from './screens/AcertoSheet'
import { Atividade } from './screens/Atividade'
import { DespesaSheet } from './screens/DespesaSheet'
import { Entrar } from './screens/Entrar'
import { ConviteScreen } from './screens/Convite'
import { GrupoSheet } from './screens/GrupoSheet'
import { GruposHome } from './screens/GruposHome'
import { NovoGrupoSheet } from './screens/NovoGrupoSheet'
import { Onboarding } from './screens/Onboarding'
import { FeedbackSheet } from './screens/FeedbackSheet'
import { PerfilSheet } from './screens/PerfilSheet'
import { PessoaSheet } from './screens/PessoaSheet'
import { Painel } from './screens/Painel'
import { Lista } from './screens/Lista'
import { Evento } from './screens/Evento'
import { Listas } from './screens/Listas'
import { CompraSheet, EventoSheet, ItemSheet, LancarSheet, ListaSheet, ModeloSheet, PrecoSheet } from './screens/ListasSheets'
import { Pessoas } from './screens/Pessoas'
import { Resumo } from './screens/Resumo'
import { ShoppingProvider } from './shopping'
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
        <p className="text-sm text-muted">Não foi possível falar com o servidor. Confira a internet e tente de novo.</p>
        <button type="button" className="btn-primary w-full" onClick={retryBoot}>
          Tentar de novo
        </button>
      </div>
    </div>
  )
}

function Main({ groupId, inner }: { groupId: string; inner: string }) {
  const lastTab = useRef('/')
  const lastListas = useRef<ListasRoute>({ view: { screen: 'home' }, sheet: null, parent: '/listas' })

  if (isTab(inner) || inner === '/painel' || inner === '/atividade') lastTab.current = inner
  const listas = parseListas(inner)
  if (listas) {
    lastTab.current = '/listas'
    lastListas.current = { ...listas, sheet: null }
    rememberListas(groupId, listas.parent)
  }
  const activeTab = lastTab.current
  const route = useRoute()
  const fallback = groupPath(groupId, listas ? listas.parent : activeTab === '/listas' ? lastListas.current.parent : activeTab)

  const [, entryParam] = /^\/(?:despesa|acerto)\/(.+)$/.exec(inner) ?? []
  const sheet = inner.startsWith('/despesa')
    ? 'despesa'
    : inner.startsWith('/acerto')
      ? 'acerto'
      : inner.startsWith('/pessoa/')
        ? 'pessoa'
        : inner === '/perfil'
          ? 'perfil'
          : inner === '/feedback'
            ? 'feedback'
            : inner === '/config'
            ? 'config'
            : inner === '/novo'
              ? 'novo'
              : null

  const purchaseParam = route.query.get('c')
  let screen = <Resumo />
  if (activeTab === '/listas') {
    const { view } = lastListas.current
    screen = view.screen === 'evento' ? <Evento id={view.id} /> : view.screen === 'lista' ? <Lista id={view.id} /> : <Listas />
  } else if (activeTab === '/atividade') screen = <Atividade />
  else if (activeTab === '/pessoas') screen = <Pessoas />
  else if (activeTab === '/painel') screen = <Painel />

  const listaSheet = listas?.sheet ?? null
  const eventIdOfRoute = listas && listas.view.screen === 'evento' ? listas.view.id : null

  return (
    <ShoppingProvider key={groupId} groupId={groupId} enabled={activeTab === '/listas'}>
      <Layout activeTab={activeTab}>{screen}</Layout>
      {listaSheet?.kind === 'lista-nova' ? <ListaSheet key={route.path} listId={null} eventId={eventIdOfRoute} fallback={fallback} /> : null}
      {listaSheet?.kind === 'lista-config' ? <ListaSheet key={route.path} listId={listaSheet.id} eventId={null} fallback={fallback} /> : null}
      {listaSheet?.kind === 'evento-novo' ? <EventoSheet key={route.path} eventId={null} fallback={fallback} /> : null}
      {listaSheet?.kind === 'evento-config' ? <EventoSheet key={route.path} eventId={listaSheet.id} fallback={fallback} /> : null}
      {listaSheet?.kind === 'modelo' ? <ModeloSheet key={route.path} fallback={fallback} /> : null}
      {listaSheet?.kind === 'item-novo' ? <ItemSheet key={route.path} listId={listaSheet.listId} itemId={null} fallback={fallback} /> : null}
      {listaSheet?.kind === 'item' ? <ItemSheet key={route.path} listId={listaSheet.listId} itemId={listaSheet.itemId} fallback={fallback} /> : null}
      {listaSheet?.kind === 'compra' ? <CompraSheet key={route.path + route.query.toString()} itemId={listaSheet.itemId} purchaseId={purchaseParam} fallback={fallback} /> : null}
      {listaSheet?.kind === 'preco' ? <PrecoSheet key={route.path} itemId={listaSheet.itemId} fallback={fallback} /> : null}
      {listaSheet?.kind === 'lancar' ? <LancarSheet key={route.path} listId={listaSheet.listId} fallback={fallback} /> : null}
      {sheet === 'despesa' ? <DespesaSheet key={route.path} entryId={entryParam ?? null} fallback={fallback} /> : null}
      {sheet === 'pessoa' ? <PessoaSheet key={route.path} memberId={decodeURIComponent(inner.slice('/pessoa/'.length))} fallback={fallback} /> : null}
      {sheet === 'perfil' ? <PerfilSheet key={route.path} fallback={fallback} /> : null}
      {sheet === 'feedback' ? <FeedbackSheet key={route.path} fallback={fallback} /> : null}
      {sheet === 'config' ? <GrupoSheet key={route.path} fallback={fallback} /> : null}
      {sheet === 'novo' ? <NovoGrupoSheet key={route.path} fallback={fallback} /> : null}
      {sheet === 'acerto' ? (
        <AcertoSheet key={route.path + route.query.toString()} entryId={entryParam ?? null} query={route.query} fallback={fallback} />
      ) : null}
    </ShoppingProvider>
  )
}

function Shell() {
  const { phase, state, groups, groupId, selectGroup, account } = useApp()
  const route = useRoute()
  const entered = useRef(false)
  const groupRoute = parseGroupRoute(route.path)
  const invite = /^\/convite\/([0-9a-f]+)$/.exec(route.path)?.[1] ?? null
  const wantedGroup = groupRoute?.groupId ?? null

  useEffect(() => {
    if (phase === 'anonymous' && route.path !== '/entrar' && !invite) replaceRoute('/entrar')
    if (phase === 'ready' && route.path === '/entrar') replaceRoute('/')
  }, [phase, route.path, invite])

  useEffect(() => {
    if (phase !== 'ready') return
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    window.scrollTo(0, 0)
  }, [phase, account?.onboarded])

  useLayoutEffect(() => {
    if (phase === 'ready') selectGroup(wantedGroup)
  }, [phase, wantedGroup, selectGroup])

  useLayoutEffect(() => {
    if (phase !== 'ready' || groups === null || entered.current) return
    if (route.path === '/' || route.path === '/entrar') {
      entered.current = true
      const last = readLastGroup()
      const target = groups.length === 1 ? groups[0] : groups.find((group) => group.id === last)
      if (target) replaceRoute(groupPath(target.id))
    } else {
      entered.current = true
    }
  }, [phase, groups, route.path])

  if (phase === 'boot') return <Splash />
  if (phase === 'offline') return <Offline />
  if (phase === 'anonymous') return <Entrar invite={invite !== null} />
  if (account && !account.onboarded) return <Onboarding />
  if (invite) return <ConviteScreen key={invite} token={invite} />
  if (route.path === '/admin') return <BackOffice />
  if (groupRoute) {
    if (!state || groupId !== groupRoute.groupId) return <Splash />
    return <Main groupId={groupRoute.groupId} inner={groupRoute.inner} />
  }
  return (
    <>
      <GruposHome />
      {route.path === '/novo' ? <NovoGrupoSheet fallback="/" /> : null}
      {route.path === '/perfil' ? <PerfilSheet fallback="/" /> : null}
      {route.path === '/feedback' ? <FeedbackSheet fallback="/" /> : null}
    </>
  )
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
