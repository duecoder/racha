export const RANGES = {
  '1h': { seconds: 60 * 60, step: 5 * 60, label: '1 hora' },
  '6h': { seconds: 6 * 60 * 60, step: 5 * 60, label: '6 horas' },
  '24h': { seconds: 24 * 60 * 60, step: 30 * 60, label: '24 horas' },
  '7d': { seconds: 7 * 24 * 60 * 60, step: 3 * 60 * 60, label: '7 dias' },
  '30d': { seconds: 30 * 24 * 60 * 60, step: 24 * 60 * 60, label: '30 dias' },
} as const

export type RangeId = keyof typeof RANGES

export const RANGE_IDS = Object.keys(RANGES) as RangeId[]

export type OpsPoint = {
  t: number
  requests: number
  serverErrors: number
  clientErrors: number
  authFailures: number
  limited: number
  avgMs: number
}

export type OpsRow = Omit<OpsPoint, 'avgMs'> & { totalMs: number }

export type Anomaly = { id: string; severity: 'danger' | 'warning' | 'info'; title: string; detail: string; at?: number }

export function alignedStart(now: number, seconds: number, step: number): number {
  return Math.floor((now - seconds) / step) * step
}

export function bucketRows(rows: OpsRow[], start: number, end: number, step: number): OpsPoint[] {
  const count = Math.max(1, Math.ceil((end - start) / step))
  const acc = Array.from({ length: count }, (_, index) => ({
    t: start + index * step,
    requests: 0,
    serverErrors: 0,
    clientErrors: 0,
    authFailures: 0,
    limited: 0,
    totalMs: 0,
  }))
  for (const row of rows) {
    const index = Math.floor((row.t - start) / step)
    const slot = acc[index]
    if (!slot) continue
    slot.requests += row.requests
    slot.serverErrors += row.serverErrors
    slot.clientErrors += row.clientErrors
    slot.authFailures += row.authFailures
    slot.limited += row.limited
    slot.totalMs += row.totalMs
  }
  return acc.map(({ totalMs, ...rest }) => ({ ...rest, avgMs: rest.requests === 0 ? 0 : Math.round(totalMs / rest.requests) }))
}

export type CfRow = { t: number; requests: number; errors: number; cpuP50: number; cpuP99: number; wallP50: number; wallP99: number }

export type CfPoint = CfRow

export function bucketCf(rows: CfRow[], start: number, end: number, step: number): CfPoint[] {
  const count = Math.max(1, Math.ceil((end - start) / step))
  const acc = Array.from({ length: count }, (_, index) => ({
    t: start + index * step,
    requests: 0,
    errors: 0,
    p50: 0,
    p99: 0,
    w50: 0,
    w99: 0,
  }))
  for (const row of rows) {
    const slot = acc[Math.floor((row.t - start) / step)]
    if (!slot) continue
    const total = slot.requests + row.requests
    const weigh = (current: number, next: number) => (total === 0 ? 0 : (current * slot.requests + next * row.requests) / total)
    slot.p50 = weigh(slot.p50, row.cpuP50)
    slot.w50 = weigh(slot.w50, row.wallP50)
    slot.p99 = Math.max(slot.p99, row.cpuP99)
    slot.w99 = Math.max(slot.w99, row.wallP99)
    slot.requests = total
    slot.errors += row.errors
  }
  return acc.map((slot) => ({ t: slot.t, requests: slot.requests, errors: slot.errors, cpuP50: round1(slot.p50), cpuP99: round1(slot.p99), wallP50: round1(slot.w50), wallP99: round1(slot.w99) }))
}

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`
}

export function detectAnomalies(points: OpsPoint[], cfErrors = 0): Anomaly[] {
  const found: Anomaly[] = []
  const total = points.reduce((sum, point) => sum + point.requests, 0)

  const server = points.reduce((sum, point) => sum + point.serverErrors, 0)
  if (server > 0) {
    const worst = points.reduce((best, point) => (point.serverErrors > best.serverErrors ? point : best), points[0]!)
    const rate = total === 0 ? 0 : server / total
    found.push({
      id: 'server-errors',
      severity: rate >= 0.05 ? 'danger' : 'warning',
      title: plural(server, 'erro do servidor (5xx)', 'erros do servidor (5xx)'),
      detail: `${Math.round(rate * 1000) / 10}% das requisições do período`,
      at: worst.t,
    })
  }

  const limited = points.reduce((sum, point) => sum + point.limited, 0)
  if (limited > 0) {
    const at = [...points].reverse().find((point) => point.limited > 0)?.t
    found.push({ id: 'rate-limited', severity: 'warning', title: plural(limited, 'bloqueio por excesso de tentativas', 'bloqueios por excesso de tentativas'), detail: 'Respostas 429 no login ou no back-office', at })
  }

  const authFailures = points.reduce((sum, point) => sum + point.authFailures, 0)
  if (authFailures >= 10) {
    const worst = points.reduce((best, point) => (point.authFailures > best.authFailures ? point : best), points[0]!)
    found.push({ id: 'auth-failures', severity: 'warning', title: `${authFailures} falhas de login`, detail: 'Muitas respostas 401 nas rotas de autenticação', at: worst.t })
  }

  const active = points.filter((point) => point.requests > 0)
  const base = median(active.map((point) => point.requests))
  const spike = points.reduce((best, point) => (point.requests > best.requests ? point : best), points[0]!)
  if (spike.requests >= 30 && spike.requests >= base * 4 && active.length >= 3) {
    found.push({ id: 'spike', severity: 'info', title: `Pico de ${spike.requests} requisições`, detail: `Cerca de ${Math.round(spike.requests / Math.max(1, base))}× o ritmo típico`, at: spike.t })
  }

  const timed = points.filter((point) => point.requests > 0)
  if (timed.length >= 6) {
    const cut = Math.floor((timed.length * 2) / 3)
    const avg = (list: OpsPoint[]) => {
      const reqs = list.reduce((sum, point) => sum + point.requests, 0)
      return reqs === 0 ? 0 : list.reduce((sum, point) => sum + point.avgMs * point.requests, 0) / reqs
    }
    const before = avg(timed.slice(0, cut))
    const after = avg(timed.slice(cut))
    if (after >= 200 && after >= before * 2) {
      found.push({ id: 'latency', severity: 'warning', title: 'Resposta mais lenta que o normal', detail: `${Math.round(after)} ms agora contra ${Math.round(before)} ms antes` })
    }
  }

  if (cfErrors > 0) {
    found.push({ id: 'cf-errors', severity: 'warning', title: plural(cfErrors, 'invocação com erro na Cloudflare', 'invocações com erro na Cloudflare'), detail: 'Exceções ou limites de recurso do Worker' })
  }

  const order = { danger: 0, warning: 1, info: 2 }
  return found.sort((a, b) => order[a.severity] - order[b.severity])
}

const ID_PART = /^[0-9a-f]{8,}(?:-[0-9a-f-]+)?$/i

export function normalizeRoute(path: string): string {
  const parts = path.split('/').filter((part) => part !== '')
  const out: string[] = []
  parts.forEach((part, index) => {
    const prev = parts[index - 1]
    if (prev === 'groups' && index === 2) out.push(':gid')
    else if (prev !== undefined && ['entries', 'members', 'invites'].includes(prev) && index >= 3) out.push(':id')
    else if (prev === 'invites' && index === 2) out.push(':token')
    else if (ID_PART.test(part)) out.push(':id')
    else out.push(part)
  })
  return `/${out.join('/')}`
}
