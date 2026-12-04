import { mkdir, writeFile } from 'node:fs/promises'

const baseUrl = process.env.GROUP_URL
const key = process.env.GROUP_KEY

if (!baseUrl || !key) {
  console.error('Defina GROUP_URL e GROUP_KEY. Exemplo: GROUP_URL=https://racha.seu-subdominio.workers.dev GROUP_KEY=... pnpm run export')
  process.exit(1)
}

const url = new URL('/api/export', baseUrl)
const response = await fetch(url, { headers: { 'X-Group-Key': key } })

if (!response.ok) {
  console.error(`Falha ao exportar: HTTP ${response.status}`)
  process.exit(1)
}

const data = await response.json()
const day = new Date().toISOString().slice(0, 10)
await mkdir('exports', { recursive: true })
const file = `exports/racha-${day}.json`
await writeFile(file, `${JSON.stringify(data, null, 2)}\n`)
console.log(`Salvo em ${file}: ${data.members.length} pessoas, ${data.entries.length} lançamentos`)
