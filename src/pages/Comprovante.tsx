import { FileText, ImageUp, Receipt } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { RequireAuth } from '../auth/RequireAuth'
import { Aviso, Botao, Card, campo, IconeCirculo, Pagina, Rotulo, Selo } from '../components/ui'
import { formatData, msgErro } from '../lib/format'
import { supabase } from '../lib/supabase'
import type { Claim, Store } from '../lib/types'

// Mesmo limite do bucket (o Storage também recusa fora disso).
const TIPOS: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
const MAX_BYTES = 5 * 1024 * 1024
const STATUS: Record<Claim['status'], { rotulo: string; cor: 'roxo' | 'verde' | 'vermelho' }> = {
  enviado: { rotulo: 'Em análise', cor: 'roxo' },
  aprovado: { rotulo: 'Aprovado', cor: 'verde' },
  rejeitado: { rotulo: 'Recusado', cor: 'vermelho' },
}

export function Comprovante() {
  return (
    <RequireAuth titulo="Comprovante">
      <ComprovanteConteudo />
    </RequireAuth>
  )
}

function ComprovanteConteudo() {
  const { session } = useAuth()
  const [lojas, setLojas] = useState<Store[]>([])
  const [claims, setClaims] = useState<Claim[]>([])
  const [loja, setLoja] = useState('')
  const [numero, setNumero] = useState('')
  const [arquivo, setArquivo] = useState<File | null>(null)
  const [arrastando, setArrastando] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  const carregar = useCallback(async () => {
    const { data } = await supabase
      .from('claims')
      .select('id, user_id, store_id, numero_pedido, comprovante_path, status, motivo, created_at')
      .order('created_at', { ascending: false })
      .limit(20)
    setClaims((data as Claim[]) ?? [])
  }, [])

  useEffect(() => {
    supabase.from('stores').select('id, slug, nome, ativa, dominios_permitidos').eq('ativa', true).order('nome')
      .then(({ data }) => setLojas((data as Store[]) ?? []))
    void carregar()
  }, [carregar])

  const escolher = (f: File | undefined | null) => {
    setMsg(null)
    if (!f) return
    if (!TIPOS[f.type]) return setMsg('Use imagem JPG, PNG ou WEBP.')
    if (f.size > MAX_BYTES) return setMsg('Imagem acima de 5 MB.')
    setArquivo(f)
  }

  const enviar = async () => {
    const num = numero.trim()
    if (!loja) return setMsg('Escolha a loja.')
    if (!/^[A-Za-z0-9._/-]{1,100}$/.test(num)) return setMsg('Número do pedido inválido.')
    if (!arquivo) return setMsg('Anexe a imagem do comprovante.')
    const ext = TIPOS[arquivo.type]

    setEnviando(true)
    const path = `${session!.user.id}/${crypto.randomUUID()}.${ext}`
    const up = await supabase.storage.from('comprovantes').upload(path, arquivo, { contentType: arquivo.type, upsert: false })
    if (up.error) {
      setEnviando(false)
      return setMsg('Falha no envio da imagem.')
    }
    const { error } = await supabase.rpc('enviar_comprovante', { p_store_id: loja, p_numero_pedido: num, p_path: path })
    setEnviando(false)
    setMsg(error ? msgErro(error) : 'Comprovante enviado! O crédito só é liberado se o pedido constar no relatório da loja.')
    if (!error) {
      setNumero('')
      setArquivo(null)
      await carregar()
    }
  }

  return (
    <Pagina titulo="Comprovante" voltar>
      <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
        <Card className="space-y-4 p-5 lg:p-6">
          <div className="text-center">
            <span className="mx-auto mb-3 grid size-20 place-items-center rounded-3xl bg-gradient-to-br from-roxo-100 to-roxo-50 text-roxo-500">
              <FileText className="size-10" />
            </span>
            <h2 className="text-xl font-extrabold">Envie seu comprovante</h2>
            <p className="text-sm text-tinta-2">Envie o comprovante da compra para validarmos seu cashback.</p>
          </div>
          <div>
            <Rotulo htmlFor="loja">Loja</Rotulo>
            <select id="loja" className={campo} value={loja} onChange={(e) => setLoja(e.target.value)}>
              <option value="">Selecione…</option>
              {lojas.map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}
            </select>
          </div>
          <div>
            <Rotulo htmlFor="numero">Número do pedido</Rotulo>
            <input id="numero" className={campo} placeholder="#123456" maxLength={100} value={numero} onChange={(e) => setNumero(e.target.value)} />
          </div>
          <label
            onDragOver={(e) => { e.preventDefault(); setArrastando(true) }}
            onDragLeave={() => setArrastando(false)}
            onDrop={(e) => { e.preventDefault(); setArrastando(false); escolher(e.dataTransfer.files?.[0]) }}
            className={`flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed p-6 text-center text-sm transition ${
              arrastando ? 'border-roxo-400 bg-roxo-50' : 'border-roxo-200 bg-lavanda'
            }`}
          >
            <ImageUp className="size-8 text-roxo-500" />
            {arquivo ? (
              <span className="font-semibold text-tinta">{arquivo.name}</span>
            ) : (
              <span className="text-tinta-2">Arraste uma imagem aqui<br />ou <span className="font-semibold text-roxo-600">selecione</span></span>
            )}
            <span className="text-xs text-tinta-3">JPG, PNG ou WEBP até 5 MB</span>
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => escolher(e.target.files?.[0])} />
          </label>
          <Botao className="h-12 w-full text-base" onClick={enviar} disabled={enviando}>
            {enviando ? 'Enviando…' : 'Enviar comprovante'}
          </Botao>
          {msg && <Aviso tom="alerta">{msg}</Aviso>}
        </Card>

        <div>
          <h2 className="mb-3 text-lg font-bold">Enviados</h2>
          {claims.length === 0 ? (
            <p className="text-sm text-tinta-3">Nenhum comprovante enviado.</p>
          ) : (
            <Card className="divide-y divide-borda p-0">
              {claims.map((c) => (
                <div key={c.id} className="flex items-center gap-3 px-4 py-3">
                  <IconeCirculo><Receipt className="size-5" /></IconeCirculo>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">Pedido {c.numero_pedido}</p>
                    <p className="text-xs text-tinta-3">{formatData(c.created_at)}{c.motivo && ` · ${c.motivo}`}</p>
                  </div>
                  <Selo cor={STATUS[c.status].cor}>{STATUS[c.status].rotulo}</Selo>
                </div>
              ))}
            </Card>
          )}
        </div>
      </div>
    </Pagina>
  )
}
