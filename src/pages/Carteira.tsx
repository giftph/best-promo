import { ArrowDownLeft, Banknote, Gift, Hourglass, Receipt, ShoppingCart, Undo2, Wallet } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { RequireAuth } from '../auth/RequireAuth'
import { Card, IconeCirculo, Pagina, Vazio } from '../components/ui'
import { formatBRL, formatData } from '../lib/format'
import { supabase } from '../lib/supabase'
import type { Lancamento } from '../lib/types'

const TIPO: Record<Lancamento['tipo'], { rotulo: string; icone: ReactNode; cor: 'roxo' | 'verde' | 'laranja' | 'vermelho' }> = {
  compra: { rotulo: 'Compra realizada', icone: <ShoppingCart className="size-5" />, cor: 'roxo' },
  ajuste: { rotulo: 'Ajuste de comissão', icone: <Receipt className="size-5" />, cor: 'roxo' },
  liberacao: { rotulo: 'Cashback disponível', icone: <Gift className="size-5" />, cor: 'verde' },
  estorno: { rotulo: 'Estorno (cancelamento)', icone: <Undo2 className="size-5" />, cor: 'vermelho' },
  saque: { rotulo: 'Saque via Pix', icone: <Banknote className="size-5" />, cor: 'laranja' },
  saque_estorno: { rotulo: 'Saque devolvido', icone: <ArrowDownLeft className="size-5" />, cor: 'verde' },
}

export function Carteira() {
  return (
    <RequireAuth titulo="Minha Carteira">
      <CarteiraConteudo />
    </RequireAuth>
  )
}

function CarteiraConteudo() {
  const [saldo, setSaldo] = useState<{ pendente: number; disponivel: number } | null>(null)
  const [extrato, setExtrato] = useState<Lancamento[]>([])

  useEffect(() => {
    supabase.rpc('meu_saldo').single().then(({ data }) => setSaldo(data as { pendente: number; disponivel: number }))
    supabase
      .from('ledger')
      .select('id, conta, tipo, valor, created_at')
      .order('id', { ascending: false })
      .limit(50)
      .then(({ data }) => setExtrato((data as Lancamento[]) ?? []))
  }, [])

  return (
    <Pagina titulo="Minha Carteira" voltar>
      <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr] lg:items-start">
        <div className="space-y-4">
          <div className="rounded-3xl bg-gradient-to-br from-roxo-500 to-roxo-700 p-5 text-white shadow-roxo">
            <div className="flex items-center gap-3">
              <span className="grid size-12 place-items-center rounded-2xl bg-verde-400/90 text-roxo-700">
                <Wallet className="size-6" />
              </span>
              <div>
                <p className="text-sm text-roxo-100">Saldo disponível</p>
                <p className="text-3xl font-extrabold">{formatBRL(saldo?.disponivel ?? 0)}</p>
              </div>
            </div>
            <Link to="/saque" className="mt-4 block rounded-xl bg-verde-400 py-3 text-center font-bold text-roxo-700 hover:bg-verde-500 hover:text-white">
              Sacar via Pix
            </Link>
          </div>

          <Card className="flex items-center gap-3">
            <IconeCirculo><Hourglass className="size-5" /></IconeCirculo>
            <div>
              <p className="text-sm text-tinta-2">Saldo pendente</p>
              <p className="text-2xl font-extrabold">{formatBRL(saldo?.pendente ?? 0)}</p>
              <p className="text-xs text-tinta-3">Aguardando a loja pagar a comissão</p>
            </div>
          </Card>

          <Link to="/comprovante" className="flex items-center gap-3 rounded-2xl border border-dashed border-roxo-200 bg-white/70 p-4 text-sm hover:bg-white">
            <IconeCirculo cor="verde"><Receipt className="size-5" /></IconeCirculo>
            <span>
              <strong>Compra não apareceu?</strong>
              <span className="block text-xs text-tinta-3">Envie o comprovante do pedido</span>
            </span>
          </Link>
        </div>

        <div>
          <h2 className="mb-3 text-lg font-bold">Histórico</h2>
          {extrato.length === 0 ? (
            <Vazio texto="Nenhum lançamento ainda. Compre pelas ofertas para começar." icone={<Wallet className="size-6" />} />
          ) : (
            <Card className="divide-y divide-borda p-0">
              {extrato.map((l) => {
                const t = TIPO[l.tipo]
                return (
                  <div key={l.id} className="flex items-center gap-3 px-4 py-3">
                    <IconeCirculo cor={t.cor}>{t.icone}</IconeCirculo>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold">{t.rotulo}</p>
                      <p className="text-xs text-tinta-3">
                        {formatData(l.created_at)} · {l.conta === 'pendente' ? 'pendente' : 'disponível'}
                      </p>
                    </div>
                    <span className={`text-sm font-bold ${Number(l.valor) < 0 ? 'text-red-500' : 'text-verde-600'}`}>
                      {Number(l.valor) > 0 && '+'}
                      {formatBRL(l.valor)}
                    </span>
                  </div>
                )
              })}
            </Card>
          )}
        </div>
      </div>
    </Pagina>
  )
}
