import { Check } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { Botao, Pagina } from '../components/ui'
import { formatBRL } from '../lib/format'
import { supabase } from '../lib/supabase'

export function Planos() {
  const { planos, profile } = useAuth()
  const [pagamentoAtivo, setPagamentoAtivo] = useState(false)

  useEffect(() => {
    supabase.from('app_config').select('valor').eq('chave', 'pagamento_ativo').maybeSingle()
      .then(({ data }) => setPagamentoAtivo(data?.valor === true))
  }, [])

  return (
    <Pagina larga>
      <div className="mb-8 text-center">
        <h1 className="text-3xl font-extrabold lg:text-4xl">Planos</h1>
        <p className="mt-1 text-tinta-2">Escolha o plano ideal para você!</p>
      </div>
      <div className="mx-auto grid max-w-5xl gap-4 sm:grid-cols-3 sm:items-stretch lg:gap-6">
        {planos.map((p) => {
          const recursos = [
            `${Number(p.cashback_pct)}% de cashback`,
            p.limite_alertas === null ? 'Alertas ilimitados' : `${p.limite_alertas} alertas`,
            p.historico_preco && 'Histórico de preço',
            p.cupons && 'Cupons',
            p.alerta_antecipado && 'Alerta antecipado',
            p.preco_desejado && 'Preço desejado',
            p.bonus_indicacao && 'Bônus por indicação',
          ].filter(Boolean) as string[]
          const atual = profile?.plano === p.id
          return (
            <div
              key={p.id}
              className={`relative flex flex-col rounded-3xl border-2 bg-white p-5 shadow-card lg:p-7 ${
                p.destaque ? 'border-roxo-500 sm:-my-3 sm:shadow-roxo' : 'border-borda'
              }`}
            >
              {p.destaque && (
                <span className="absolute -top-3 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-verde-500 px-3 py-1 text-xs font-bold text-white">
                  Mais Popular
                </span>
              )}
              <h2 className="text-center text-lg font-bold">{p.nome}</h2>
              <p className="mt-2 text-center">
                <span className="text-3xl font-extrabold">{formatBRL(p.preco_centavos / 100)}</span>
                <span className="block text-sm text-tinta-3">/mês</span>
              </p>
              <ul className="my-5 flex-1 space-y-2 text-sm">
                {recursos.map((r) => (
                  <li key={r} className="flex items-start gap-2">
                    <Check className="mt-0.5 size-4 shrink-0 text-verde-600" strokeWidth={3} /> {r}
                  </li>
                ))}
              </ul>
              <Botao className="w-full" variante={p.destaque ? 'primario' : 'secundario'} disabled={!pagamentoAtivo || atual}>
                {atual ? 'Seu plano' : pagamentoAtivo ? 'Selecionar' : 'Em breve'}
              </Botao>
            </div>
          )
        })}
      </div>
      {!pagamentoAtivo && <p className="mt-6 text-center text-xs text-tinta-3">A assinatura dos planos será liberada em breve.</p>}
    </Pagina>
  )
}
