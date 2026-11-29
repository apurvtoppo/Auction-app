import { useEffect, useRef, useState } from 'react'

// The small part of Google Identity Services (https://accounts.google.com/gsi/client) we use.
interface GoogleCredentialResponse {
  credential: string
}
interface GoogleIdApi {
  initialize: (config: { client_id: string; callback: (res: GoogleCredentialResponse) => void; ux_mode?: 'popup' }) => void
  renderButton: (
    parent: HTMLElement,
    options: { theme?: 'outline' | 'filled_blue'; size?: 'large'; text?: 'signin_with' | 'signup_with' | 'continue_with'; width?: number; shape?: 'pill' },
  ) => void
}
declare global {
  interface Window {
    google?: { accounts: { id: GoogleIdApi } }
  }
}

const SCRIPT_SRC = 'https://accounts.google.com/gsi/client'
let scriptPromise: Promise<void> | null = null

function loadGoogleScript(): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve()
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = SCRIPT_SRC
      script.async = true
      script.onload = () => resolve()
      script.onerror = () => {
        scriptPromise = null
        reject(new Error('Google sign-in could not load.'))
      }
      document.head.appendChild(script)
    })
  }
  return scriptPromise
}

/**
 * Google's own "Sign in with Google" button. Google hands us a signed ID token, which the
 * server checks before trusting it. `onCredential` always sees the latest props, so the page
 * can read the PIN or name typed after the button appeared.
 */
export function GoogleButton({
  clientId,
  text,
  onCredential,
}: {
  clientId: string
  text: 'signin_with' | 'signup_with'
  onCredential: (credential: string) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const callback = useRef(onCredential)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    callback.current = onCredential
  }, [onCredential])

  useEffect(() => {
    let cancelled = false
    loadGoogleScript()
      .then(() => {
        const api = window.google?.accounts.id
        if (cancelled || !api || !box.current) return
        api.initialize({ client_id: clientId, callback: (res) => callback.current(res.credential), ux_mode: 'popup' })
        box.current.replaceChildren()
        api.renderButton(box.current, { theme: 'outline', size: 'large', text, shape: 'pill', width: 300 })
      })
      .catch(() => !cancelled && setFailed(true))
    return () => {
      cancelled = true
    }
  }, [clientId, text])

  if (failed) {
    return <p className="text-center text-sm text-slate-500">Google sign-in isn't available right now.</p>
  }
  return <div ref={box} className="flex min-h-11 justify-center" data-testid="google-button" />
}
