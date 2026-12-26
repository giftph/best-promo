import { useEffect, useRef } from 'react'

const SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined
export const turnstileConfigurado = Boolean(SITE_KEY)

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string
      remove: (id: string) => void
    }
  }
}

let carregando: Promise<void> | null = null
function carregarScript() {
  carregando ??= new Promise((ok, falha) => {
    const s = document.createElement('script')
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    s.async = true
    s.onload = () => ok()
    s.onerror = () => falha(new Error('turnstile'))
    document.head.appendChild(s)
  })
  return carregando
}

export function Turnstile({ onToken }: { onToken: (t: string | null) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!SITE_KEY) return
    let id: string | undefined
    carregarScript()
      .then(() => {
        if (!ref.current || !window.turnstile) return
        id = window.turnstile.render(ref.current, {
          sitekey: SITE_KEY,
          theme: 'dark',
          callback: (t: string) => onToken(t),
          'expired-callback': () => onToken(null),
          'error-callback': () => onToken(null),
        })
      })
      .catch(() => onToken(null))
    return () => {
      if (id) window.turnstile?.remove(id)
    }
  }, [onToken])
  if (!SITE_KEY) return null
  return <div ref={ref} className="my-3 flex justify-center" />
}
