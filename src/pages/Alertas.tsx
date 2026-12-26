import { Bell, BellRing, Plus, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useAuth } from '../auth/AuthProvider'
import { RequireAuth } from '../auth/RequireAuth'
import { Aviso, Botao, Card, campo, IconeCirculo, Pagina, Vazio } from '../components/ui'
import { formatBRL, msgErro } from '../lib/format'
import { supabase } from '../lib/supabase'

interface Alerta { id: string; termo: string; preco_desejado: number | null; antecipado: boolean }

export function Alertas() {
  return (
    <RequireAuth titulo="Alertas">
      <AlertasConteudo />
    </RequireAuth>
  )
}

function AlertasConteudo() {
  const { meuPlano } = useAuth()
  const [alertas, setAlertas] = useState<Alerta[]>([])
  const [termo, setTermo] = useState('')
  const [preco, setPreco] = useState('')
  const [antecipado, setAntecipado] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  const carregar = useCallback(async () => {
    const { data } = await supabase.from('alerts').select('id, termo, preco_desejado, antecipado').order('created_at')
    setAlertas((data as Alerta[]) ?? [])
  }, [])

  useEffect(() => {
    void carregar()
  }, [carregar])

  const limite = meuPlano?.limite_alertas ?? null
  const cheio = limite !== null && alertas.length >= limite

  const criar = async () => {
    const t = termo.trim()
    if (t.length < 2 || t.length > 80) return setMsg('Produto: 2 a 80 caracteres.')
    const p = preco ? Number(preco.replace(',', '.')) : null
    if (p !== null && !(p > 0)) return setMsg('Preço desejado inválido.')
    const { error } = await supabase.from('alerts').insert({ termo: t, preco_desejado: p, antecipado })
    setMsg(error ? msgErro(error) : null)
    if (!error) {
      setTermo('')
      setPreco('')
      setAntecipado(false)
      await carregar()
    }
  }

  const remover = async (id: string) => {
    await supabase.from('alerts').delete().eq('id', id)
    await carregar()
  }

  return (
    <Pagina titulo="Alertas" voltar>
      <div className="grid gap-6 lg:grid-cols-[1fr_1.3fr] lg:items-start">
        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-bold">Novo alerta</h2>
            <span className="rounded-full bg-verde-100 px-2.5 py-1 text-xs font-bold text-verde-700">
              {alertas.length}/{limite ?? '∞'}
            </span>
          </div>
          {cheio ? (
            <Aviso>
              Você atingiu o limite do plano {meuPlano?.nome}. <Link to="/planos" className="font-semibold underline">Ver planos</Link>
            </Aviso>
          ) : (
            <>
              <input className={campo} placeholder="Produto (ex.: air fryer)" maxLength={80} value={termo} onChange={(e) => setTermo(e.target.value)} />
              {meuPlano?.preco_desejado && (
                <input className={campo} inputMode="decimal" placeholder="Preço desejado (opcional)" value={preco} onChange={(e) => setPreco(e.target.value)} />
              )}
              {meuPlano?.alerta_antecipado && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={antecipado} onChange={(e) => setAntecipado(e.target.checked)} /> Alerta antecipado
                </label>
              )}
              <Botao className="w-full" onClick={criar}><Plus className="size-4" /> Criar alerta</Botao>
            </>
          )}
          {msg && <Aviso tom="alerta">{msg}</Aviso>}
          <p className="text-xs text-tinta-3">Plano {meuPlano?.nome ?? 'Básico'}. O envio das notificações será ativado em breve.</p>
        </Card>

        <div>
          <h2 className="mb-3 text-lg font-bold">Meus alertas</h2>
          {alertas.length === 0 ? (
            <Vazio texto="Nenhum alerta criado." icone={<Bell className="size-6" />} />
          ) : (
            <Card className="divide-y divide-borda p-0">
              {alertas.map((a) => (
                <div key={a.id} className="flex items-center gap-3 px-4 py-3">
                  <IconeCirculo cor="laranja"><BellRing className="size-5" /></IconeCirculo>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">{a.termo}</p>
                    <p className="text-xs text-tinta-3">
                      {a.preco_desejado ? `até ${formatBRL(a.preco_desejado)}` : 'qualquer preço'}
                      {a.antecipado && ' · antecipado'}
                    </p>
                  </div>
                  <button onClick={() => remover(a.id)} className="grid size-9 place-items-center rounded-full text-tinta-3 hover:bg-red-50 hover:text-red-600" aria-label="Remover">
                    <Trash2 className="size-4" />
                  </button>
                </div>
              ))}
            </Card>
          )}
        </div>
      </div>
    </Pagina>
  )
}
