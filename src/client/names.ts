import type { GroupState } from '../shared/contract'

export type Names = (id: string) => string

export function makeNames(state: GroupState): Names {
  const map = new Map(state.members.map((member) => [member.id, member.name]))
  return (id) => map.get(id) ?? 'Alguém'
}

export function subject(id: string, meId: string | null, names: Names): string {
  return id === meId ? 'Você' : names(id)
}
