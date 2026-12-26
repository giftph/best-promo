import { Check, Copy, Link2, X } from 'lucide-react'
import { useCallback, useState } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { msgErro } from '../lib/format'
import { supabase } from '../lib/supabase'
import { Turnstile, turnstileConfigurado } from './Turnstile'
import { Aviso, Botao, campo } from './ui'

interface Resultado {
  link: string
  loja: string
  cashback_pct: number
  comissao_pct: number | null
}

export function BotaoGerarLink() {
  const { session, entrarComGoogle } = useAuth()
  const [aberto, setAberto] = useState(false)
  return (
    <>
      <Botao
        onClick={() => (session ? setAberto(true) : entrarComGoogle('/'))}
        className="shrink-0 rounded-2xl"
        aria-haspopup="dialog"
      >
        <Link2 className="size-4" /> Gerar link
      </Botao>
      {aberto && <JanelaGerarLink onFechar={() => setAberto(false)} />}
    </>
  )
}

function JanelaGerarLink({ onFechar }: { onFechar: () => void }) {
  const [url, setUrl] = useState('')
  const [captcha, setCaptcha] = useState<string | null>(null)
  const [chaveTurnstile, setChaveTurnstile] = useState(0)
  const [gerando, setGerando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [res, setRes] = useState<Resultado | null>(null)
  const [copiado, setCopiado] = useState(false)
  const onToken = useCallback((t: string | null) => setCaptcha(t), [])

  const gerar = async () => {
    setErro(null)
    const u = url.trim()
    if (!/^https:\/\/\S+$/i.test(u) || u.length > 2048) return setErro('Cole um link https válido do produto.')
    setGerando(true)
    const { data, error } = await supabase.functions.invoke('gerar-link', { body: { url: u, turnstile: captcha } })
    setGerando(false)
    // Token do Turnstile é de uso único: renova o widget após cada tentativa.
    setCaptcha(null)
    setChaveTurnstile((k) => k + 1)
    if (error) {
      const corpo = await error.context?.json?.().catch(() => null)
      return setErro(corpo?.erro ?? msgErro(error))
    }
    if (typeof data?.link !== 'string' || !data.link.startsWith('https://')) return setErro('Resposta inválida do servidor.')
    setRes(data as Resultado)
  }

  const copiar = async () => {
    if (!res) return
    await navigator.clipboard?.writeText(res.link)
    setCopiado(true)
    setTimeout(() => setCopiado(false), 2000)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-tinta/40 p-0 backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Gerar link">
      <div className="w-full max-w-md rounded-t-3xl bg-white p-5 shadow-card sm:rounded-3xl sm:p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-extrabold">Gerar link com cashback</h2>
          <button onClick={onFechar} className="grid size-9 place-items-center rounded-full hover:bg-lavanda" aria-label="Fechar">
            <X className="size-5" />
          </button>
        </div>

        {!res ? (
          <div className="space-y-3">
            <p className="text-sm text-tinta-2">Cole o link de um produto de uma loja parceira. Você recebe um link com o seu cashback.</p>
            <input
              className={campo}
              inputMode="url"
              placeholder="https://..."
              maxLength={2048}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              autoFocus
            />
            <Turnstile key={chaveTurnstile} onToken={onToken} />
            {!turnstileConfigurado && <Aviso tom="alerta">Proteção anti-robô ainda não configurada: o servidor vai recusar o pedido.</Aviso>}
            <Botao className="h-12 w-full" onClick={gerar} disabled={gerando || !url.trim() || (turnstileConfigurado && !captcha)}>
              {gerando ? 'Gerando…' : 'Gerar link'}
            </Botao>
            {erro && <Aviso tom="alerta">{erro}</Aviso>}
            <p className="text-xs text-tinta-3">Limite de 20 links por dia. O cashback só é creditado quando a compra aparece no relatório da loja.</p>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-tinta-2">Link gerado para <strong className="text-tinta">{res.loja}</strong>:</p>
            <div className="flex gap-2">
              <input className={`${campo} font-mono text-xs`} readOnly value={res.link} onFocus={(e) => e.currentTarget.select()} />
              <Botao variante="verde" onClick={copiar} aria-label="Copiar">
                {copiado ? <Check className="size-4" /> : <Copy className="size-4" />}
              </Botao>
            </div>
            <div className="rounded-2xl border border-roxo-100 bg-roxo-50 p-3 text-sm">
              <p className="font-semibold text-verde-700">Cashback estimado: {res.cashback_pct}% da comissão</p>
              {res.comissao_pct ? (
                <p className="text-xs text-tinta-2">
                  ≈ {Math.floor(res.comissao_pct * res.cashback_pct) / 100}% do valor da compra (comissão média de {res.comissao_pct}% da loja)
                </p>
              ) : (
                <p className="text-xs text-tinta-2">O valor final depende da comissão real informada pela loja.</p>
              )}
            </div>
            <div className="flex gap-2">
              <Botao variante="secundario" className="flex-1" onClick={() => { setRes(null); setUrl('') }}>Gerar outro</Botao>
              <Botao className="flex-1" onClick={() => window.open(res.link, '_blank', 'noopener,noreferrer')}>Abrir loja</Botao>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
