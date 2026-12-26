// Validação de links de produto (sem dependência de Deno: testável em Node).

export class Bloqueado extends Error {
  motivo: string
  constructor(motivo: string) {
    super(motivo)
    this.motivo = motivo
  }
}

export const MAX_URL = 2048
export const MAX_SALTOS = 5

const ipv4 = /^\d{1,3}(\.\d{1,3}){3}$/

export function ehIpLiteral(host: string): boolean {
  return ipv4.test(host) || host.startsWith('[') || host.includes(':')
}

function v4ParaNum(ip: string): number | null {
  const p = ip.split('.').map(Number)
  if (p.length !== 4 || p.some((x) => !Number.isInteger(x) || x < 0 || x > 255)) return null
  return ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3]
}

const faixasV4: [string, number][] = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]

// IP interno, reservado ou de metadados (bloqueia SSRF).
export function ipInterno(ip: string): boolean {
  const s = ip.toLowerCase().replace(/^\[|\]$/g, '')
  if (ipv4.test(s)) {
    const n = v4ParaNum(s)
    if (n === null) return true
    return faixasV4.some(([base, bits]) => {
      const b = v4ParaNum(base)!
      const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0
      return ((n & mask) >>> 0) === ((b & mask) >>> 0)
    })
  }
  if (s === '::' || s === '::1') return true
  const mapeado = s.match(/^::ffff:(\d{1,3}(\.\d{1,3}){3})$/)
  if (mapeado) return ipInterno(mapeado[1])
  if (/^f[cd][0-9a-f]{2}:/.test(s)) return true // fc00::/7
  if (/^fe[89ab][0-9a-f]:/.test(s)) return true // fe80::/10
  if (s.startsWith('64:ff9b:')) return true // NAT64
  if (s.startsWith('ff')) return true // multicast
  return !s.includes(':') // não é IP reconhecível → bloqueia
}

// https, sem credenciais, sem porta, sem IP literal e host EXATAMENTE na lista.
export function validarUrl(raw: unknown, dominios: string[]): URL {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_URL) throw new Bloqueado('url_invalida')
  let u: URL
  try {
    u = new URL(raw.trim())
  } catch {
    throw new Bloqueado('url_invalida')
  }
  if (u.protocol !== 'https:') throw new Bloqueado('nao_https')
  if (u.username || u.password) throw new Bloqueado('credenciais_na_url')
  if (u.port) throw new Bloqueado('porta')
  const host = u.hostname.toLowerCase().replace(/\.$/, '')
  if (ehIpLiteral(host)) throw new Bloqueado('ip_literal')
  if (!dominios.map((d) => d.toLowerCase()).includes(host)) throw new Bloqueado('dominio_nao_permitido')
  return u
}

export interface Deps {
  fetch: (url: string, init: RequestInit) => Promise<Response>
  resolver: (host: string) => Promise<string[]>
}

async function checarDns(host: string, resolver: Deps['resolver']) {
  let ips: string[]
  try {
    ips = await resolver(host)
  } catch {
    throw new Bloqueado('dns_falhou')
  }
  if (ips.length === 0) throw new Bloqueado('dns_falhou')
  if (ips.some(ipInterno)) throw new Bloqueado('ip_interno')
}

// Segue redirecionamentos um a um; cada salto passa pela mesma validação + DNS.
export async function seguirRedirecionamentos(inicial: URL, dominios: string[], deps: Deps): Promise<{ url: URL; saltos: number }> {
  const sinal = AbortSignal.timeout(5000)
  const vistos = new Set<string>()
  let atual = inicial
  for (let saltos = 0; saltos <= MAX_SALTOS; saltos++) {
    if (vistos.has(atual.href)) throw new Bloqueado('loop')
    vistos.add(atual.href)
    await checarDns(atual.hostname, deps.resolver)
    let r: Response
    try {
      r = await deps.fetch(atual.href, { method: 'GET', redirect: 'manual', signal: sinal, headers: { 'User-Agent': 'BestPromoLinkCheck/1.0' } })
    } catch {
      throw new Bloqueado('falha_ao_abrir')
    }
    await r.body?.cancel().catch(() => {})
    if ([301, 302, 303, 307, 308].includes(r.status)) {
      const loc = r.headers.get('location')
      if (!loc) throw new Bloqueado('redirect_sem_destino')
      let prox: string
      try {
        prox = new URL(loc, atual).href
      } catch {
        throw new Bloqueado('redirect_invalido')
      }
      atual = validarUrl(prox, dominios)
      continue
    }
    return { url: atual, saltos }
  }
  throw new Bloqueado('muitos_redirects')
}

const PARAM_AFILIADO =
  /^(utm_.*|aff.*|affiliate.*|sub_?id\d*|subid\d*|clickref\d*|awc|awin.*|gclid|fbclid|msclkid|ref|ref_.*|mmp_.*|af_.*|smtt|irclickid|ran.*|cjevent|tag|partner.*|pid|campaign.*|click_?id|uls_trackid|spm)$/i

// Remove parâmetros de afiliado/rastreio que vierem no link colado.
export function limparParametros(u: URL, rede: string): URL {
  if (rede === 'shopee') return new URL(u.origin + u.pathname) // produto é identificado pelo caminho
  const limpo = new URL(u.href)
  limpo.hash = ''
  for (const k of [...limpo.searchParams.keys()]) if (PARAM_AFILIADO.test(k)) limpo.searchParams.delete(k)
  return limpo
}
