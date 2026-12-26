import type { ReactNode } from 'react'
import { useCallback, useState } from 'react'
import { Link } from 'react-router'
import { Turnstile, turnstileConfigurado } from '../components/Turnstile'
import { Logo, Pagina } from '../components/ui'
import { supabaseConfigurado } from '../lib/supabase'
import { useAuth } from './AuthProvider'

function IconeGoogle() {
  return (
    <svg viewBox="0 0 48 48" className="size-5" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  )
}

// Tela de boas-vindas + login com Google (Turnstile antes, quando configurado).
export function TelaLogin({ redirectPath }: { redirectPath?: string }) {
  const { entrarComGoogle } = useAuth()
  const [captcha, setCaptcha] = useState<string | null>(null)
  const onToken = useCallback((t: string | null) => setCaptcha(t), [])
  return (
    <Pagina>
      <div className="mx-auto max-w-md rounded-3xl border border-borda bg-white p-6 text-center shadow-card lg:mt-10 lg:p-10">
        <div className="mb-6 flex justify-center">
          <Logo tamanho="lg" />
        </div>
        <h1 className="text-2xl font-extrabold">Bem-vindo ao Best Promo!</h1>
        <p className="mt-2 text-sm text-tinta-2">Faça login para acessar as melhores ofertas e ganhar cashback.</p>
        <Turnstile onToken={onToken} />
        <button
          onClick={() => entrarComGoogle(redirectPath)}
          disabled={!supabaseConfigurado || (turnstileConfigurado && !captcha)}
          className="mt-6 flex h-12 w-full items-center justify-center gap-3 rounded-xl border border-borda bg-white font-semibold shadow-card hover:bg-lavanda disabled:opacity-50"
        >
          <IconeGoogle />
          Continuar com Google
        </button>
        <p className="mt-6 text-xs text-tinta-3">
          Ao continuar, você concorda com nossos <Link to="/termos" className="font-semibold text-tinta-2 underline">Termos de Uso</Link> e{' '}
          <Link to="/privacidade" className="font-semibold text-tinta-2 underline">Política de Privacidade</Link>.
        </p>
      </div>
    </Pagina>
  )
}

export function RequireAuth({ titulo, children }: { titulo: string; children: ReactNode }) {
  const { session, carregando } = useAuth()
  if (carregando) return <Pagina titulo={titulo}><div className="h-40 animate-pulse rounded-3xl bg-white" /></Pagina>
  if (!session) return <TelaLogin redirectPath={window.location.pathname} />
  return <>{children}</>
}
