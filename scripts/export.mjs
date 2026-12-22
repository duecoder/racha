import { mkdir, writeFile } from 'node:fs/promises'

const baseUrl = process.env.GROUP_URL
const key = process.env.ADMIN_KEY

if (!baseUrl || !key) {
  console.error('Defina GROUP_URL e ADMIN_KEY. Exemplo: GROUP_URL=https://racha.seu-subdominio.workers.dev ADMIN_KEY=... pnpm run export')
  process.exit(1)
}

const url = new URL('/api/admin/export', baseUrl)
const response = await fetch(url, { headers: { 'X-Admin-Key': key } })

if (!response.ok) {
  console.error(`Falha ao exportar: HTTP ${response.status}`)
  process.exit(1)
}

const data = await response.json()
const day = new Date().toISOString().slice(0, 10)
await mkdir('exports', { recursive: true })
const file = `exports/racha-${day}.json`
await writeFile(file, `${JSON.stringify(data, null, 2)}\n`)
const people = data.groups.reduce((total, group) => total + group.members.length, 0)
const entries = data.groups.reduce((total, group) => total + group.entries.length, 0)
const lists = data.groups.reduce((total, group) => total + (group.shopping?.lists.length ?? 0), 0)
console.log(`Salvo em ${file}: ${data.groups.length} grupos, ${people} pessoas, ${entries} lançamentos, ${lists} listas`)
