import { AlertTriangle, Archive, ArchiveRestore, ArrowLeft, CalendarCheck, CheckCircle2, ChevronDown, Cloud, Crown, Info, LayoutDashboard, LoaderCircle, Lock, LogOut, RefreshCw, Search, ShoppingCart, Trash2, Undo2, UserPlus, UserX, Users } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { AdminShoppingList, AdminUser, OverviewResponse } from '../../shared/contract'
import { formatBRL } from '../../shared/money'
import { RANGES, RANGE_IDS } from '../../shared/ops'
import type { Anomaly, RangeId } from '../../shared/ops'
import { ApiFailure, backoffice } from '../api'
import { Avatar } from '../components/Avatar'
import { Select } from '../components/Select'
import { Lines, SplitBar, TimeBars, fullTime } from '../components/opsCharts'
import { closeAdmin, navigate } from '../router'
import { useApp } from '../store'
import { useToast } from '../toast'
import { invalidateCached, useCached } from '../useCached'
import { RefreshIndicator } from '../components/RefreshIndicator'
import { usePullToRefresh } from '../components/usePullToRefresh'

const actionSoft = 'btn-soft min-h-10 gap-1.5 px-4 text-[13px] whitespace-nowrap'
const actionDanger = 'btn-soft-danger min-h-10 gap-1.5 px-4 text-[13px] whitespace-nowrap'

type Tab = 'overview' | 'accounts' | 'groups' | 'shopping' | 'security'

const view: { tab: Tab; range: RangeId; query: string; groupQuery: string } = { tab: 'overview', range: '24h', query: '', groupQuery: '' }

const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Visão geral' },
  { id: 'accounts', label: 'Contas' },
  { id: 'groups', label: 'Grupos' },
  { id: 'shopping', label: 'Listas' },
  { id: 'security', label: 'Segurança' },
]

const number = (value: number) => value.toLocaleString('pt-BR')
const ms = (value: number) => (value >= 1000 ? `${(value / 1000).toFixed(1).replace('.', ',')} s` : `${Math.round(value)} ms`)
const bytes = (value: number) => (value >= 1048576 ? `${(value / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(value / 1024))} KB`)
const date = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' })

function ago(seconds: number | null): string {
  if (seconds === null) return 'nunca'
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - seconds)
  if (diff < 90) return 'agora há pouco'
  if (diff < 3600) return `há ${Math.round(diff / 60)} min`
  if (diff < 86400) return `há ${Math.round(diff / 3600)} h`
  return `há ${Math.round(diff / 86400)} d`
}

function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="card space-y-4 p-5" aria-label={title}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-bold">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  )
}

function Stat({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: string }) {
  return (
    <div className="rounded-2xl bg-raised p-4">
      <p className="text-xs text-muted">{label}</p>
      <p className={`mt-1 text-xl font-bold ${tone ?? ''}`}>{value}</p>
      {hint ? <p className="mt-0.5 text-xs break-words text-muted">{hint}</p> : null}
    </div>
  )
}

const SEVERITY = {
  danger: { icon: AlertTriangle, tone: 'text-negative', ring: 'bg-negative/10' },
  warning: { icon: AlertTriangle, tone: 'text-brand', ring: 'bg-brand/10' },
  info: { icon: Info, tone: 'text-muted', ring: 'bg-raised' },
} as const

