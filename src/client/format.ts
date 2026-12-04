const monthFormatter = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const dayFormatter = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short', timeZone: 'UTC' })

function asDate(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00Z`)
}

export function monthLabel(isoDate: string): string {
  return monthFormatter.format(asDate(isoDate))
}

export function dayLabel(isoDate: string): string {
  return dayFormatter.format(asDate(isoDate)).replace('.', '')
}

export function todayIso(): string {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

const PALETTE = [
  ['#E6E0FF', '#4A3BC4'],
  ['#D9F2E6', '#17734D'],
  ['#FFE3DC', '#B23A26'],
  ['#DCEBFF', '#1F5AA6'],
  ['#FFF1CC', '#8A6100'],
  ['#F8DDF0', '#9B2F7C'],
  ['#DDF4F4', '#1B7474'],
  ['#EDE6DC', '#6E5A3A'],
] as const

export function avatarColors(name: string): { background: string; color: string } {
  let hash = 0
  for (const char of name.toLowerCase()) hash = (hash * 31 + char.codePointAt(0)!) >>> 0
  const [background, color] = PALETTE[hash % PALETTE.length]!
  return { background, color }
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  const first = parts[0]!.charAt(0)
  const last = parts.length > 1 ? parts[parts.length - 1]!.charAt(0) : ''
  return (first + last).toUpperCase()
}
