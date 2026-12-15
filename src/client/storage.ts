const LEGACY_NAMES = ['racha.key', 'racha.me']

export function clearLegacyStorage(): void {
  try {
    for (const name of LEGACY_NAMES) localStorage.removeItem(name)
  } catch {
    return
  }
}
