const SCRIPT_URL = 'https://accounts.google.com/gsi/client'

export type CredentialResponse = { credential?: string }

type ButtonOptions = {
  type?: 'standard'
  theme?: 'outline' | 'filled_blue' | 'filled_black'
  size?: 'large' | 'medium' | 'small'
  text?: 'signin_with' | 'continue_with'
  shape?: 'rectangular' | 'pill'
  locale?: string
  width?: number
}

export type GoogleIdentity = {
  initialize: (config: { client_id: string; callback: (response: CredentialResponse) => void; ux_mode?: 'popup'; use_fedcm_for_prompt?: boolean }) => void
  renderButton: (parent: HTMLElement, options: ButtonOptions) => void
}

type GoogleWindow = Window & { google?: { accounts?: { id?: GoogleIdentity } } }

let loading: Promise<GoogleIdentity> | null = null

function identity(): GoogleIdentity | undefined {
  return (window as GoogleWindow).google?.accounts?.id
}

export function loadGoogle(): Promise<GoogleIdentity> {
  const ready = identity()
  if (ready) return Promise.resolve(ready)
  if (loading) return loading
  loading = new Promise<GoogleIdentity>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = SCRIPT_URL
    script.async = true
    script.defer = true
    script.onload = () => {
      const loaded = identity()
      if (loaded) resolve(loaded)
      else reject(new Error('google indisponível'))
    }
    script.onerror = () => reject(new Error('google indisponível'))
    document.head.appendChild(script)
  }).catch((error: unknown) => {
    loading = null
    throw error
  })
  return loading
}


