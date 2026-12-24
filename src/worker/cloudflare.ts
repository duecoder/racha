import type { CfRow } from '../shared/ops'
import type { Env } from './env'

const ENDPOINT = 'https://api.cloudflare.com/client/v4'

export type D1Row = { t: number; reads: number; writes: number; rowsRead: number; rowsWritten: number; p50: number; p99: number }

export function cloudflareConfigured(env: Env): boolean {
  return Boolean(env.CF_API_TOKEN && env.CF_ACCOUNT_ID && env.WORKER_NAME)
}

async function graphql<T>(env: Env, query: string, variables: Record<string, unknown>): Promise<T> {
  const response = await fetch(`${ENDPOINT}/graphql`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.CF_API_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  })
  if (!response.ok) throw new Error(response.status === 401 || response.status === 403 ? 'Token da Cloudflare sem permissão de leitura de Analytics' : `Cloudflare respondeu ${response.status}`)
  const body = (await response.json()) as { data?: T; errors?: { message: string }[] | null }
  if (body.errors?.length) throw new Error(body.errors[0]!.message)
  if (!body.data) throw new Error('Resposta vazia da Cloudflare')
  return body.data
}

const iso = (seconds: number) => new Date(seconds * 1000).toISOString().replace(/\.\d+Z$/, 'Z')
const epoch = (value: string) => Math.floor(Date.parse(value) / 1000)

export async function fetchWorkerSeries(env: Env, start: number, end: number): Promise<CfRow[]> {
  const fine = end - start <= 25 * 3600
  const dimension = fine ? 'datetimeFiveMinutes' : 'datetimeHour'
  const query = `query($a:String!,$s:Time!,$e:Time!,$n:String!){viewer{accounts(filter:{accountTag:$a}){workersInvocationsAdaptive(limit:10000,filter:{datetime_geq:$s,datetime_leq:$e,scriptName:$n},orderBy:[${dimension}_ASC]){dimensions{${dimension}} sum{requests errors} quantiles{cpuTimeP50 cpuTimeP99 wallTimeP50 wallTimeP99}}}}}`
  type Result = { viewer: { accounts: { workersInvocationsAdaptive: { dimensions: Record<string, string>; sum: { requests: number; errors: number }; quantiles: { cpuTimeP50: number; cpuTimeP99: number; wallTimeP50: number; wallTimeP99: number } }[] }[] } }
  const data = await graphql<Result>(env, query, { a: env.CF_ACCOUNT_ID, s: iso(start), e: iso(end), n: env.WORKER_NAME })
  const rows = data.viewer.accounts[0]?.workersInvocationsAdaptive ?? []
  return rows.map((row) => ({
    t: epoch(row.dimensions[dimension]!),
    requests: row.sum.requests,
    errors: row.sum.errors,
    cpuP50: row.quantiles.cpuTimeP50 / 1000,
    cpuP99: row.quantiles.cpuTimeP99 / 1000,
    wallP50: row.quantiles.wallTimeP50 / 1000,
    wallP99: row.quantiles.wallTimeP99 / 1000,
  }))
}

export async function fetchD1Series(env: Env, start: number, end: number): Promise<D1Row[]> {
  if (!env.D1_DATABASE_ID) return []
  const query = `query($a:String!,$s:Time!,$e:Time!,$d:String!){viewer{accounts(filter:{accountTag:$a}){d1AnalyticsAdaptiveGroups(limit:10000,filter:{datetime_geq:$s,datetime_leq:$e,databaseId:$d},orderBy:[datetimeHour_ASC]){dimensions{datetimeHour} sum{readQueries writeQueries rowsRead rowsWritten} quantiles{queryBatchTimeMsP50 queryBatchTimeMsP99}}}}}`
  type Result = { viewer: { accounts: { d1AnalyticsAdaptiveGroups: { dimensions: { datetimeHour: string }; sum: { readQueries: number; writeQueries: number; rowsRead: number; rowsWritten: number }; quantiles: { queryBatchTimeMsP50: number; queryBatchTimeMsP99: number } }[] }[] } }
  const data = await graphql<Result>(env, query, { a: env.CF_ACCOUNT_ID, s: iso(start), e: iso(end), d: env.D1_DATABASE_ID })
  const rows = data.viewer.accounts[0]?.d1AnalyticsAdaptiveGroups ?? []
  return rows.map((row) => ({
    t: epoch(row.dimensions.datetimeHour),
    reads: row.sum.readQueries,
    writes: row.sum.writeQueries,
    rowsRead: row.sum.rowsRead,
    rowsWritten: row.sum.rowsWritten,
    p50: row.quantiles.queryBatchTimeMsP50,
    p99: row.quantiles.queryBatchTimeMsP99,
  }))
}

export async function fetchD1Size(env: Env): Promise<number | null> {
  if (!env.D1_DATABASE_ID) return null
  const response = await fetch(`${ENDPOINT}/accounts/${env.CF_ACCOUNT_ID}/d1/database/${env.D1_DATABASE_ID}`, { headers: { Authorization: `Bearer ${env.CF_API_TOKEN}` } })
  if (!response.ok) return null
  const body = (await response.json()) as { result?: { file_size?: number } }
  return body.result?.file_size ?? null
}
