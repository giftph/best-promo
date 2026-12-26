import { ArrowRight, ChevronLeft, CircleDollarSign, Share2, ShoppingCart } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useAuth } from '../auth/AuthProvider'
import { Botao, Pagina, Selo, Vazio } from '../components/ui'
import { cashbackEstimado, formatBRL } from '../lib/format'
import { supabase } from '../lib/supabase'
import type { Offer } from '../lib/types'
import { COLUNAS_OFERTA } from './Ofertas'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function Oferta() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { session, cashbackPct, meuPlano, entrarComGoogle } = useAuth()
  const [oferta, setOferta] = useState<Offer | null>(null)
  const [carregando, setCarregando] = useState(UUID.test(id))
  const [indo, setIndo] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  useEffect(() => {
    if (!UUID.test(id)) return
    supabase
      .from('offers')
      .select(COLUNAS_OFERTA)
      .eq('id', id)
      .maybeSingle()
      .then(({ data }) => {
        setOferta(data as unknown as Offer | null)
        setCarregando(false)
      })
  }, [id])

  if (carregando) return <Pagina titulo="Oferta" voltar><div className="aspect-square animate-pulse rounded-3xl bg-white" /></Pagina>
  if (!oferta) return <Pagina titulo="Oferta" voltar><Vazio texto="Oferta não encontrada." icone={<ShoppingCart className="size-6" />} /></Pagina>

  const irParaLoja = async () => {
    if (!session) return entrarComGoogle(`/oferta/${oferta.id}`)
    setIndo(true)
    setErro(null)
    const { data, error } = await supabase.functions.invoke('ir', { body: { oferta: oferta.id } })
    if (error || typeof data?.destino !== 'string' || !data.destino.startsWith('https://')) {
      const corpo = await error?.context?.json?.().catch(() => null)
      setErro(corpo?.erro ?? 'Não foi possível abrir a loja.')
      setIndo(false)
      return
    }
    window.location.assign(data.destino)
  }

  const compartilhar = () => {
    const url = window.location.href
    if (navigator.share) void navigator.share({ title: oferta.titulo, url }).catch(() => {})
    else void navigator.clipboard?.writeText(url)
  }

  const cb = cashbackEstimado(oferta.preco, oferta.comissao_estimada_pct, cashbackPct)
  return (
    <Pagina larga>
      <div className="grid gap-6 lg:grid-cols-2 lg:gap-10">
        <div className="relative -mx-4 -mt-4 aspect-square bg-gradient-to-br from-roxo-100 to-roxo-50 lg:mx-0 lg:mt-0 lg:rounded-3xl">
          <div className="absolute inset-x-4 top-4 z-10 flex justify-between">
            <button onClick={() => navigate(-1)} className="grid size-10 place-items-center rounded-full bg-white/80 shadow-card backdrop-blur" aria-label="Voltar">
              <ChevronLeft className="size-5" />
            </button>
            <button onClick={compartilhar} className="grid size-10 place-items-center rounded-full bg-white/80 shadow-card backdrop-blur" aria-label="Compartilhar">
              <Share2 className="size-[18px]" />
            </button>
          </div>
          {oferta.imagem_url && (
            <img src={oferta.imagem_url} alt="" referrerPolicy="no-referrer" className="h-full w-full object-contain p-8" />
          )}
        </div>

        <div className="space-y-4 lg:py-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              {oferta.desconto_pct > 0 && <Selo>{oferta.desconto_pct}% OFF</Selo>}
              <span className="text-xs font-semibold text-tinta-3">{oferta.store?.nome}</span>
            </div>
            <h1 className="text-2xl font-extrabold leading-tight lg:text-3xl">{oferta.titulo}</h1>
            {oferta.preco_antigo && <p className="text-sm text-tinta-3 line-through">{formatBRL(oferta.preco_antigo)}</p>}
            <p className="text-3xl font-extrabold lg:text-4xl">{formatBRL(oferta.preco)}</p>
          </div>

          <div className="flex items-center gap-3 rounded-2xl border border-roxo-100 bg-roxo-50 p-4">
            <span className="grid size-11 place-items-center rounded-full bg-verde-500 text-white">
              <CircleDollarSign className="size-6" />
            </span>
            <div>
              <p className="text-sm text-tinta-2">Cashback estimado</p>
              <p className="text-xl font-extrabold text-verde-600">
                {formatBRL(cb)} <span className="text-sm font-bold">({cashbackPct}% da comissão)</span>
              </p>
              <p className="text-xs text-tinta-3">Plano {meuPlano?.nome ?? 'Básico'} · estimativa, depende da comissão confirmada pela loja.</p>
            </div>
          </div>

          <Botao className="h-14 w-full text-base" onClick={irParaLoja} disabled={indo}>
            {session ? (indo ? 'Abrindo…' : 'Acessar oferta') : 'Entre para ganhar cashback'}
            <ArrowRight className="size-5" />
          </Botao>
          {erro && <p className="text-sm text-red-600">{erro}</p>}
        </div>
      </div>
    </Pagina>
  )
}
