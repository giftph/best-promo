import { useCallback, useEffect, useState } from 'react'
import { Botao, Vazio } from '../components/ui'
import { formatBRL, formatData, msgErro } from '../lib/format'
import { supabase } from '../lib/supabase'
import type { Claim, Pedido, Saque, Store } from '../lib/types'

export function PedidosAdmin({ lojas }: { lojas: Store[] }) {
  const [pedidos, setPedidos] = useState<Pedido[]>([])
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [msg, setMsg] = useState<string | null>(null)
  const nomeLoja = (id: string) => lojas.find((l) => l.id === id)?.nome ?? '—'

  const carregar = useCallback(async () => {
    const { data } = await supabase
      .from('orders')
      .select('id, store_id, numero_pedido, user_id, comissao, cashback, status, comissao_recebida_em, created_at')
      .order('created_at', { ascending: false })
      .limit(200)
    setPedidos((data as Pedido[]) ?? [])
  }, [])

  useEffect(() => {
    void carregar()
  }, [carregar])

  const marcar = async () => {
    if (!confirm(`Confirmar que a comissão de ${sel.size} pedido(s) foi RECEBIDA? O cashback ficará disponível para saque.`)) return
    const { data, error } = await supabase.rpc('admin_marcar_comissao_recebida', { p_ids: [...sel] })
    setMsg(error ? msgErro(error) : `${data} pedido(s) liberado(s).`)
    setSel(new Set())
    await carregar()
  }

  const alternar = (id: string) => {
    const s = new Set(sel)
    if (s.has(id)) s.delete(id)
    else s.add(id)
    setSel(s)
  }

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-dashed border-amber-300 bg-amber-50 p-3 text-sm text-amber-700">
        Importação de CSV: aguardando um arquivo real de exemplo de cada loja para mapear as colunas.
        O servidor já está pronto (sem duplicar saldo ao reimportar).
      </div>
      {msg && <p className="text-sm text-amber-700">{msg}</p>}
      <Botao className="w-full" disabled={sel.size === 0} onClick={marcar}>
        Marcar comissão recebida ({sel.size})
      </Botao>
      {pedidos.length === 0 ? (
        <Vazio texto="Nenhum pedido importado." />
      ) : (
        <ul className="space-y-2">
          {pedidos.map((p) => {
            const podeMarcar = p.status !== 'cancelado' && !p.comissao_recebida_em
            return (
              <li key={p.id} className="flex items-center gap-3 rounded-2xl border border-borda bg-white p-3 shadow-card text-sm">
                <input type="checkbox" disabled={!podeMarcar} checked={sel.has(p.id)} onChange={() => alternar(p.id)} />
                <div className="min-w-0 flex-1">
                  <p className="truncate">{nomeLoja(p.store_id)} · {p.numero_pedido}</p>
                  <p className="text-xs text-tinta-3">
                    {p.status} · comissão {formatBRL(p.comissao)} · cashback {formatBRL(p.cashback)}
                    {p.user_id ? '' : ' · sem usuário'}
                    {p.comissao_recebida_em && ' · recebida'}
                  </p>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

export function ComprovantesAdmin({ lojas }: { lojas: Store[] }) {
  const [claims, setClaims] = useState<Claim[]>([])
  const [msg, setMsg] = useState<string | null>(null)
  const nomeLoja = (id: string) => lojas.find((l) => l.id === id)?.nome ?? '—'

  const carregar = useCallback(async () => {
    const { data } = await supabase
      .from('claims')
      .select('id, user_id, store_id, numero_pedido, comprovante_path, status, motivo, created_at')
      .eq('status', 'enviado')
      .order('created_at')
      .limit(100)
    setClaims((data as Claim[]) ?? [])
  }, [])

  useEffect(() => {
    void carregar()
  }, [carregar])

  const ver = async (path: string | null) => {
    if (!path) return
    const { data } = await supabase.storage.from('comprovantes').createSignedUrl(path, 60)
    if (data?.signedUrl) window.open(data.signedUrl, '_blank', 'noopener,noreferrer')
  }

  const decidir = async (c: Claim, aprovar: boolean) => {
    const motivo = aprovar ? null : prompt('Motivo da recusa (o usuário verá):')?.slice(0, 300) ?? null
    if (!aprovar && motivo === null) return
    const { error } = await supabase.rpc('admin_decidir_claim', { p_id: c.id, p_aprovar: aprovar, p_motivo: motivo })
    setMsg(error ? msgErro(error) : aprovar ? 'Aprovado e creditado como pendente.' : 'Recusado.')
    await carregar()
  }

  return (
    <div className="space-y-2">
      {msg && <p className="text-sm text-amber-700">{msg}</p>}
      {claims.length === 0 ? (
        <Vazio texto="Nenhum comprovante aguardando." />
      ) : (
        claims.map((c) => (
          <div key={c.id} className="space-y-2 rounded-2xl border border-borda bg-white p-3 shadow-card text-sm">
            <p>{nomeLoja(c.store_id)} · pedido {c.numero_pedido}</p>
            <p className="text-xs text-tinta-3">{formatData(c.created_at)}</p>
            <div className="grid grid-cols-3 gap-2">
              <Botao variante="secundario" onClick={() => ver(c.comprovante_path)}>Ver</Botao>
              <Botao onClick={() => decidir(c, true)}>Aprovar</Botao>
              <Botao variante="secundario" onClick={() => decidir(c, false)}>Recusar</Botao>
            </div>
          </div>
        ))
      )}
      <p className="text-xs text-tinta-3">Aprovar só credita se o pedido constar no relatório importado.</p>
    </div>
  )
}

interface Alerta { id: string; user_id: string; tipo: string; detalhe: Record<string, unknown>; created_at: string }

const TIPO_ALERTA: Record<string, string> = {
  saque_alto: 'Saque acima do limite',
  saques_frequentes: 'Muitos saques em 30 dias',
  cancelamentos: 'Cancelamentos fora do normal',
  limite_links: 'Bate o limite de links com frequência',
  comprovantes_recusados: 'Muitos comprovantes recusados',
}

export function SaquesAdmin() {
  const [saques, setSaques] = useState<Saque[]>([])
  const [alertas, setAlertas] = useState<Alerta[]>([])
  const [revisado, setRevisado] = useState<Set<string>>(new Set())
  const [msg, setMsg] = useState<string | null>(null)

  const carregar = useCallback(async () => {
    const { data } = await supabase
      .from('withdrawals')
      .select('id, user_id, valor, chave_pix, status, liberado_em, motivo, created_at')
      .in('status', ['solicitado', 'aprovado'])
      .order('created_at')
    setSaques((data as Saque[]) ?? [])
    const { data: a } = await supabase
      .from('risk_flags')
      .select('id, user_id, tipo, detalhe, created_at')
      .is('resolvido_em', null)
      .order('created_at', { ascending: false })
    setAlertas((a as Alerta[]) ?? [])
  }, [])

  useEffect(() => {
    void carregar()
  }, [carregar])

  const acao = async (s: Saque, a: 'aprovar' | 'pagar' | 'rejeitar') => {
    let motivo: string | null = null
    if (a === 'pagar' && !confirm(`Você JÁ FEZ o Pix de ${formatBRL(s.valor)} para ${s.chave_pix}?`)) return
    if (a === 'rejeitar') {
      motivo = prompt('Motivo da recusa (o valor volta ao saldo do usuário):')?.slice(0, 300) ?? null
      if (motivo === null) return
    }
    const { error } = await supabase.rpc('admin_decidir_saque', { p_id: s.id, p_acao: a, p_motivo: motivo, p_revisado: revisado.has(s.id) })
    setMsg(error ? msgErro(error) : 'Feito.')
    await carregar()
  }

  const resolver = async (id: string) => {
    if (!confirm('Marcar este alerta como resolvido?')) return
    const { error } = await supabase.rpc('admin_resolver_alerta', { p_id: id })
    setMsg(error ? msgErro(error) : 'Alerta resolvido.')
    await carregar()
  }

  const alternar = (id: string) => {
    const n = new Set(revisado)
    if (n.has(id)) n.delete(id)
    else n.add(id)
    setRevisado(n)
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
      <div className="space-y-2">
        <h2 className="font-bold">Saques aguardando</h2>
        <p className="text-xs text-tinta-3">O app não transfere dinheiro: faça o Pix no seu banco e depois marque como pago.</p>
        {msg && <p className="text-sm text-amber-700">{msg}</p>}
        {saques.length === 0 ? (
          <Vazio texto="Nenhum saque aguardando." />
        ) : (
          saques.map((s) => {
            const adiado = new Date(s.liberado_em) > new Date()
            const riscos = alertas.filter((a) => a.user_id === s.user_id)
            return (
              <div key={s.id} className={`space-y-2 rounded-2xl border bg-white p-3 text-sm shadow-card ${riscos.length ? 'border-red-300' : 'border-borda'}`}>
                <p><strong>{formatBRL(s.valor)}</strong> · Pix {s.chave_pix}</p>
                <p className="text-xs text-tinta-3">
                  {s.status} · {formatData(s.created_at)}
                  {adiado && <span className="text-amber-700"> · adiado até {formatData(s.liberado_em)}</span>}
                </p>
                {riscos.length > 0 && (
                  <div className="space-y-1 rounded-xl bg-red-50 p-2 text-xs text-red-700">
                    {riscos.map((r) => <p key={r.id}>⚠ {TIPO_ALERTA[r.tipo] ?? r.tipo}</p>)}
                    <label className="flex items-center gap-2 pt-1 font-semibold">
                      <input type="checkbox" checked={revisado.has(s.id)} onChange={() => alternar(s.id)} /> Revisei os alertas deste usuário
                    </label>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2">
                  {s.status === 'solicitado' ? (
                    <Botao disabled={adiado || (riscos.length > 0 && !revisado.has(s.id))} onClick={() => acao(s, 'aprovar')}>Aprovar</Botao>
                  ) : (
                    <Botao disabled={adiado || (riscos.length > 0 && !revisado.has(s.id))} onClick={() => acao(s, 'pagar')}>Marcar pago</Botao>
                  )}
                  <Botao variante="secundario" onClick={() => acao(s, 'rejeitar')}>Recusar</Botao>
                </div>
              </div>
            )
          })
        )}
      </div>

      <div className="space-y-2">
        <h2 className="font-bold">Alertas de risco</h2>
        {alertas.length === 0 ? (
          <Vazio texto="Nenhum alerta aberto." />
        ) : (
          alertas.map((a) => (
            <div key={a.id} className="flex items-center gap-3 rounded-2xl border border-borda bg-white p-3 text-sm shadow-card">
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-red-700">{TIPO_ALERTA[a.tipo] ?? a.tipo}</p>
                <p className="truncate text-xs text-tinta-3">
                  Usuário {a.user_id.slice(0, 8)} · {formatData(a.created_at)} · {Object.entries(a.detalhe).map(([k, v]) => `${k}: ${v}`).join(', ')}
                </p>
              </div>
              <Botao variante="secundario" onClick={() => resolver(a.id)}>Resolver</Botao>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
