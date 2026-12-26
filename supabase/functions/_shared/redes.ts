// Geradores de link por rede, usando SOMENTE APIs oficiais conferidas.
import { AdaptadorNaoConfigurado } from './adapters.ts'

export interface LojaRede {
  id: string
  nome: string
  rede: string
  awin_mid: number | null
}

export type Gerador = (
  urlProduto: string,
  codigo: string,
  loja: LojaRede,
  env: (k: string) => string | undefined,
  f: typeof fetch,
) => Promise<string>

// Awin Link Builder API (help.awin.com/apidocs/generatelink):
// POST /publishers/{publisherId}/linkbuilder/generate, accessToken obrigatório,
// corpo { advertiserId, destinationUrl, parameters: { clickref } }, resposta { url }.
const awin: Gerador = async (urlProduto, codigo, loja, env, f) => {
  const pub = env('AWIN_PUBLISHER_ID')
  const token = env('AWIN_API_TOKEN')
  if (!pub || !/^\d+$/.test(pub) || !token || !loja.awin_mid) throw new AdaptadorNaoConfigurado('awin sem credenciais')
  const r = await f(`https://api.awin.com/publishers/${pub}/linkbuilder/generate?accessToken=${encodeURIComponent(token)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ advertiserId: loja.awin_mid, destinationUrl: urlProduto, parameters: { clickref: codigo }, shorten: false }),
    signal: AbortSignal.timeout(8000),
  })
  if (!r.ok) throw new Error(`awin ${r.status}`)
  const j = await r.json().catch(() => null)
  if (typeof j?.url !== 'string') throw new Error('awin sem url')
  return j.url
}

// Shopee Affiliate Open API: documentação exige login e NÃO foi confirmada.
// Bloqueado até o dono mostrar a doc oficial/um link real (regra: não inventar endpoints).
const shopee: Gerador = async () => {
  throw new AdaptadorNaoConfigurado('shopee aguardando confirmação da API oficial')
}

export const geradores: Record<string, Gerador> = { awin, shopee }
