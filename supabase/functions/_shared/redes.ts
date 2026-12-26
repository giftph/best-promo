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

// Shopee Affiliate Open API — confirmado por introspecção no servidor oficial (open-api.affiliate.shopee.com.br):
// mutation generateShortLink(input: ShortLinkInput { originUrl: String!, subIds: [String!] }) { shortLink longLink }
// Autenticação: "SHA256 Credential={AppId}, Timestamp={ts}, Signature=sha256(AppId+ts+payload+Secret)".
const SHOPEE_ENDPOINT = 'https://open-api.affiliate.shopee.com.br/graphql'

async function sha256hex(texto: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

const shopee: Gerador = async (urlProduto, codigo, _loja, env, f) => {
  const appId = env('SHOPEE_APP_ID')
  const secret = env('SHOPEE_SECRET')
  if (!appId || !/^\d+$/.test(appId) || !secret) throw new AdaptadorNaoConfigurado('shopee sem credenciais')
  const payload = JSON.stringify({
    query: 'mutation($i: ShortLinkInput!) { generateShortLink(input: $i) { shortLink } }',
    variables: { i: { originUrl: urlProduto, subIds: [codigo] } },
  })
  const ts = Math.floor(Date.now() / 1000)
  const assinatura = await sha256hex(`${appId}${ts}${payload}${secret}`)
  const r = await f(SHOPEE_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `SHA256 Credential=${appId}, Timestamp=${ts}, Signature=${assinatura}` },
    body: payload,
    signal: AbortSignal.timeout(8000),
  })
  if (!r.ok) throw new Error(`shopee ${r.status}`)
  const j = await r.json().catch(() => null)
  const link = j?.data?.generateShortLink?.shortLink
  if (j?.errors || typeof link !== 'string') throw new Error('shopee sem shortLink')
  return link
}

export const geradores: Record<string, Gerador> = { awin, shopee }
