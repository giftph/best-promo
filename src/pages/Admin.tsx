import { useCallback, useEffect, useState } from 'react'
import { Botao, campo, Pagina, Selo, Vazio } from '../components/ui'
import { formatBRL } from '../lib/format'
import { supabase } from '../lib/supabase'
import type { Offer, Store } from '../lib/types'
import { ComprovantesAdmin, PedidosAdmin, SaquesAdmin } from './AdminFinanceiro'

const DOMINIO = /^([a-z0-9-]+\.)+[a-z]{2,}$/

const ABAS = { ofertas: 'Ofertas', lojas: 'Lojas', pedidos: 'Pedidos', comprovantes: 'Comprov.', saques: 'Saques' } as const
type Aba = keyof typeof ABAS

export function Admin() {
  const [aba, setAba] = useState<Aba>('ofertas')
  const [lojas, setLojas] = useState<Store[]>([])

  const carregarLojas = useCallback(async () => {
    const { data } = await supabase.from('stores').select('id, slug, nome, ativa, dominios_permitidos, rede, awin_mid, comissao_padrao_pct').order('nome')
    setLojas((data as Store[]) ?? [])
  }, [])

  useEffect(() => {
    void carregarLojas()
  }, [carregarLojas])

  return (
    <Pagina titulo="Painel Admin" larga acao={<Selo>MFA ativo</Selo>}>
      <div className="mb-4 flex gap-2 overflow-x-auto pb-1">
        {(Object.keys(ABAS) as Aba[]).map((a) => (
          <Botao key={a} className="shrink-0" variante={aba === a ? 'primario' : 'secundario'} onClick={() => setAba(a)}>
            {ABAS[a]}
          </Botao>
        ))}
      </div>
      {aba === 'ofertas' && <OfertasAdmin lojas={lojas} />}
      {aba === 'lojas' && <Lojas lojas={lojas} recarregar={carregarLojas} />}
      {aba === 'pedidos' && <PedidosAdmin lojas={lojas} />}
      {aba === 'comprovantes' && <ComprovantesAdmin lojas={lojas} />}
      {aba === 'saques' && <SaquesAdmin />}
    </Pagina>
  )
}

function Lojas({ lojas, recarregar }: { lojas: Store[]; recarregar: () => Promise<void> }) {
  const [edit, setEdit] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState<string | null>(null)

  const salvarDominios = async (l: Store) => {
    const lista = (edit[l.id] ?? '').split(/[\s,]+/).map((d) => d.trim().toLowerCase()).filter(Boolean)
    const invalido = lista.find((d) => !DOMINIO.test(d))
    if (invalido) return setMsg(`Domínio inválido: ${invalido}`)
    const { error } = await supabase.from('stores').update({ dominios_permitidos: lista }).eq('id', l.id)
    setMsg(error ? `Erro: ${error.message}` : 'Domínios salvos.')
    await recarregar()
  }

  const alternar = async (l: Store) => {
    if (!l.ativa && !confirm(`Ligar ${l.nome}? Confirme que você tem autorização escrita da loja.`)) return
    const { error } = await supabase.from('stores').update({ ativa: !l.ativa }).eq('id', l.id)
    setMsg(error ? (error.code === '23514' ? 'Cadastre os domínios (e o ID do anunciante, se for Awin) antes de ligar.' : `Erro: ${error.message}`) : null)
    await recarregar()
  }

  return (
    <div className="space-y-3">
      {msg && <p className="text-sm text-amber-700">{msg}</p>}
      <NovaLoja recarregar={recarregar} />
      {lojas.map((l) => (
        <div key={l.id} className="space-y-2 rounded-2xl border border-borda bg-white p-3 shadow-card text-sm">
          <div className="flex items-center justify-between">
            <span>
              <strong>{l.nome}</strong>
              <span className="block text-xs text-tinta-3">
                {l.rede ?? 'sem rede'}{l.awin_mid ? ` · anunciante ${l.awin_mid}` : ''}{l.comissao_padrao_pct != null ? ` · comissão média ${l.comissao_padrao_pct}%` : ''}
              </span>
            </span>
            <Botao variante={l.ativa ? 'primario' : 'secundario'} onClick={() => alternar(l)}>
              {l.ativa ? 'Ativa' : 'Desligada'}
            </Botao>
          </div>
          <label className="block text-xs text-tinta-3">Domínios permitidos (separados por vírgula)</label>
          <div className="flex gap-2">
            <input
              className={campo}
              value={edit[l.id] ?? l.dominios_permitidos.join(', ')}
              onChange={(e) => setEdit({ ...edit, [l.id]: e.target.value })}
            />
            <Botao variante="secundario" onClick={() => salvarDominios(l)} disabled={edit[l.id] === undefined}>
              Salvar
            </Botao>
          </div>
        </div>
      ))}
    </div>
  )
}

