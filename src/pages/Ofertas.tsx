import { ArrowRight, BadgePercent, Search, ShoppingCart, SlidersHorizontal } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useAuth } from '../auth/AuthProvider'
import { BotaoGerarLink } from '../components/GerarLink'
import { campo, Pagina, Selo, Vazio } from '../components/ui'
import { cashbackEstimado, escaparLike, formatBRL } from '../lib/format'
import { supabase } from '../lib/supabase'
import type { Offer, Store } from '../lib/types'

type Ordem = 'recentes' | 'desconto' | 'menor_preco' | 'cashback'

export const COLUNAS_OFERTA =
  'id, store_id, titulo, imagem_url, preco, preco_antigo, comissao_estimada_pct, desconto_pct, ativa, created_at, store:stores(id, nome, slug)'

const seletor = `${campo} appearance-none pr-8 bg-[url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' fill='none' stroke='%238a88a6' stroke-width='2'%3E%3Cpath d='m4 6 4 4 4-4'/%3E%3C/svg%3E")] bg-[right_0.6rem_center] bg-no-repeat`

export function Ofertas() {
  const [params, setParams] = useSearchParams()
  const { cashbackPct } = useAuth()
  const q = params.get('q') ?? ''
  const loja = params.get('loja') ?? ''
  const descMin = Number(params.get('desc') ?? 0)
  const ordem = (params.get('ordem') as Ordem) ?? 'recentes'

  const [busca, setBusca] = useState(q)
  const [lojas, setLojas] = useState<Store[]>([])
  const [ofertas, setOfertas] = useState<Offer[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const [filtros, setFiltros] = useState(false)

  const setParam = (k: string, v: string) => {
    const p = new URLSearchParams(params)
    if (v) p.set(k, v)
    else p.delete(k)
    setParams(p, { replace: true })
  }

  // Debounce da busca.
  useEffect(() => {
    const t = setTimeout(() => {
      if (busca.trim() !== q) setParam('q', busca.trim().slice(0, 80))
    }, 300)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busca])

  useEffect(() => {
    supabase
      .from('stores')
      .select('id, slug, nome, ativa, dominios_permitidos')
      .eq('ativa', true)
      .order('nome')
      .then(({ data }) => setLojas((data as Store[]) ?? []))
  }, [])

  useEffect(() => {
    let cancelado = false
    setCarregando(true)
    let query = supabase.from('offers').select(COLUNAS_OFERTA).eq('ativa', true).limit(60)
    if (q) query = query.ilike('titulo', `%${escaparLike(q)}%`)
    if (loja) query = query.eq('store_id', loja)
    if (descMin > 0) query = query.gte('desconto_pct', descMin)
    if (ordem === 'desconto') query = query.order('desconto_pct', { ascending: false })
    else if (ordem === 'menor_preco') query = query.order('preco', { ascending: true })
    else query = query.order('created_at', { ascending: false })

    query.then(({ data, error }) => {
      if (cancelado) return
      setErro(error ? 'Não foi possível carregar as ofertas.' : null)
      setOfertas((data as unknown as Offer[]) ?? [])
      setCarregando(false)
    })
    return () => {
      cancelado = true
    }
  }, [q, loja, descMin, ordem])

  const lista = useMemo(() => {
    if (ordem !== 'cashback') return ofertas
    return [...ofertas].sort(
      (a, b) =>
        cashbackEstimado(b.preco, b.comissao_estimada_pct, cashbackPct) -
        cashbackEstimado(a.preco, a.comissao_estimada_pct, cashbackPct),
    )
  }, [ofertas, ordem, cashbackPct])

  const maiorDesconto = Math.max(0, ...ofertas.map((o) => o.desconto_pct))

  return (
    <Pagina larga>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h1 className="text-xl font-extrabold lg:text-2xl">Ofertas</h1>
        <BotaoGerarLink />
      </div>
      {/* Busca */}
      <div className="mb-4 flex gap-2">
        <label className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-tinta-3" />
          <input
            type="search"
            inputMode="search"
            placeholder="Buscar ofertas..."
            maxLength={80}
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            className={`${campo} rounded-2xl pl-10 shadow-card`}
          />
        </label>
        <button
          onClick={() => setFiltros(!filtros)}
          className={`grid size-11 place-items-center rounded-2xl border shadow-card lg:hidden ${filtros ? 'border-roxo-400 bg-roxo-50 text-roxo-600' : 'border-borda bg-white text-tinta-2'}`}
          aria-label="Filtros"
        >
          <SlidersHorizontal className="size-[18px]" />
        </button>
      </div>

      <div className={`mb-5 grid-cols-3 gap-2 lg:grid lg:max-w-2xl ${filtros ? 'grid' : 'hidden'}`}>
        <select className={seletor} value={loja} onChange={(e) => setParam('loja', e.target.value)}>
          <option value="">Todas as lojas</option>
          {lojas.map((l) => (
            <option key={l.id} value={l.id}>{l.nome}</option>
          ))}
        </select>
        <select className={seletor} value={String(descMin)} onChange={(e) => setParam('desc', e.target.value === '0' ? '' : e.target.value)}>
          <option value="0">Qualquer desconto</option>
          <option value="10">10% ou mais</option>
          <option value="30">30% ou mais</option>
          <option value="50">50% ou mais</option>
        </select>
        <select className={seletor} value={ordem} onChange={(e) => setParam('ordem', e.target.value)}>
          <option value="recentes">Recentes</option>
          <option value="desconto">Maior desconto</option>
          <option value="menor_preco">Menor preço</option>
          <option value="cashback">Maior cashback</option>
        </select>
      </div>

      {/* Destaque */}
      {!q && !loja && (
        <div className="relative mb-6 overflow-hidden rounded-3xl bg-gradient-to-br from-roxo-100 via-roxo-50 to-white p-5 shadow-card lg:p-8">
          <div className="relative z-10 max-w-[60%]">
            {maiorDesconto > 0 && <p className="text-sm font-semibold text-tinta-2">Até</p>}
            <p className="text-4xl font-extrabold leading-none lg:text-6xl">{maiorDesconto > 0 ? `${maiorDesconto}% OFF` : `${cashbackPct}% de volta`}</p>
            <p className="mt-1 text-sm text-tinta-2 lg:text-base">
              {maiorDesconto > 0 ? "nas melhores lojas!" : "da comissão de cada compra, direto no seu Pix"}
            </p>
            <button
              onClick={() => setParam('ordem', 'desconto')}
              className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-verde-500 px-4 py-2 text-sm font-bold text-white hover:bg-verde-600"
            >
              Ver ofertas <ArrowRight className="size-4" />
            </button>
          </div>
          <BadgePercent className="absolute -bottom-6 -right-4 size-40 rotate-12 text-roxo-200 lg:size-64" strokeWidth={1.2} />
        </div>
      )}

      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="text-lg font-bold">{q ? `Resultados para “${q}”` : 'Ofertas em destaque'}</h2>
        {lista.length > 0 && <span className="text-xs font-semibold text-roxo-500">{lista.length} ofertas</span>}
      </div>

      {erro && <p className="mb-3 text-sm text-red-600">{erro}</p>}
      {carregando ? (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {Array.from({ length: 4 }, (_, i) => (
            <li key={i} className="aspect-[3/4] animate-pulse rounded-2xl bg-white" />
          ))}
        </ul>
      ) : lista.length === 0 ? (
        <Vazio texto="Nenhuma oferta por enquanto. Volte em breve!" icone={<ShoppingCart className="size-6" />} />
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 lg:gap-4 xl:grid-cols-5">
          {lista.map((o) => (
            <li key={o.id}>
              <CardOferta o={o} />
            </li>
          ))}
        </ul>
      )}
    </Pagina>
  )
}

function CardOferta({ o }: { o: Offer }) {
  const { cashbackPct } = useAuth()
  return (
    <Link
      to={`/oferta/${o.id}`}
      className="group block overflow-hidden rounded-2xl border border-borda bg-white shadow-card transition hover:-translate-y-0.5 hover:shadow-roxo/20"
    >
      <div className="relative aspect-square bg-gradient-to-br from-roxo-50 to-lavanda">
        {o.imagem_url && (
          <img src={o.imagem_url} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-contain p-3 transition group-hover:scale-105" />
        )}
        {o.desconto_pct > 0 && (
          <span className="absolute bottom-2 right-2">
            <Selo>{o.desconto_pct}% OFF</Selo>
          </span>
        )}
      </div>
      <div className="space-y-0.5 p-3">
        <p className="line-clamp-2 min-h-10 text-sm font-semibold leading-tight">{o.titulo}</p>
        {o.preco_antigo ? (
          <p className="text-xs text-tinta-3 line-through">{formatBRL(o.preco_antigo)}</p>
        ) : (
          <p className="text-xs text-transparent">.</p>
        )}
        <p className="text-lg font-extrabold">{formatBRL(o.preco)}</p>
        <p className="text-xs font-semibold text-verde-600">+{formatBRL(cashbackEstimado(o.preco, o.comissao_estimada_pct, cashbackPct))} de volta</p>
        <p className="pt-1 text-[11px] text-tinta-3">{o.store?.nome}</p>
      </div>
    </Link>
  )
}
