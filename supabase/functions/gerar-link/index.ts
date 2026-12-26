// POST /functions/v1/gerar-link  { url, turnstile }  (Authorization: Bearer <jwt>)
// Tudo validado no servidor. Logs sem URL completa, IP, Pix ou tokens.
import { createClient } from 'npm:@supabase/supabase-js@2.49.4'
import { AdaptadorNaoConfigurado } from '../_shared/adapters.ts'
import { cors, json } from '../_shared/cors.ts'
import { Bloqueado, limparParametros, seguirRedirecionamentos, validarUrl } from '../_shared/link.ts'
import { geradores } from '../_shared/redes.ts'

const URL_SB = Deno.env.get('SUPABASE_URL')!
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const ALFABETO = 'abcdefghijklmnopqrstuvwxyz0123456789'

const MENSAGEM: Record<string, string> = {
  url_invalida: 'Link inválido.',
  nao_https: 'Use um link https.',
  credenciais_na_url: 'Link não permitido.',
  porta: 'Link não permitido.',
  ip_literal: 'Link não permitido.',
  dominio_nao_permitido: 'Loja não suportada ou desativada.',
  dns_falhou: 'Não foi possível verificar o link.',
  ip_interno: 'Link não permitido.',
  loop: 'Link não permitido.',
  muitos_redirects: 'Link não permitido.',
  redirect_sem_destino: 'Link não permitido.',
  redirect_invalido: 'Link não permitido.',
  falha_ao_abrir: 'Não foi possível verificar o link.',
  saida_nao_permitida: 'Não foi possível gerar o link desta loja agora.',
}

function gerarCodigo(): string {
  const out: string[] = []
  const buf = new Uint8Array(1)
  while (out.length < 16) {
    crypto.getRandomValues(buf)
    if (buf[0] < 252) out.push(ALFABETO[buf[0] % 36])
  }
  return out.join('')
}

async function resolver(host: string): Promise<string[]> {
  const [a, aaaa] = await Promise.all([
    Deno.resolveDns(host, 'A').catch(() => [] as string[]),
    Deno.resolveDns(host, 'AAAA').catch(() => [] as string[]),
  ])
  return [...a, ...aaaa]
}

// Turnstile siteverify (developers.cloudflare.com/turnstile/get-started/server-side-validation).
async function turnstileOk(token: unknown, ip: string | null): Promise<boolean> {
  const secret = Deno.env.get('TURNSTILE_SECRET')
  if (!secret || typeof token !== 'string' || token.length === 0 || token.length > 2048) return false
  const body = new URLSearchParams({ secret, response: token })
  if (ip) body.set('remoteip', ip)
  const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body, signal: AbortSignal.timeout(5000) }).catch(() => null)
  const j = await r?.json().catch(() => null)
  return j?.success === true
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) })
  if (req.method !== 'POST') return json(req, 405, { erro: 'método não permitido' })

  const auth = req.headers.get('Authorization') ?? ''
  if (!auth.startsWith('Bearer ')) return json(req, 401, { erro: 'login necessário' })
  const { data: u } = await createClient(URL_SB, ANON, { global: { headers: { Authorization: auth } } }).auth.getUser()
  if (!u.user) return json(req, 401, { erro: 'sessão inválida' })
  const uid = u.user.id

  const srv = createClient(URL_SB, SERVICE, { auth: { persistSession: false } })
  const log = (evento: string, store: string | null, dados: Record<string, unknown>) =>
    srv.rpc('servidor_log', { p_evento: evento, p_user: uid, p_store: store, p_dados: dados }).then(() => {}, () => {})

  const corpo = await req.json().catch(() => null)
  const ip = req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null
  if (!(await turnstileOk(corpo?.turnstile, ip))) {
    await log('link_bloqueado', null, { motivo: 'turnstile' })
    return json(req, 403, { erro: 'Confirme que você não é um robô e tente de novo.' })
  }

  const { data: lojas } = await srv.rpc('servidor_config_lojas')
  const todas = (lojas ?? []) as {
    id: string; slug: string; nome: string; rede: string; awin_mid: number | null
    dominios: string[]; comissao_padrao_pct: number | null; dominios_saida: string[]
  }[]

  let lojaId: string | null = null
  try {
    // 1) Host inicial precisa ser EXATAMENTE de uma loja ativa.
    const inicial = validarUrl(corpo?.url, todas.flatMap((l) => l.dominios))
    const loja = todas.find((l) => l.dominios.includes(inicial.hostname.toLowerCase()))!
    lojaId = loja.id
    // 2) Links curtos: cada salto validado + DNS sem IP interno, sempre dentro da MESMA loja.
    const { url: final, saltos } = await seguirRedirecionamentos(inicial, loja.dominios, { fetch, resolver })
    // 3) Remove parâmetros de afiliado de terceiros.
    const limpo = limparParametros(final, loja.rede)

    const gerador = geradores[loja.rede]
    if (!gerador) throw new AdaptadorNaoConfigurado(loja.rede)

    // 4) Registra o clique (limite diário no banco) — o código vira o sub ID.
    const codigo = gerarCodigo()
    const { data: clickId, error: errClick } = await srv.rpc('servidor_registrar_link', {
      p_user: uid, p_store: loja.id, p_codigo: codigo, p_host: limpo.hostname,
    })
    if (errClick) {
      if (errClick.code === 'BP429') return json(req, 429, { erro: errClick.message })
      if (errClick.code === 'P0002') return json(req, 404, { erro: 'Loja indisponível.' })
      throw new Error('registrar_link')
    }
    if (!clickId) return json(req, 429, { erro: 'Limite diário de links atingido. Tente amanhã.' })

    // 5) Link oficial da rede; o destino final também precisa estar na lista de saída.
    const link = await gerador(limpo.href, codigo, loja, (k) => Deno.env.get(k), fetch)
    try {
      validarUrl(link, loja.dominios_saida)
    } catch {
      throw new Bloqueado('saida_nao_permitida')
    }

    const { data: click } = await srv.from('clicks').select('cashback_pct').eq('id', clickId).single()
    await log('link_gerado', loja.id, { host: limpo.hostname, saltos })
    return json(req, 200, {
      link,
      loja: loja.nome,
      cashback_pct: Number(click?.cashback_pct ?? 0),
      comissao_pct: loja.comissao_padrao_pct === null ? null : Number(loja.comissao_padrao_pct),
    })
  } catch (e) {
    if (e instanceof Bloqueado) {
      await log('link_bloqueado', lojaId, { motivo: e.motivo })
      return json(req, 422, { erro: MENSAGEM[e.motivo] ?? 'Link não permitido.' })
    }
    if (e instanceof AdaptadorNaoConfigurado) {
      await log('link_bloqueado', lojaId, { motivo: 'rede_nao_configurada' })
      return json(req, 503, { erro: 'Esta loja ainda não está liberada para gerar links.' })
    }
    console.error('gerar-link falhou', (e as Error).message)
    await log('link_erro', lojaId, {})
    return json(req, 500, { erro: 'Falha ao gerar o link. Tente novamente.' })
  }
})