interface Form {
  id: string | null
  store_id: string
  titulo: string
  imagem_url: string
  preco: string
  preco_antigo: string
  comissao: string
  link: string
  ativa: boolean
}

const VAZIO: Form = { id: null, store_id: '', titulo: '', imagem_url: '', preco: '', preco_antigo: '', comissao: '', link: '', ativa: true }

const num = (s: string) => Number(s.replace(',', '.'))

function validar(f: Form): string | null {
  if (!f.store_id) return 'Escolha a loja.'
  if (f.titulo.trim().length < 3 || f.titulo.trim().length > 200) return 'Título: 3 a 200 caracteres.'
  if (f.imagem_url && !/^https:\/\/\S+$/.test(f.imagem_url.trim())) return 'Imagem deve ser URL https.'
  if (!(num(f.preco) > 0)) return 'Preço inválido.'
  if (f.preco_antigo && !(num(f.preco_antigo) > num(f.preco))) return 'Preço antigo deve ser maior que o preço.'
  const c = num(f.comissao)
  if (!(c >= 0 && c <= 100)) return 'Comissão: 0 a 100%.'
  if (!/^https:\/\/\S+$/.test(f.link.trim())) return 'Link de afiliado deve ser URL https.'
  return null
}

function OfertasAdmin({ lojas }: { lojas: Store[] }) {
  const [ofertas, setOfertas] = useState<Offer[]>([])
  const [f, setF] = useState<Form>(VAZIO)
  const [msg, setMsg] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)

  const carregar = useCallback(async () => {
    const { data } = await supabase
      .from('offers')
      .select('id, store_id, titulo, imagem_url, preco, preco_antigo, comissao_estimada_pct, desconto_pct, ativa, created_at, store:stores(id, nome, slug)')
      .order('created_at', { ascending: false })
      .limit(100)
    setOfertas((data as unknown as Offer[]) ?? [])
  }, [])

  useEffect(() => {
    void carregar()
  }, [carregar])

  const editar = async (o: Offer) => {
    const { data } = await supabase.from('offer_links').select('link_afiliado').eq('offer_id', o.id).maybeSingle()
    setF({
      id: o.id,
      store_id: o.store_id,
      titulo: o.titulo,
      imagem_url: o.imagem_url ?? '',
      preco: String(o.preco),
      preco_antigo: o.preco_antigo ? String(o.preco_antigo) : '',
      comissao: String(o.comissao_estimada_pct),
      link: data?.link_afiliado ?? '',
      ativa: o.ativa,
    })
    window.scrollTo({ top: 0 })
  }

  const salvar = async () => {
    const e = validar(f)
    if (e) return setMsg(e)
    setSalvando(true)
    const { error } = await supabase.rpc('admin_salvar_oferta', {
      p_id: f.id,
      p_store_id: f.store_id,
      p_titulo: f.titulo.trim(),
      p_imagem_url: f.imagem_url.trim() || null,
      p_preco: num(f.preco),
      p_preco_antigo: f.preco_antigo ? num(f.preco_antigo) : null,
      p_comissao_estimada_pct: num(f.comissao),
      p_link_afiliado: f.link.trim(),
      p_ativa: f.ativa,
    })
    setSalvando(false)
    setMsg(error ? `Erro: ${error.message}` : 'Oferta salva.')
    if (!error) {
      setF(VAZIO)
      await carregar()
    }
  }

  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setF({ ...f, [k]: e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value })

  return (
    <div className="space-y-6">
      <div className="space-y-2 rounded-2xl border border-borda bg-white p-3 shadow-card">
        <h2 className="font-medium">{f.id ? 'Editar oferta' : 'Nova oferta'}</h2>
        <select className={campo} value={f.store_id} onChange={set('store_id')}>
          <option value="">Loja…</option>
          {lojas.map((l) => (
            <option key={l.id} value={l.id}>{l.nome}{l.ativa ? '' : ' (desligada)'}</option>
          ))}
        </select>
        <input className={campo} placeholder="Título" maxLength={200} value={f.titulo} onChange={set('titulo')} />
        <input className={campo} placeholder="URL da imagem (https)" value={f.imagem_url} onChange={set('imagem_url')} />
        <div className="grid grid-cols-3 gap-2">
          <input className={campo} inputMode="decimal" placeholder="Preço" value={f.preco} onChange={set('preco')} />
          <input className={campo} inputMode="decimal" placeholder="Preço antigo" value={f.preco_antigo} onChange={set('preco_antigo')} />
          <input className={campo} inputMode="decimal" placeholder="Comissão %" value={f.comissao} onChange={set('comissao')} />
        </div>
        <input className={campo} placeholder="Link de afiliado (https)" value={f.link} onChange={set('link')} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={f.ativa} onChange={set('ativa')} /> Ativa
        </label>
        {msg && <p className="text-sm text-amber-700">{msg}</p>}
        <div className="flex gap-2">
          <Botao className="flex-1" onClick={salvar} disabled={salvando}>Salvar</Botao>
          {f.id && <Botao variante="secundario" onClick={() => setF(VAZIO)}>Cancelar</Botao>}
        </div>
      </div>

      {ofertas.length === 0 ? (
        <Vazio texto="Nenhuma oferta cadastrada." />
      ) : (
        <ul className="space-y-2">
          {ofertas.map((o) => (
            <li key={o.id} className="flex items-center justify-between gap-2 rounded-2xl border border-borda bg-white p-3 shadow-card text-sm">
              <div className="min-w-0">
                <p className="truncate">{o.titulo}</p>
                <p className="text-xs text-tinta-3">
                  {o.store?.nome} · {formatBRL(o.preco)} · {o.comissao_estimada_pct}% {o.ativa ? '' : '· inativa'}
                </p>
              </div>
              <Botao variante="secundario" onClick={() => editar(o)}>Editar</Botao>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function NovaLoja({ recarregar }: { recarregar: () => Promise<void> }) {
  const [aberto, setAberto] = useState(false)
  const [f, setF] = useState({ nome: '', slug: '', rede: 'awin', awin_mid: '', comissao: '', dominios: '' })
  const [msg, setMsg] = useState<string | null>(null)
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value })

  const salvar = async () => {
    const slug = f.slug.trim().toLowerCase()
    const dominios = f.dominios.split(/[s,]+/).map((d) => d.trim().toLowerCase()).filter(Boolean)
    if (f.nome.trim().length < 1 || f.nome.trim().length > 80) return setMsg('Nome: 1 a 80 caracteres.')
    if (!/^[a-z0-9-]{2,40}$/.test(slug)) return setMsg('Identificador: letras minúsculas, números e hífen.')
    if (/amazon/i.test(slug + f.nome)) return setMsg('Amazon não é permitida.')
    const invalido = dominios.find((d) => !DOMINIO.test(d))
    if (invalido) return setMsg(`Domínio inválido: ${invalido}`)
    const mid = f.awin_mid ? Number(f.awin_mid) : null
    if (f.rede === 'awin' && !(mid && Number.isInteger(mid) && mid > 0)) return setMsg('Informe o ID do anunciante na Awin.')
    const com = f.comissao ? Number(f.comissao.replace(',', '.')) : null
    if (com !== null && !(com >= 0 && com <= 100)) return setMsg('Comissão média: 0 a 100%.')
    const { error } = await supabase.from('stores').insert({
      nome: f.nome.trim(), slug, rede: f.rede, awin_mid: mid, comissao_padrao_pct: com, dominios_permitidos: dominios, ativa: false,
    })
    setMsg(error ? `Erro: ${error.message}` : 'Loja criada (desligada). Ligue quando tiver autorização escrita.')
    if (!error) {
      setF({ nome: '', slug: '', rede: 'awin', awin_mid: '', comissao: '', dominios: '' })
      await recarregar()
    }
  }

  if (!aberto) return <Botao variante="secundario" className="w-full" onClick={() => setAberto(true)}>+ Nova loja</Botao>
  return (
    <div className="space-y-2 rounded-2xl border border-roxo-200 bg-white p-3 text-sm shadow-card">
      <h3 className="font-bold">Nova loja</h3>
      <div className="grid grid-cols-2 gap-2">
        <input className={campo} placeholder="Nome" maxLength={80} value={f.nome} onChange={set('nome')} />
        <input className={campo} placeholder="identificador (ex.: loja-x)" maxLength={40} value={f.slug} onChange={set('slug')} />
        <select className={campo} value={f.rede} onChange={set('rede')}>
          <option value="awin">Awin</option>
          <option value="shopee">Shopee</option>
          <option value="mercado-livre">Mercado Livre</option>
        </select>
        <input className={campo} inputMode="numeric" placeholder="ID do anunciante (Awin)" value={f.awin_mid} onChange={set('awin_mid')} disabled={f.rede !== 'awin'} />
        <input className={campo} inputMode="decimal" placeholder="Comissão média %" value={f.comissao} onChange={set('comissao')} />
        <input className={campo} placeholder="domínios exatos (vírgula)" value={f.dominios} onChange={set('dominios')} />
      </div>
      {msg && <p className="text-xs text-amber-700">{msg}</p>}
      <div className="flex gap-2">
        <Botao className="flex-1" onClick={salvar}>Criar loja</Botao>
        <Botao variante="secundario" onClick={() => setAberto(false)}>Fechar</Botao>
      </div>
    </div>
  )
}
