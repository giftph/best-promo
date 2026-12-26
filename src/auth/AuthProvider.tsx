import type { Session } from '@supabase/supabase-js'
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { CASHBACK_PCT_PADRAO } from '../lib/format'
import { supabase, supabaseConfigurado } from '../lib/supabase'
import type { PlanoInfo, Profile } from '../lib/types'

interface AuthCtx {
  session: Session | null
  profile: Profile | null
  planos: PlanoInfo[]
  meuPlano: PlanoInfo | null
  cashbackPct: number
  carregando: boolean
  entrarComGoogle: (redirectPath?: string, forcarConta?: boolean) => Promise<void>
  sair: () => Promise<void>
  recarregarPerfil: () => Promise<void>
}

const Ctx = createContext<AuthCtx | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [planos, setPlanos] = useState<PlanoInfo[]>([])
  const [carregando, setCarregando] = useState(supabaseConfigurado)

  const carregarPerfil = useCallback(async (userId: string | undefined) => {
    if (!userId) return setProfile(null)
    const { data } = await supabase
      .from('profiles')
      .select('id, nome, plano, papel, chave_pix, pix_alterada_em')
      .eq('id', userId)
      .maybeSingle()
    setProfile((data as Profile | null) ?? null)
  }, [])

  useEffect(() => {
    if (!supabaseConfigurado) return
    supabase
      .from('plans')
      .select('*')
      .order('ordem')
      .then(({ data }) => setPlanos((data as PlanoInfo[]) ?? []))
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session)
      await carregarPerfil(data.session?.user.id)
      setCarregando(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((_evt, s) => {
      setSession(s)
      // Fora do callback para não travar o cliente de auth.
      setTimeout(() => void carregarPerfil(s?.user.id), 0)
    })
    return () => sub.subscription.unsubscribe()
  }, [carregarPerfil])

  const entrarComGoogle = async (redirectPath = '/conta', forcarConta = false) => {
    await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}${redirectPath}`,
        queryParams: forcarConta ? { prompt: 'select_account' } : undefined,
      },
    })
  }

  const sair = async () => {
    await supabase.auth.signOut()
    setProfile(null)
  }

  const meuPlano = planos.find((p) => p.id === (profile?.plano ?? 'basico')) ?? null

  return (
    <Ctx.Provider
      value={{
        session,
        profile,
        planos,
        meuPlano,
        cashbackPct: meuPlano ? Number(meuPlano.cashback_pct) : CASHBACK_PCT_PADRAO,
        carregando,
        entrarComGoogle,
        sair,
        recarregarPerfil: () => carregarPerfil(session?.user.id),
      }}
    >
      {children}
    </Ctx.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const c = useContext(Ctx)
  if (!c) throw new Error('useAuth fora do AuthProvider')
  return c
}

// Login recente (≤ 5 min) — o banco confere o mesmo critério em alterar_chave_pix().
// eslint-disable-next-line react-refresh/only-export-components
export function loginRecente(session: Session | null): boolean {
  if (!session) return false
  try {
    const payload = JSON.parse(atob(session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    const ts = Math.max(...(payload.amr ?? []).map((a: { timestamp: number }) => a.timestamp))
    return Date.now() / 1000 - ts <= 300
  } catch {
    return false
  }
}
