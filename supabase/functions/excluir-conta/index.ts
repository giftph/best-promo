// POST /functions/v1/excluir-conta  { "confirmacao": "EXCLUIR" }
// LGPD: apaga perfil, cliques, alertas, comprovantes e o usuário de Auth.
// Registros financeiros (pedidos, ledger, saques) ficam pseudonimizados (sem vínculo
// com a pessoa) pelo prazo legal de guarda, conforme a política de privacidade.
import { createClient } from 'npm:@supabase/supabase-js@2.49.4'
import { cors, json } from '../_shared/cors.ts'

const URL_SB = Deno.env.get('SUPABASE_URL')!
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) })
  if (req.method !== 'POST') return json(req, 405, { erro: 'método não permitido' })

  const auth = req.headers.get('Authorization') ?? ''
  const usuario = createClient(URL_SB, ANON, { global: { headers: { Authorization: auth } } })
  const { data: u } = await usuario.auth.getUser()
  if (!u.user) return json(req, 401, { erro: 'sessão inválida' })

  const corpo = await req.json().catch(() => null)
  if (corpo?.confirmacao !== 'EXCLUIR') return json(req, 400, { erro: 'confirmação ausente' })

  const srv = createClient(URL_SB, SERVICE, { auth: { persistSession: false } })
  const uid = u.user.id

  const { count } = await srv
    .from('withdrawals')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', uid)
    .in('status', ['solicitado', 'aprovado'])
  if ((count ?? 0) > 0) return json(req, 409, { erro: 'há um saque em andamento; aguarde a conclusão' })

  // Comprovantes no Storage.
  const { data: arquivos } = await srv.storage.from('comprovantes').list(uid, { limit: 1000 })
  if (arquivos?.length) {
    await srv.storage.from('comprovantes').remove(arquivos.map((a) => `${uid}/${a.name}`))
  }

  // Apaga o usuário: profiles, clicks, claims e alerts saem em cascata.
  const { error } = await srv.auth.admin.deleteUser(uid)
  if (error) {
    console.error('falha ao excluir usuário', error.message)
    return json(req, 500, { erro: 'falha ao excluir conta' })
  }
  return json(req, 200, { ok: true })
})
