// POST /functions/v1/ir  { "oferta": "<uuid>" }  (Authorization: Bearer <jwt do usuário>)
// Valida a sessão, monta o link com o adaptador da loja, confere o domínio permitido,
// grava o clique e devolve { destino } para o app navegar.
import { createClient } from 'npm:@supabase/supabase-js@2.49.4'
import { AdaptadorNaoConfigurado, adaptadores, destinoPermitido } from '../_shared/adapters.ts'
import { cors, json } from '../_shared/cors.ts'

const URL_SB = Deno.env.get('SUPABASE_URL')!
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ALFABETO = 'abcdefghijklmnopqrstuvwxyz0123456789'

// 16 caracteres aleatórios (~82 bits), sem dados pessoais.
function gerarCodigo(): string {
  const out: string[] = []
  const buf = new Uint8Array(1)
  while (out.length < 16) {
    crypto.getRandomValues(buf)
    if (buf[0] < 252) out.push(ALFABETO[buf[0] % 36]) // descarta viés
  }
  return out.join('')
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) })
  if (req.method !== 'POST') return json(req, 405, { erro: 'método não permitido' })

  const auth = req.headers.get('Authorization') ?? ''
  if (!auth.startsWith('Bearer ')) return json(req, 401, { erro: 'login necessário' })
  const usuario = createClient(URL_SB, ANON, { global: { headers: { Authorization: auth } } })
  const { data: u } = await usuario.auth.getUser()
  if (!u.user) return json(req, 401, { erro: 'sessão inválida' })

  let oferta: unknown
  try {
    oferta = (await req.json())?.oferta
  } catch {
    return json(req, 400, { erro: 'corpo inválido' })
  }
  if (typeof oferta !== 'string' || !UUID.test(oferta)) return json(req, 400, { erro: 'oferta inválida' })

  const srv = createClient(URL_SB, SERVICE, { auth: { persistSession: false } })
  const { data: o } = await srv
    .from('offers')
    .select('id, ativa, store:stores(slug, ativa, dominios_permitidos), link:offer_links(link_afiliado)')
    .eq('id', oferta)
    .maybeSingle()

  // deno-lint-ignore no-explicit-any
  const store = (o as any)?.store
  // deno-lint-ignore no-explicit-any
  const link = (o as any)?.link?.link_afiliado as string | undefined
  if (!o || !o.ativa || !store?.ativa || !link) return json(req, 404, { erro: 'oferta indisponível' })

  const adaptador = adaptadores[store.slug]
  if (!adaptador) return json(req, 503, { erro: 'loja sem adaptador' })

  const codigo = gerarCodigo()
  let destino: string
  try {
    destino = adaptador(link, codigo)
  } catch (e) {
    if (e instanceof AdaptadorNaoConfigurado) return json(req, 503, { erro: 'loja ainda não configurada' })
    throw e
  }
  if (!destinoPermitido(destino, store.dominios_permitidos ?? [])) {
    console.error('destino fora dos domínios permitidos', store.slug)
    return json(req, 422, { erro: 'destino não permitido' })
  }

  const { error } = await srv.rpc('servidor_registrar_clique', {
    p_user: u.user.id,
    p_offer: oferta,
    p_codigo: codigo,
  })
  if (error) {
    if (error.code === 'BP429') return json(req, 429, { erro: 'muitos cliques, tente em instantes' })
    if (error.code === 'P0002') return json(req, 404, { erro: 'oferta indisponível' })
    console.error('falha ao gravar clique', error.code)
    return json(req, 500, { erro: 'falha ao registrar clique' })
  }

  return json(req, 200, { destino })
})
