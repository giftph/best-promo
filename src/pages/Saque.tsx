import { Banknote, ShieldCheck, Smartphone } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useAuth } from '../auth/AuthProvider'
import { RequireAuth } from '../auth/RequireAuth'
import { Aviso, Botao, Card, campo, IconeCirculo, Pagina, Rotulo, Selo } from '../components/ui'
import { formatBRL, formatData, msgErro } from '../lib/format'
import { supabase } from '../lib/supabase'
import type { Saque as TSaque } from '../lib/types'

const STATUS: Record<TSaque['status'], { rotulo: string; cor: 'roxo' | 'verde' | 'cinza' | 'vermelho' }> = {
  solicitado: { rotulo: 'Em análise', cor: 'roxo' },
  aprovado: { rotulo: 'Aprovado', cor: 'roxo' },
  pago: { rotulo: 'Pago', cor: 'verde' },
  rejeitado: { rotulo: 'Recusado', cor: 'vermelho' },
}

export function Saque() {
  return (
    <RequireAuth titulo="Sacar via Pix">
      <SaqueConteudo />
    </RequireAuth>
  )
}

function SaqueConteudo() {
  const { profile } = useAuth()
  const [disp, setDisp] = useState(0)
  const [saques, setSaques] = useState<TSaque[]>([])
  const [valor, setValor] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  const carregar = useCallback(async () => {
    const { data } = await supabase.rpc('meu_saldo').single()
    setDisp(Number((data as { disponivel: number } | null)?.disponivel ?? 0))
    const { data: s } = await supabase
      .from('withdrawals')
      .select('id, user_id, valor, chave_pix, status, liberado_em, motivo, created_at')
      .order('created_at', { ascending: false })
      .limit(20)
    setSaques((s as TSaque[]) ?? [])
  }, [])

  useEffect(() => {
    void carregar()
  }, [carregar])

  const aberto = saques.some((s) => s.status === 'solicitado' || s.status === 'aprovado')

  const pedir = async () => {
    const v = Number(valor.replace(',', '.'))
    if (!(v > 0) || Math.round(v * 100) !== v * 100) return setMsg('Valor inválido.')
    setEnviando(true) // evita clique duplo; o banco também impede saques simultâneos
    const { error } = await supabase.rpc('solicitar_saque', { p_valor: v })
    setEnviando(false)
    setMsg(error ? msgErro(error) : 'Pedido enviado! Você será pago via Pix após a análise.')
    if (!error) setValor('')
    await carregar()
  }

  return (
    <Pagina titulo="Sacar via Pix" voltar>
      <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
        <Card className="space-y-5 p-5 lg:p-6">
          <div className="text-center">
            <span className="mx-auto mb-3 grid size-20 place-items-center rounded-3xl bg-gradient-to-br from-roxo-100 to-roxo-50 text-roxo-500">
              <Smartphone className="size-10" />
            </span>
            <h2 className="text-xl font-extrabold">Solicite seu saque</h2>
            <p className="text-sm text-tinta-2">Seu saldo disponível para saque:</p>
            <p className="text-3xl font-extrabold text-verde-600">{formatBRL(disp)}</p>
          </div>

          {!profile?.chave_pix ? (
            <Aviso tom="alerta">
              Cadastre uma chave Pix em <Link to="/conta" className="font-semibold underline">Conta</Link> antes de sacar.
            </Aviso>
          ) : aberto ? (
            <Aviso>Você já tem um saque em andamento. Aguarde a conclusão.</Aviso>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-tinta-2">
                Chave Pix: <strong className="text-tinta">••••{profile.chave_pix.slice(-4)}</strong>{' '}
                <Link to="/conta" className="text-roxo-600 underline">trocar</Link>
              </p>
              <div>
                <Rotulo htmlFor="valor">Valor</Rotulo>
                <input id="valor" className={campo} inputMode="decimal" placeholder="R$ 0,00" value={valor} onChange={(e) => setValor(e.target.value)} />
              </div>
              <Botao variante="verde" className="h-12 w-full text-base" onClick={pedir} disabled={enviando || !valor}>
                Solicitar saque
              </Botao>
            </div>
          )}
          {msg && <Aviso tom="alerta">{msg}</Aviso>}

          <div className="flex items-center gap-3 rounded-xl bg-lavanda p-3 text-xs text-tinta-2">
            <ShieldCheck className="size-5 shrink-0 text-verde-600" />
            O saque é aprovado manualmente pela equipe. Trocar a chave Pix adia saques em 24 h por segurança.
          </div>
        </Card>

        <div>
          <h2 className="mb-3 text-lg font-bold">Seus saques</h2>
          {saques.length === 0 ? (
            <p className="text-sm text-tinta-3">Nenhum saque ainda.</p>
          ) : (
            <Card className="divide-y divide-borda p-0">
              {saques.map((s) => (
                <div key={s.id} className="flex items-center gap-3 px-4 py-3">
                  <IconeCirculo cor="laranja"><Banknote className="size-5" /></IconeCirculo>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">{formatBRL(s.valor)}</p>
                    <p className="text-xs text-tinta-3">
                      {formatData(s.created_at)}
                      {s.status === 'solicitado' && new Date(s.liberado_em) > new Date() && ` · liberado em ${formatData(s.liberado_em)}`}
                      {s.motivo && ` · ${s.motivo}`}
                    </p>
                  </div>
                  <Selo cor={STATUS[s.status].cor}>{STATUS[s.status].rotulo}</Selo>
                </div>
              ))}
            </Card>
          )}
        </div>
      </div>
    </Pagina>
  )
}
