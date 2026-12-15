const LEGACY_NAMES = ['racha.key', 'racha.me']

const LAST_GROUP = 'racha.group'

export function clearLegacyStorage(): void {
  try {
    for (const name of LEGACY_NAMES) localStorage.removeItem(name)
  } catch {
    return
  }
}

export function readLastGroup(): string | null {
  try {
    return localStorage.getItem(LAST_GROUP)
  } catch {
    return null
  }
}

export function writeLastGroup(id: string | null): void {
  try {
    if (id === null) localStorage.removeItem(LAST_GROUP)
    else localStorage.setItem(LAST_GROUP, id)
  } catch {
    return
  }
}
