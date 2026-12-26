import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Botao, campo, Pagina } from '../components/ui'
import { supabase } from '../lib/supabase'
import { useAuth } from './AuthProvider'

type Estado =
  | { t: 'checando' }
  | { t: 'ok' }
  | { t: 'desafio'; factorId: string }
  | { t: 'cadastro'; factorId: string; qr: string; segredo: string }
  | { t: 'erro'; msg: string }

// UI apenas. A proteção real está no banco (is_admin() exige papel admin + aal2).
export function RequireAdmin({ children }: { children: ReactNode }) {
  const { session, profile, carregando } = useAuth()
  const [estado, setEstado] = useState<Estado>({ t: 'checando' })
  const [codigo, setCodigo] = useState('')

  const checar = useCallback(async () => {
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
    if (aal?.currentLevel === 'aal2') return setEstado({ t: 'ok' })

    const { data: f, error } = await supabase.auth.mfa.listFactors()
    if (error) return setEstado({ t: 'erro', msg: 'Falha ao consultar MFA.' })
    const verificado = f.totp.find((x) => x.status === 'verified')
    if (verificado) return setEstado({ t: 'desafio', factorId: verificado.id })

    // Remove cadastros pendentes antes de iniciar outro.
    for (const x of f.all.filter((x) => x.status === 'unverified')) {
      await supabase.auth.mfa.unenroll({ factorId: x.id })
    }
    const { data: e, error: errE } = await supabase.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: 'Best Promo admin',
    })
    if (errE || !e) return setEstado({ t: 'erro', msg: 'Falha ao iniciar cadastro do MFA.' })
    setEstado({ t: 'cadastro', factorId: e.id, qr: e.totp.qr_code, segredo: e.totp.secret })
  }, [])

  useEffect(() => {
    if (session && profile?.papel === 'admin') void checar()
  }, [session, profile, checar])

  if (carregando) return <Pagina titulo="Painel Admin"><p className="text-sm text-tinta-3">Carregando…</p></Pagina>
  if (!session || profile?.papel !== 'admin') {
    return <Pagina titulo="Painel Admin"><p className="text-sm text-tinta-3">Acesso restrito.</p></Pagina>
  }
  if (estado.t === 'ok') return <>{children}</>
  if (estado.t === 'checando') return <Pagina titulo="Painel Admin"><p className="text-sm text-tinta-3">Verificando MFA…</p></Pagina>
  if (estado.t === 'erro') return <Pagina titulo="Painel Admin"><p className="text-sm text-red-600">{estado.msg}</p></Pagina>

  const verificar = async () => {
    if (!/^\d{6}$/.test(codigo)) return
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: estado.factorId, code: codigo })
    setCodigo('')
    if (error) return setEstado({ ...estado })
    setEstado({ t: 'ok' })
  }

  return (
    <Pagina titulo="Verificação em duas etapas">
      <div className="mx-auto max-w-md rounded-3xl border border-borda bg-white p-6 shadow-card">
      {estado.t === 'cadastro' && (
        <div className="mb-4 space-y-2 text-sm">
          <p className="text-tinta-3">Escaneie no app autenticador (Google Authenticator, 1Password, etc.).</p>
          <img src={estado.qr} alt="QR code do MFA" className="mx-auto h-48 w-48 rounded-lg bg-white p-2" />
          <p className="break-all text-center font-mono text-xs text-tinta-3">{estado.segredo}</p>
        </div>
      )}
      <div className="flex gap-2">
        <input
          className={campo}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          placeholder="Código de 6 dígitos"
          value={codigo}
          onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ''))}
        />
        <Botao onClick={verificar} disabled={codigo.length !== 6}>Verificar</Botao>
      </div>
      </div>
    </Pagina>
  )
}
