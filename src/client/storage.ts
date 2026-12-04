const KEY_NAME = 'racha.key'
const ME_NAME = 'racha.me'

function read(name: string): string | null {
  try {
    return localStorage.getItem(name)
  } catch {
    return null
  }
}

function write(name: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(name)
    else localStorage.setItem(name, value)
  } catch {
    return
  }
}

export const storage = {
  getKey: () => read(KEY_NAME),
  setKey: (value: string | null) => write(KEY_NAME, value),
  getMe: () => read(ME_NAME),
  setMe: (value: string | null) => write(ME_NAME, value),
}