function Anomalies({ list }: { list: Anomaly[] }) {
  if (list.length === 0) {
    return (
      <div className="card flex items-center gap-3 p-4">
        <span className="inline-flex size-10 items-center justify-center rounded-full bg-positive/12 text-positive">
          <CheckCircle2 size={22} />
        </span>
        <div>
          <p className="font-semibold">Tudo certo</p>
          <p className="text-sm text-muted">Nenhuma anomalia no período.</p>
        </div>
      </div>
    )
  }
  return (
    <ul className="space-y-2" aria-label="Anomalias">
      {list.map((item) => {
        const { icon: Icon, tone, ring } = SEVERITY[item.severity]
        return (
          <li key={item.id} className={`card flex items-start gap-3 p-4 ${ring}`}>
            <Icon size={20} className={`mt-0.5 shrink-0 ${tone}`} />
            <div className="min-w-0">
              <p className="font-semibold">{item.title}</p>
              <p className="text-sm text-muted">
                {item.detail}
                {item.at ? ` · ${fullTime(item.at)}` : ''}
              </p>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

function Overview() {
  const [range, setRangeState] = useState<RangeId>(view.range)
  const setRange = (id: RangeId) => {
    view.range = id
    setRangeState(id)
  }
  const { data, error, busy, updatedAt, reload } = useCached(`overview:${range}`, () => backoffice.overview(range), { poll: 60000 })
  const updated = updatedAt === null ? null : new Date(updatedAt)
  const load = () => reload()

  const own = data?.own
  const skip = data ? leadingEmpty(data) : 0
  const cfPoints = data?.cloudflare.configured && !data.cloudflare.error ? data.cloudflare.points : []
  const useCf = cfPoints.some((point) => point.requests > 0) || (cfPoints.length > 0 && !own?.points.some((point) => point.requests > 0))
  const totals = useMemo(() => {
    if (!own) return null
    if (useCf) {
      const requests = cfPoints.reduce((sum, point) => sum + point.requests, 0)
      const errors = cfPoints.reduce((sum, point) => sum + point.errors, 0)
      const weighted = cfPoints.reduce((sum, point) => sum + point.wallP50 * point.requests, 0)
      return { requests, server: errors, client: 0, avg: requests === 0 ? 0 : weighted / requests }
    }
    const requests = own.points.reduce((sum, point) => sum + point.requests, 0)
    const server = own.points.reduce((sum, point) => sum + point.serverErrors, 0)
    const client = own.points.reduce((sum, point) => sum + point.clientErrors, 0)
    const weighted = own.points.reduce((sum, point) => sum + point.avgMs * point.requests, 0)
    return { requests, server, client, avg: requests === 0 ? 0 : weighted / requests }
  }, [own, useCf, cfPoints])

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2">
        <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto rounded-full bg-raised p-1" role="tablist" aria-label="Período">
          {RANGE_IDS.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={range === id}
              className={`min-h-9 min-w-12 flex-1 rounded-full px-3 text-sm font-semibold ${range === id ? 'bg-brand text-on-brand' : 'text-muted hover:text-ink'}`}
              onClick={() => setRange(id)}
              title={RANGES[id].label}
            >
              {id}
            </button>
          ))}
        </div>
        <button type="button" className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-raised hover:bg-overlay" aria-label="Atualizar dados" onClick={() => void load()}>
          <RefreshCw size={18} className={busy ? 'animate-spin text-brand' : ''} />
        </button>
      </div>
      {updated ? <p className="-mt-3 text-xs text-muted">Atualizado às {updated.toLocaleTimeString('pt-BR')} · renova sozinho a cada minuto</p> : null}
      {error ? (
        <p className="card p-4 text-sm text-negative" role="alert">
          {error}
        </p>
      ) : null}

      {!data || !own || !totals ? (
        error ? null : <div className="skeleton h-72 rounded-2xl" aria-busy="true" />
      ) : (
        <>
          <Anomalies list={data.anomalies} />

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Requisições" value={number(totals.requests)} hint={`em ${RANGES[range].label}`} />
            <Stat label={useCf ? 'Invocações com erro' : 'Erros do servidor'} value={number(totals.server)} hint={totals.requests ? `${(Math.round((totals.server / totals.requests) * 1000) / 10).toString().replace(".", ",")}% do total` : undefined} tone={totals.server > 0 ? 'text-negative' : 'text-positive'} />
            <Stat label={useCf ? 'Duração mediana' : 'Resposta média'} value={ms(totals.avg)} hint={useCf ? 'medida pela Cloudflare' : 'medida no próprio app'} />
            <Stat label="Contas ativas" value={number(data.totals.activeSessions)} hint={`${data.totals.logins24h} ${data.totals.logins24h === 1 ? 'entrada' : 'entradas'} em 24 h`} />
          </div>

          <Section title="Requisições" aside={<span className="text-xs text-muted">{useCf ? 'Cloudflare · ' : ''}a cada {data.step >= 86400 ? '1 dia' : data.step >= 3600 ? `${data.step / 3600} h` : `${data.step / 60} min`}</span>}>
            <TimeBars points={(useCf ? cfPoints.map((point) => ({ t: point.t, total: point.requests, bad: point.errors })) : own.points.map((point) => ({ t: point.t, total: point.requests, bad: point.serverErrors }))).slice(skip)} step={data.step} unit="requisições" ariaLabel="Requisições ao longo do tempo" />
            {own.since === null ? (
              <p className="text-sm text-muted">A medição começa com o próximo acesso.</p>
            ) : !useCf && own.since > data.start ? (
              <p className="text-sm text-muted">
                A medição própria começou em {fullTime(own.since)}; antes disso não há registro aqui.
                {data.cloudflare.configured ? ' O histórico anterior está nos gráficos da Cloudflare, abaixo.' : ' Conecte a Cloudflare (card mais abaixo) para ver o histórico anterior.'}
              </p>
            ) : null}
          </Section>

          <Section title="Respostas">
            <SplitBar
              parts={[
                { label: 'Sucesso (2xx)', value: own.statuses.ok, tone: 'bg-positive' },
                { label: 'Redirecionamento', value: own.statuses.redirect, tone: 'bg-muted' },
                { label: 'Erro do cliente (4xx)', value: own.statuses.clientError, tone: 'bg-brand' },
                { label: 'Erro do servidor (5xx)', value: own.statuses.serverError, tone: 'bg-negative' },
              ]}
            />
          </Section>

          <Section title="Rotas mais usadas">
            {own.routes.length === 0 ? (
              <p className="text-sm text-muted">Sem tráfego no período.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs text-muted">
                    <tr>
                      <th className="pb-2 font-medium">Rota</th>
                      <th className="pb-2 pl-4 text-right font-medium">Req.</th>
                      <th className="pb-2 pl-4 text-right font-medium">Média</th>
                      <th className="hidden pb-2 pl-4 text-right font-medium sm:table-cell">Máx.</th>
                      <th className="pb-2 pl-4 text-right font-medium">5xx</th>
                    </tr>
                  </thead>
                  <tbody>
                    {own.routes.map((row) => (
                      <tr key={row.route} className="border-t border-line">
                        <td className="max-w-[150px] py-2 sm:max-w-[220px]" title={row.route}>
                          <div className="overflow-x-auto whitespace-nowrap font-mono text-xs [scrollbar-width:thin]">{row.route.replace('/api', '')}</div>
                        </td>
                        <td className="whitespace-nowrap py-2 pl-4 text-right tabular-nums">{number(row.requests)}</td>
                        <td className="whitespace-nowrap py-2 pl-4 text-right tabular-nums">{ms(row.avgMs)}</td>
                        <td className="hidden whitespace-nowrap py-2 pl-4 text-right tabular-nums text-muted sm:table-cell">{ms(row.maxMs)}</td>
                        <td className={`py-2 pl-4 text-right tabular-nums ${row.errors ? 'font-semibold text-negative' : 'text-muted'}`}>{row.errors}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>

          <CloudflareSection data={data} skip={skip} chartAbove={useCf} />

          <Section title="O app em números">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="Contas" value={number(data.totals.users)} />
              <Stat label="Grupos" value={number(data.totals.groups)} />
              <Stat label="Pessoas" value={number(data.totals.people)} />
              <Stat label="Lançamentos" value={number(data.totals.entries)} />
            </div>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="Eventos" value={number(data.totals.events)} />
              <Stat label="Listas" value={number(data.totals.lists)} hint={`${number(data.totals.items)} ${data.totals.items === 1 ? 'item' : 'itens'}`} />
              <Stat label="Compras" value={number(data.totals.purchases)} hint={formatBRL(data.totals.spentCents)} />
              <Stat label="Lançado no Racha" value={formatBRL(data.totals.billedCents)} hint={data.totals.spentCents > data.totals.billedCents ? `${formatBRL(data.totals.spentCents - data.totals.billedCents)} ainda sem lançar` : undefined} />
            </div>
          </Section>
        </>
      )}
    </div>
  )
}

function leadingEmpty(data: OverviewResponse): number {
  const count = data.own.points.length
  const firstIndex = (rows: { t: number }[]) => {
    const index = rows.length === 0 ? count : Math.floor((rows[0]!.t - data.start) / data.step)
    return Math.min(Math.max(0, index), count)
  }
  const own = data.own.points.findIndex((point) => point.requests > 0)
  const cf = data.cloudflare.points.findIndex((point) => point.requests > 0)
  const d1 = firstIndex(data.cloudflare.d1?.points.filter((point) => point.reads + point.writes > 0) ?? [])
  const first = Math.min(own === -1 ? count : own, cf === -1 ? count : cf, d1)
  return Math.max(0, Math.min(first - 1, count - 12))
}

function alignQueries(rows: { t: number; reads: number; writes: number }[], start: number, step: number, count: number): { t: number; total: number; bad: number }[] {
  const slots = Array.from({ length: count }, (_, index) => ({ t: start + index * step, total: 0, bad: 0 }))
  for (const row of rows) {
    const slot = slots[Math.floor((row.t - start) / step)]
    if (slot) slot.total += row.reads + row.writes
  }
  return slots
}

function CloudflareSection({ data, skip, chartAbove }: { data: OverviewResponse; skip: number; chartAbove: boolean }) {
  const cf = data.cloudflare
  if (!cf.configured) {
    return (
      <Section title="Cloudflare" aside={<Cloud size={20} className="text-muted" />}>
        <p className="text-sm text-muted">
          Para ver as métricas oficiais do Worker e do banco (CPU, tempo de resposta, consultas, tamanho), crie um token de API com permissão <strong className="text-ink">Account Analytics: Leitura</strong> e salve em
          Workers &gt; racha &gt; Configurações &gt; Variáveis e segredos, como segredos: <code className="rounded bg-raised px-1.5 py-0.5 text-xs">CF_API_TOKEN</code> e{' '}
          <code className="rounded bg-raised px-1.5 py-0.5 text-xs">CF_ACCOUNT_ID</code>.
        </p>
      </Section>
    )
  }
  if (cf.error) {
    return (
      <Section title="Cloudflare" aside={<Cloud size={20} className="text-muted" />}>
        <p className="text-sm text-negative" role="alert">
          {cf.error}
        </p>
      </Section>
    )
  }
  const points = cf.points.slice(skip)
  const allPoints = cf.points
  const requests = allPoints.reduce((sum, point) => sum + point.requests, 0)
  const errors = allPoints.reduce((sum, point) => sum + point.errors, 0)
  const active = allPoints.filter((point) => point.requests > 0)
  const avgCpu = active.length === 0 ? 0 : active.reduce((sum, point) => sum + point.cpuP50 * point.requests, 0) / Math.max(1, requests)
  const worstCpu = Math.max(0, ...allPoints.map((point) => point.cpuP99))
  const d1 = cf.d1
  const d1Totals = d1?.points.reduce((sum, point) => ({ reads: sum.reads + point.reads, writes: sum.writes + point.writes, rowsRead: sum.rowsRead + point.rowsRead, rowsWritten: sum.rowsWritten + point.rowsWritten }), { reads: 0, writes: 0, rowsRead: 0, rowsWritten: 0 })
  const d1Worst = Math.max(0, ...(d1?.points.map((point) => point.p99) ?? [0]))
  return (
    <>
      <Section title="Cloudflare · Worker" aside={<Cloud size={20} className="text-brand" />}>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Invocações" value={number(requests)} />
          <Stat label="Com erro" value={number(errors)} tone={errors > 0 ? 'text-negative' : 'text-positive'} />
          <Stat label="CPU típica" value={`${avgCpu.toFixed(1).replace('.', ',')} ms`} hint="mediana ponderada" />
          <Stat label="CPU pior caso" value={`${worstCpu.toFixed(1).replace('.', ',')} ms`} hint="p99 do período" />
        </div>
        {chartAbove ? null : <TimeBars points={points.map((point) => ({ t: point.t, total: point.requests, bad: point.errors }))} step={data.step} unit="invocações" ariaLabel="Invocações do Worker" />}
        <Lines
          times={points.map((point) => point.t)}
          step={data.step}
          format={(value) => ms(value)}
          ariaLabel="Tempo de resposta do Worker"
          lines={[
            { label: 'Duração p50', tone: 'stroke-brand', values: points.map((point) => point.wallP50) },
            { label: 'Duração p99', tone: 'stroke-negative', values: points.map((point) => point.wallP99) },
          ]}
        />
      </Section>
      {d1 && d1Totals ? (
        <Section title="Cloudflare · Banco D1">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Tamanho" value={d1.sizeBytes === null ? '-' : bytes(d1.sizeBytes)} hint={d1.sizeBytes === null ? 'o token precisa de D1: leitura' : undefined} />
            <Stat label="Consultas" value={number(d1Totals.reads + d1Totals.writes)} hint={`${number(d1Totals.reads)} leituras · ${number(d1Totals.writes)} escritas`} />
            <Stat label="Linhas lidas" value={number(d1Totals.rowsRead)} hint={`${number(d1Totals.rowsWritten)} escritas`} />
            <Stat label="Consulta mais lenta" value={ms(d1Worst)} hint="p99 do período" />
          </div>
          <TimeBars points={alignQueries(d1.points, data.start, data.step, allPoints.length).slice(skip)} step={data.step} unit="consultas" ariaLabel="Consultas ao banco" />
        </Section>
      ) : null}
    </>
  )
}

type RunAction = (key: string, action: () => Promise<void>) => Promise<void>

function useAction(): { pending: string | null; run: RunAction } {
  const toast = useToast()
  const locked = useRef(false)
  const [pending, setPending] = useState<string | null>(null)
  const run = useCallback<RunAction>(
    async (key, action) => {
      if (locked.current) return
      locked.current = true
      setPending(key)
      try {
        await action()
      } catch (failure) {
        toast.show(failure instanceof ApiFailure ? failure.message : 'Algo deu errado.', { tone: 'error' })
      } finally {
        locked.current = false
        setPending(null)
      }
    },
    [toast],
  )
  return { pending, run }
}

function Spinner({ size = 14 }: { size?: number }) {
  return <LoaderCircle size={size} className="shrink-0 animate-spin" aria-hidden="true" />
}

function Confirm({ label, busy, onYes, onNo }: { label: string; busy: boolean; onYes: () => void; onNo: () => void }) {
  return (
    <div role="alertdialog" aria-label={label} className="w-full space-y-3 rounded-2xl bg-negative/10 p-4 ring-1 ring-negative/25">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-negative/15 text-negative">
          <AlertTriangle size={18} aria-hidden="true" />
        </span>
        <p className="min-w-0 flex-1 text-[15px] leading-snug font-medium">{label}</p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn-soft" disabled={busy} onClick={onNo}>
          Cancelar
        </button>
        <button type="button" className="btn bg-negative-solid text-white hover:bg-negative-solid/90" disabled={busy} aria-busy={busy} onClick={onYes}>
          {busy ? <Spinner size={16} /> : null} Confirmar
        </button>
      </div>
    </div>
  )
}

function AddToGroup({ user, onDone, onCancel }: { user: AdminUser; onDone: () => Promise<void>; onCancel: () => void }) {
  const toast = useToast()
  const { data, error } = useCached('groups', () => backoffice.groups(), { ttl: 60000 })
  const [groupId, setGroupId] = useState('')
  const [memberId, setMemberId] = useState('')
  const { pending, run } = useAction()
  const busy = pending !== null
  const taken = new Set(user.groups.map((group) => group.id))
  const options = [
    { value: '', label: 'Escolher grupo' },
    ...(data?.groups ?? []).filter((group) => !group.deleted && !group.archived && !taken.has(group.id)).map((group) => ({ value: group.id, label: group.name })),
  ]

  const unclaimed = (data?.groups.find((group) => group.id === groupId)?.members ?? []).filter((member) => !member.claimed)
  const memberOptions = [
    { value: '', label: 'Pessoa nova, com o nome da conta' },
    ...unclaimed.map((member) => ({ value: member.id, label: member.entries > 0 ? `${member.name} (${member.entries} ${member.entries === 1 ? 'lançamento' : 'lançamentos'})` : member.name })),
  ]

  const add = async () => {
    if (!groupId) return
    await run('add', async () => {
      const added = await backoffice.addToGroup(user.id, groupId, memberId || undefined)
      invalidateCached('groups')
      toast.show(`${user.name} entrou como ${added.name}`)
      await onDone()
    })
  }

  return (
    <div role="group" aria-label={`Adicionar ${user.name} a um grupo`} className="w-full space-y-3 rounded-2xl bg-raised p-4">
      <p className="text-[15px] leading-snug font-medium">Adicionar {user.name} a um grupo</p>
      {error ? <p className="text-sm text-negative">Não foi possível carregar os grupos.</p> : null}
      <Select
        id={`add-group-${user.id}`}
        label="Grupo"
        value={groupId}
        options={options}
        onChange={(value) => {
          setGroupId(value)
          setMemberId('')
        }}
      />
      {groupId ? (
        <div>
          <label htmlFor={`add-member-${user.id}`} className="label">
            Quem é esta conta no grupo?
          </label>
          <Select id={`add-member-${user.id}`} label="Pessoa no grupo" value={memberId} options={memberOptions} onChange={setMemberId} />
        </div>
      ) : null}
      {data && options.length === 1 ? <p className="text-sm text-muted">Não há grupos ativos disponíveis para esta conta.</p> : null}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn-soft" disabled={busy} onClick={onCancel}>
          Cancelar
        </button>
        <button type="button" className="btn-primary" disabled={!groupId || busy} aria-busy={busy} onClick={() => void add()}>
          {busy ? <Spinner size={16} /> : null} Adicionar
        </button>
      </div>
    </div>
  )
}

function AccountRow({ user, onChange }: { user: AdminUser; onChange: () => Promise<void> }) {
  const { account } = useApp()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [ask, setAsk] = useState<'signout' | 'delete' | 'group' | null>(null)
  const { pending, run } = useAction()
  const self = account?.id === user.id

  const confirm = (action: () => Promise<unknown>, done: string) =>
    run('confirm', async () => {
      await action()
      toast.show(done)
      await onChange()
      setAsk(null)
    })

  return (
    <li className="border-t border-line first:border-t-0">
      <button type="button" className="flex min-h-16 w-full items-center gap-3 py-2 text-left" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <Avatar name={user.name} src={user.avatar} size={40} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate font-semibold">{user.name}</span>
            {user.admin ? <span className="pill shrink-0 text-brand">admin</span> : null}
          </span>
          <span className="block truncate text-sm text-muted">{user.email}</span>
        </span>
        <span className="shrink-0 text-right text-xs text-muted">{ago(user.lastLoginAt)}</span>
        <ChevronDown size={18} className={`shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open ? (
        <div className="space-y-3 pb-4 pl-[52px]">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <div>
              <dt className="text-xs text-muted">Entrou com</dt>
              <dd>{user.google ? 'Google' : 'Código por e-mail'}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Conta criada</dt>
              <dd>{date(user.createdAt)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Sessões ativas</dt>
              <dd>{user.sessions}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Lançamentos criados</dt>
              <dd>{user.entries}</dd>
            </div>
          </dl>
          <div>
            <p className="mb-1 text-xs text-muted">Grupos</p>
            {user.groups.length === 0 ? (
              <p className="text-sm text-muted">Não está em nenhum grupo.</p>
            ) : (
              <ul className="flex flex-wrap gap-1.5">
                {user.groups.map((group) => (
                  <li key={group.id} className="pill inline-flex items-center gap-1 bg-raised text-ink">
                    {group.role === 'owner' ? <Crown size={12} className="text-brand" /> : null}
                    {group.name}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {ask === 'signout' ? <Confirm label={`Deslogar ${user.name} de todos os aparelhos?`} busy={pending !== null} onNo={() => setAsk(null)} onYes={() => void confirm(() => backoffice.signOut(user.id), 'Sessões encerradas')} /> : null}
          {ask === 'delete' ? (
            <Confirm label={`Excluir a conta de ${user.name}? Os lançamentos ficam como "Ex-participante".`} busy={pending !== null} onNo={() => setAsk(null)} onYes={() => void confirm(() => backoffice.deleteUser(user.id), 'Conta excluída')} />
          ) : null}
          {ask === 'group' ? (
            <AddToGroup
              user={user}
              onCancel={() => setAsk(null)}
              onDone={async () => {
                await onChange()
                setAsk(null)
              }}
            />
          ) : null}
          {ask === null ? (
            <div className="flex flex-wrap gap-2">
              <button type="button" className={actionSoft} onClick={() => setAsk('group')}>
                <UserPlus size={14} className="shrink-0" /> Adicionar a grupo
              </button>
              <button type="button" className={actionSoft} disabled={user.sessions === 0} onClick={() => setAsk('signout')}>
                <LogOut size={14} className="shrink-0" /> Deslogar
              </button>
              <button type="button" className={actionDanger} disabled={self} onClick={() => setAsk('delete')}>
                <UserX size={14} className="shrink-0" /> Excluir conta
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </li>
  )
}

function Accounts() {
  const [query, setQueryState] = useState(view.query)
  const [debounced, setDebounced] = useState(view.query)
  const setQuery = (value: string) => {
    view.query = value
    setQueryState(value)
  }
  const { data, error, reload } = useCached(`users:${debounced}`, () => backoffice.users(debounced), { ttl: 30000 })
  const users = data?.users ?? null
  const total = data?.total ?? 0
  const load = () => {
    invalidateCached('users:')
    invalidateCached('groups')
    return reload()
  }

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query), query === '' ? 0 : 250)
    return () => window.clearTimeout(timer)
  }, [query])

  return (
    <div className="space-y-4">
      <div className="relative">
        <Search size={18} className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-muted" aria-hidden="true" />
        <input className="field pl-11" type="search" placeholder="Buscar por nome ou e-mail" aria-label="Buscar contas" value={query} onChange={(event) => setQuery(event.target.value)} autoComplete="off" spellCheck={false} />
      </div>
      {error ? (
        <p className="card p-4 text-sm text-negative" role="alert">
          {error}
        </p>
      ) : null}
      <section className="card px-5 py-2" aria-label="Contas">
        {users === null ? (
          <div className="skeleton my-3 h-40 rounded-2xl" aria-busy="true" />
        ) : users.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted">Nenhuma conta encontrada.</p>
        ) : (
          <ul>
            {users.map((user) => (
              <AccountRow key={user.id} user={user} onChange={load} />
            ))}
          </ul>
        )}
      </section>
      <p className="text-center text-xs text-muted">{users === null ? '' : `${users.length} de ${total} ${total === 1 ? 'conta' : 'contas'}`}</p>
    </div>
  )
}

const searchable = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pt-BR')

const count = (value: number, one: string, many: string) => `${number(value)} ${value === 1 ? one : many}`

function Groups() {
  const toast = useToast()
  const { data, error, reload } = useCached('groups', () => backoffice.groups(), { ttl: 60000 })
  const groups = data?.groups ?? null
  const [asking, setAsking] = useState<string | null>(null)
  const [query, setQueryState] = useState(view.groupQuery)
  const setQuery = (value: string) => {
    view.groupQuery = value
    setQueryState(value)
  }

  const { pending, run } = useAction()

  const remove = (id: string, restore = false) =>
    run(id, async () => {
      await (restore ? backoffice.restoreGroup(id) : backoffice.deleteGroup(id))
      toast.show(restore ? 'Grupo restaurado' : 'Grupo excluído')
      invalidateCached('groups')
      invalidateCached('users:')
      await reload()
      setAsking(null)
    })

  const archive = (id: string, value: boolean) =>
    run(id, async () => {
      await backoffice.archiveGroup(id, value)
      toast.show(value ? 'Grupo arquivado' : 'Grupo reativado')
      invalidateCached('groups')
      await reload()
    })

  if (error) {
    return (
      <p className="card p-4 text-sm text-negative" role="alert">
        {error}
      </p>
    )
  }
  if (!groups) return <div className="skeleton h-40 rounded-2xl" aria-busy="true" />
  const term = searchable(query.trim())
  const found = groups.filter((group) => [group.name, ...group.members.flatMap((member) => [member.name, member.email ?? ''])].some((value) => searchable(value).includes(term)))
  return (
    <div className="space-y-4">
      <div className="relative">
        <Search size={18} className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-muted" aria-hidden="true" />
        <input className="field pl-11" type="search" placeholder="Buscar por grupo, pessoa ou e-mail" aria-label="Buscar grupos" value={query} onChange={(event) => setQuery(event.target.value)} autoComplete="off" spellCheck={false} />
      </div>
      <section className="card px-5 py-2" aria-label="Grupos">
        {found.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted">Nenhum grupo encontrado.</p>
        ) : (
          <ul>
            {found.map((group) => (
              <ExpandableRow
                key={group.id}
                icon={<Avatar name={group.name} src={group.avatar} size={40} />}
                title={group.name}
                pills={group.deleted ? <span className="pill shrink-0">excluído</span> : group.archived ? <span className="pill shrink-0">arquivado</span> : null}
                subtitle={`${count(group.members.length, 'pessoa', 'pessoas')} · ${count(group.entries, 'lançamento', 'lançamentos')}`}
                dimmed={group.deleted}
              >
                <p className="text-sm text-muted">
                  {count(group.events, 'evento', 'eventos')} · {count(group.lists, 'lista', 'listas')} · criado em {date(group.createdAt)}
                </p>
          <ul>
            {group.members.map((member) => (
              <li key={member.id} className="flex items-center gap-3 border-t border-line py-2 first:border-t-0">
                <Avatar name={member.name} src={member.avatar} size={32} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-[15px] font-medium">{member.name}</span>
                    {member.role === 'owner' ? <Crown size={13} className="shrink-0 text-brand" aria-label="Dono" /> : null}
                  </span>
                  <span className="block truncate text-xs text-muted">{member.email ?? 'Ainda sem conta'}</span>
                </span>
                <span className="shrink-0 text-xs text-muted">{member.entries}</span>
              </li>
            ))}
          </ul>
          {group.deleted ? (
            <button type="button" className={actionSoft} disabled={pending !== null} aria-busy={pending === group.id} onClick={() => void remove(group.id, true)}>
              {pending === group.id ? <Spinner /> : null} Restaurar grupo
            </button>
          ) : asking === group.id ? (
            <Confirm
              label={`Excluir "${group.name}" com ${group.members.length} ${group.members.length === 1 ? 'pessoa' : 'pessoas'} e ${group.entries} ${group.entries === 1 ? 'lançamento' : 'lançamentos'}? O grupo some para todos, mas os dados ficam guardados e dá para restaurar aqui.`}
              busy={pending !== null}
              onNo={() => setAsking(null)}
              onYes={() => void remove(group.id)}
            />
          ) : (
            <div className="flex flex-wrap gap-2">
              <button type="button" className={actionSoft} disabled={pending !== null} aria-busy={pending === group.id} onClick={() => void archive(group.id, !group.archived)}>
                {pending === group.id ? <Spinner /> : group.archived ? <ArchiveRestore size={14} className="shrink-0" /> : <Archive size={14} className="shrink-0" />} {group.archived ? 'Reativar' : 'Arquivar'}
              </button>
              <button type="button" className={actionDanger} disabled={pending !== null} onClick={() => setAsking(group.id)}>
                <Trash2 size={14} className="shrink-0" /> Excluir
              </button>
            </div>
          )}
              </ExpandableRow>
            ))}
          </ul>
        )}
      </section>
      <p className="text-center text-xs text-muted">{`${found.length} de ${count(groups.length, 'grupo', 'grupos')}`}</p>
    </div>
  )
}

const quantity = (milli: number | null, unit: string) => (milli === null ? 'A definir' : `${(milli / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 3 })} ${unit}`)

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="text-sm break-words">{value}</dd>
    </div>
  )
}

function ExpandableRow({ icon, title, pills, subtitle, dimmed, nested = false, children }: { icon: ReactNode; title: string; pills: ReactNode; subtitle: string; dimmed: boolean; nested?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <li className={`border-t border-line first:border-t-0 ${dimmed ? 'opacity-70' : ''}`}>
      <button type="button" className="flex min-h-16 w-full items-center gap-3 py-2 text-left" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <span className={`inline-flex shrink-0 items-center justify-center rounded-full bg-brand/10 text-brand ring-1 ring-brand/30 ${nested ? 'size-8' : 'size-10'}`}>{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate font-semibold">{title}</span>
            {pills}
          </span>
          <span className="block text-sm text-muted">{subtitle}</span>
        </span>
        <ChevronDown size={18} className={`shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open ? <div className={`space-y-3 pb-4 ${nested ? '' : 'pl-[52px]'}`}>{children}</div> : null}
    </li>
  )
}

function ListItems({ listId }: { listId: string }) {
  const { data, error } = useCached(`shopping-items:${listId}`, () => backoffice.shoppingItems(listId), { ttl: 30000 })
  if (error) return <p className="text-sm text-negative">{error}</p>
  if (!data) return <div className="skeleton h-20 rounded-2xl" aria-busy="true" />
  if (data.items.length === 0) return <p className="text-sm text-muted">Nenhum item nesta lista.</p>
  return (
    <div>
      <p className="mb-1 text-xs text-muted">Itens</p>
      <ul className="max-h-64 overflow-y-auto rounded-2xl bg-raised px-3 py-1">
        {data.items.map((item) => (
          <li key={item.id} className="flex items-center gap-3 border-t border-line py-2 first:border-t-0">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">
                {item.name}
                {item.optional ? ' (opcional)' : ''}
              </span>
              <span className="block truncate text-xs text-muted">
                {quantity(item.quantityMilli, item.unit)}
                {item.assignees.length > 0 ? ` · ${item.assignees.join(', ')}` : ' · sem responsável'}
              </span>
            </span>
            <span className="shrink-0 text-right text-xs text-muted">{item.purchases === 0 ? 'Não comprado' : item.spentCents > 0 ? formatBRL(item.spentCents) : 'Sem preço'}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

type ShoppingActions = {
  asking: string | null
  setAsking: (id: string | null) => void
  pending: string | null
  act: (id: string, action: () => Promise<void>, message: string) => Promise<void>
}

function ListNode({ list, events, actions, nested = false }: { list: AdminShoppingList; events: { value: string; label: string }[]; actions: ShoppingActions; nested?: boolean }) {
  const { asking, setAsking, pending, act } = actions
  const unbilled = list.spentCents - list.billedCents
  const eventOptions = [{ value: '', label: 'Sem evento' }, ...events]
  return (
    <ExpandableRow
      icon={<ShoppingCart size={18} aria-hidden="true" />}
      title={list.name}
      pills={list.deleted ? <span className="pill shrink-0">excluída</span> : list.archived ? <span className="pill shrink-0">arquivada</span> : null}
      subtitle={`${list.bought}/${list.items} ${list.items === 1 ? 'item comprado' : 'itens comprados'} · ${formatBRL(list.spentCents)}`}
      dimmed={list.deleted}
      nested={nested}
    >
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
        <Fact label="Gasto" value={formatBRL(list.spentCents)} />
        <Fact label="Lançado no Racha" value={list.billedCents > 0 ? `${formatBRL(list.billedCents)}${unbilled > 0 ? ` (faltam ${formatBRL(unbilled)})` : ''}` : 'Nada ainda'} />
        <Fact label="Criada em" value={date(list.createdAt)} />
        <Fact label="Prazo" value={list.dueDate ? date(list.dueDate) : 'Sem prazo'} />
        {list.description ? <Fact label="Descrição" value={list.description} /> : null}
      </dl>
      {list.deleted ? null : (
        <div>
          <label htmlFor={`move-${list.id}`} className="mb-1 block text-xs text-muted">
            {pending === list.id ? 'Evento · salvando...' : 'Evento'}
          </label>
          <Select
            id={`move-${list.id}`}
            label="Evento da lista"
            disabled={pending !== null}
            value={list.eventId ?? ''}
            options={eventOptions}
            onChange={(value) => void act(list.id, () => backoffice.moveShoppingList(list.id, value || null), 'Lista movida')}
          />
        </div>
      )}
      <ListItems listId={list.id} />
      {asking === list.id ? (
        <Confirm label={`Excluir a lista "${list.name}" com ${list.items} ${list.items === 1 ? 'item' : 'itens'}? Some para o grupo, mas dá para restaurar aqui.`} busy={pending !== null} onNo={() => setAsking(null)} onYes={() => void act(list.id, () => backoffice.deleteShopping('lists', list.id), 'Lista excluída')} />
      ) : (
        <div className="flex flex-wrap gap-2">
          {list.deleted ? (
            <button type="button" className={actionSoft} disabled={pending !== null} aria-busy={pending === list.id} onClick={() => void act(list.id, () => backoffice.restoreShopping('lists', list.id), 'Lista restaurada')}>
              {pending === list.id ? <Spinner /> : <Undo2 size={14} className="shrink-0" />} Restaurar lista
            </button>
          ) : (
            <>
              <button type="button" className={actionSoft} disabled={pending !== null} aria-busy={pending === list.id} onClick={() => void act(list.id, () => backoffice.archiveShopping('lists', list.id, !list.archived), list.archived ? 'Lista desarquivada' : 'Lista arquivada')}>
                {pending === list.id ? <Spinner /> : list.archived ? <ArchiveRestore size={14} className="shrink-0" /> : <Archive size={14} className="shrink-0" />} {list.archived ? 'Desarquivar' : 'Arquivar'}
              </button>
              <button type="button" className={actionDanger} disabled={pending !== null} onClick={() => setAsking(list.id)}>
                <Trash2 size={14} className="shrink-0" /> Excluir lista
              </button>
            </>
          )}
        </div>
      )}
    </ExpandableRow>
  )
}

function Shopping() {
  const toast = useToast()
  const { data, error, reload } = useCached('shopping', () => backoffice.shopping(), { ttl: 60000 })
  const [asking, setAsking] = useState<string | null>(null)

  const { pending, run } = useAction()
  const act: ShoppingActions['act'] = (id, action, message) =>
    run(id, async () => {
      await action()
      toast.show(message)
      invalidateCached('shopping')
      invalidateCached('groups')
      await reload()
      setAsking(null)
    })
  const actions: ShoppingActions = { asking, setAsking, pending, act }

  if (error) {
    return (
      <p className="card p-4 text-sm text-negative" role="alert">
        {error}
      </p>
    )
  }
  if (!data) return <div className="skeleton h-40 rounded-2xl" aria-busy="true" />
  if (data.groups.length === 0) return <p className="card p-6 text-center text-sm text-muted">Nenhum evento ou lista criado ainda.</p>

  return (
    <div className="space-y-4">
      {data.groups.map((group) => {
        const lists = [...group.events.flatMap((event) => (event.deleted ? [] : event.lists)), ...group.loose].filter((list) => !list.deleted)
        const spent = lists.reduce((sum, list) => sum + list.spentCents, 0)
        const events = group.events.filter((event) => !event.deleted).map((event) => ({ value: event.id, label: event.name }))
        return (
          <section key={group.id} className="card space-y-3 p-5" aria-label={group.name}>
            <div className="flex items-center gap-2">
              <h2 className="min-w-0 flex-1 truncate text-lg font-bold">{group.name}</h2>
              {group.archived ? <span className="pill">arquivado</span> : null}
            </div>
            <p className="text-sm text-muted">
              {events.length} {events.length === 1 ? 'evento' : 'eventos'} · {lists.length} {lists.length === 1 ? 'lista' : 'listas'} · {formatBRL(spent)} gastos
            </p>
            <ul>
              {group.events.map((event) => {
                const eventSpent = event.lists.reduce((sum, list) => sum + (list.deleted ? 0 : list.spentCents), 0)
                const period = [event.startDate, event.endDate].filter((value): value is string => value !== null).map(date).join(' a ')
                return (
                  <ExpandableRow
                    key={event.id}
                    icon={<CalendarCheck size={18} aria-hidden="true" />}
                    title={event.name}
                    pills={event.deleted ? <span className="pill shrink-0">excluído</span> : event.archived ? <span className="pill shrink-0">arquivado</span> : null}
                    subtitle={`Evento · ${event.lists.length} ${event.lists.length === 1 ? 'lista' : 'listas'} · ${formatBRL(eventSpent)}`}
                    dimmed={event.deleted}
                  >
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
                      <Fact label="Período" value={period || 'Sem datas'} />
                      <Fact label="Local" value={event.location ?? 'Sem local'} />
                      <Fact label="Orçamento" value={event.budgetCents === null ? 'Sem orçamento' : `${formatBRL(event.budgetCents)} (usado ${formatBRL(eventSpent)})`} />
                      <Fact label="Criado em" value={date(event.createdAt)} />
                    </dl>
                    {event.lists.length > 0 ? (
                      <div>
                        <p className="mb-1 text-xs text-muted">Listas</p>
                        <ul className="rounded-2xl bg-raised px-3">
                          {event.lists.map((list) => (
                            <ListNode key={list.id} list={list} events={events} actions={actions} nested />
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {asking === event.id ? (
                      <Confirm
                        label={`Excluir o evento "${event.name}"? As ${event.lists.length} ${event.lists.length === 1 ? 'lista fica' : 'listas ficam'} soltas, sem evento. Dá para restaurar o evento aqui.`}
                        busy={pending !== null}
                        onNo={() => setAsking(null)}
                        onYes={() => void act(event.id, () => backoffice.deleteShopping('events', event.id), 'Evento excluído')}
                      />
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {event.deleted ? (
                          <button type="button" className={actionSoft} disabled={pending !== null} aria-busy={pending === event.id} onClick={() => void act(event.id, () => backoffice.restoreShopping('events', event.id), 'Evento restaurado')}>
                            {pending === event.id ? <Spinner /> : <Undo2 size={14} className="shrink-0" />} Restaurar evento
                          </button>
                        ) : (
                          <>
                            <button type="button" className={actionSoft} disabled={pending !== null} aria-busy={pending === event.id} onClick={() => void act(event.id, () => backoffice.archiveShopping('events', event.id, !event.archived), event.archived ? 'Evento desarquivado' : 'Evento arquivado')}>
                              {pending === event.id ? <Spinner /> : event.archived ? <ArchiveRestore size={14} className="shrink-0" /> : <Archive size={14} className="shrink-0" />} {event.archived ? 'Desarquivar' : 'Arquivar'}
                            </button>
                            <button type="button" className={actionDanger} disabled={pending !== null} onClick={() => setAsking(event.id)}>
                              <Trash2 size={14} className="shrink-0" /> Excluir evento
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </ExpandableRow>
                )
              })}
              {group.loose.map((list) => (
                <ListNode key={list.id} list={list} events={events} actions={actions} />
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}

function Security() {
  const toast = useToast()
  const { data, reload } = useCached('locks', () => backoffice.locks(), { ttl: 20000 })
  const clients = data?.clients ?? null
  const load = async () => {
    invalidateCached('locks')
    await reload()
  }

  const { pending, run } = useAction()

  const release = () =>
    run('release', async () => {
      const body = await backoffice.releaseLocks()
      toast.show(`${body.released} ${body.released === 1 ? 'cliente liberado' : 'clientes liberados'}`)
      await load()
    })

  return (
    <Section
      title="Tentativas de login"
      aside={
        clients && clients.length > 0 ? (
          <button type="button" className={actionSoft} disabled={pending !== null} aria-busy={pending !== null} onClick={() => void release()}>
            {pending !== null ? <Spinner /> : null} Liberar todos
          </button>
        ) : null
      }
    >
      <p className="text-sm text-muted">Aparelhos com erros de código ou de chave. Depois de muitas falhas ficam bloqueados por um tempo. Os identificadores são anônimos.</p>
      {clients === null ? (
        <div className="skeleton h-24 rounded-2xl" aria-busy="true" />
      ) : clients.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-positive">
          <CheckCircle2 size={18} /> Nenhum aparelho com falhas registradas.
        </p>
      ) : (
        <ul>
          {clients.map((item) => (
            <li key={item.client} className="flex items-center gap-3 border-t border-line py-2.5 first:border-t-0">
              <span className={`inline-flex size-9 items-center justify-center rounded-full ${item.lockedFor > 0 ? 'bg-negative/12 text-negative' : 'bg-raised text-muted'}`}>
                <Lock size={16} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-mono text-sm">{item.client}</span>
                <span className="block text-xs text-muted">{item.failures} {item.failures === 1 ? 'falha' : 'falhas'}</span>
              </span>
              <span className={`text-sm ${item.lockedFor > 0 ? 'font-semibold text-negative' : 'text-muted'}`}>{item.lockedFor > 0 ? `bloqueado ${Math.ceil(item.lockedFor / 60)} min` : 'em observação'}</span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}

export function BackOffice() {
  const { account, phase } = useApp()
  const [tab, setTabState] = useState<Tab>(view.tab)
  const setTab = (id: Tab) => {
    view.tab = id
    setTabState(id)
  }
  const [refreshKey, setRefreshKey] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const runRefresh = () => {
    if (refreshing) return
    setRefreshing(true)
    invalidateCached('')
    setRefreshKey((value) => value + 1)
    window.setTimeout(() => setRefreshing(false), 800)
  }
  const { pull, pulling } = usePullToRefresh(runRefresh, !refreshing)
  const shift = refreshing ? 56 : pull
  const shiftStyle = shift > 0 ? { transform: `translateY(${shift}px)`, transition: pulling ? 'none' : 'transform 220ms ease-out' } : undefined

  useEffect(() => {
    if (phase === 'ready' && account && !account.isAdmin) navigate('/')
  }, [phase, account])

  if (!account?.isAdmin) return null

  return (
    <div className="min-h-dvh">
      <RefreshIndicator pull={pull} busy={refreshing} />
      <div style={shiftStyle}>
      <header className="app-header text-ink">
        <div className="mx-auto flex max-w-[1100px] items-center gap-3 px-4 py-3 lg:px-8 lg:py-5">
          <button type="button" className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-raised hover:bg-overlay" aria-label="Voltar" onClick={closeAdmin}>
            <ArrowLeft size={20} />
          </button>
          <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-brand/14 text-brand">
            <LayoutDashboard size={22} />
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-xl font-bold">Back Office</h1>
            <p className="truncate text-xs text-muted">Só você vê esta área</p>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-[760px] space-y-5 px-4 pt-4 pb-16 md:pt-6 lg:max-w-[1100px] lg:px-8">
        <div className="flex gap-1 overflow-x-auto rounded-full bg-raised p-1" role="tablist" aria-label="Seções">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className={`min-h-9 flex-1 rounded-full px-3 text-sm font-semibold whitespace-nowrap ${tab === item.id ? 'bg-brand text-on-brand' : 'text-muted hover:text-ink'}`}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        {tab === 'overview' ? <Overview key={refreshKey} /> : null}
        {tab === 'accounts' ? <Accounts key={refreshKey} /> : null}
        {tab === 'groups' ? <Groups key={refreshKey} /> : null}
        {tab === 'shopping' ? <Shopping key={refreshKey} /> : null}
        {tab === 'security' ? <Security key={refreshKey} /> : null}
      </main>
      </div>
    </div>
  )
}
