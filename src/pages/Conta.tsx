import { ArrowRight, ChevronRight, Crown, FileText, KeyRound, LayoutDashboard, LogOut, Pencil, Shield, Trash2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { loginRecente, useAuth } from '../auth/AuthProvider'
import { TelaLogin } from '../auth/RequireAuth'
import { Aviso, Botao, Card, campo, Pagina } from '../components/ui'
import { formatData, msgErro } from '../lib/format'
import { supabase } from '../lib/supabase'

export function Conta() {
  const { session, profile, meuPlano, carregando, sair, recarregarPerfil } = useAuth()
  const [nome, setNome] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)

  if (carregando) return <Pagina><div className="h-40 animate-pulse rounded-3xl bg-white" /></Pagina>
  if (!session) return <TelaLogin redirectPath="/conta" />

  const foto = session.user.user_metadata?.avatar_url as string | undefined
  const exibido = profile?.nome ?? session.user.email ?? ''

  const salvarNome = async () => {
    const v = (nome ?? '').trim()
    if (v.length < 1 || v.length > 80) return setMsg('Nome deve ter de 1 a 80 caracteres.')
    const { error } = await supabase.from('profiles').update({ nome: v }).eq('id', session.user.id)
    setMsg(error ? 'Não foi possível salvar.' : null)
    if (!error) {
      setNome(null)
      await recarregarPerfil()
    }
  }

  return (
    <Pagina>
      <div className="grid gap-6 lg:grid-cols-[1fr_1.3fr] lg:items-start">
        <div className="space-y-4">
          <div className="text-center">
            {foto ? (
              <img src={foto} alt="" referrerPolicy="no-referrer" className="mx-auto size-24 rounded-full border-4 border-white object-cover shadow-card" />
            ) : (
              <span className="mx-auto grid size-24 place-items-center rounded-full border-4 border-white bg-roxo-100 text-3xl font-extrabold text-roxo-600 shadow-card">
                {exibido.slice(0, 1).toUpperCase()}
              </span>
            )}
            {nome === null ? (
              <h1 className="mt-3 flex items-center justify-center gap-2 text-2xl font-extrabold">
                {exibido}
                <button onClick={() => setNome(profile?.nome ?? '')} className="text-tinta-3 hover:text-roxo-600" aria-label="Editar nome">
                  <Pencil className="size-4" />
                </button>
              </h1>
            ) : (
              <div className="mx-auto mt-3 flex max-w-xs gap-2">
                <input className={campo} maxLength={80} value={nome} onChange={(e) => setNome(e.target.value)} autoFocus />
                <Botao onClick={salvarNome}>Salvar</Botao>
              </div>
            )}
            <p className="text-sm text-tinta-3">{session.user.email}</p>
            {msg && <p className="mt-1 text-xs text-red-600">{msg}</p>}
          </div>

          <Link to="/planos" className="block rounded-3xl bg-gradient-to-br from-roxo-500 to-roxo-700 p-5 text-white shadow-roxo">
            <div className="flex items-center gap-3">
              <Crown className="size-8 text-amber-300" />
              <div>
                <p className="text-lg font-bold">Plano {meuPlano?.nome ?? 'Básico'}</p>
                <p className="text-xs text-roxo-100">
                  {meuPlano ? `${Number(meuPlano.cashback_pct)}% de cashback · ${meuPlano.limite_alertas ?? 'alertas sem limite'}${meuPlano.limite_alertas ? ' alertas' : ''}` : ''}
                </p>
              </div>
            </div>
            <span className="mt-3 inline-flex items-center gap-1 rounded-full bg-white/15 px-4 py-1.5 text-sm font-semibold">
              Ver planos <ArrowRight className="size-4" />
            </span>
          </Link>
        </div>

        <div className="space-y-4">
          <ChavePix />
          <Card className="divide-y divide-borda p-0">
            {profile?.papel === 'admin' && <ItemMenu to="/admin" icone={<LayoutDashboard className="size-5" />}>Painel Admin</ItemMenu>}
            <ItemMenu to="/carteira" icone={<FileText className="size-5" />}>Meus pedidos e saldo</ItemMenu>
            <ItemMenu to="/termos" icone={<FileText className="size-5" />}>Termos de Uso</ItemMenu>
            <ItemMenu to="/privacidade" icone={<Shield className="size-5" />}>Política de Privacidade</ItemMenu>
            <button onClick={sair} className="flex w-full items-center gap-3 px-4 py-3.5 text-sm font-semibold text-red-600 hover:bg-red-50">
              <LogOut className="size-5" /> Sair da conta
            </button>
          </Card>
          <ExcluirConta />
        </div>
      </div>
    </Pagina>
  )
}

function ItemMenu({ to, icone, children }: { to: string; icone: ReactNode; children: ReactNode }) {
  return (
    <Link to={to} className="flex items-center gap-3 px-4 py-3.5 text-sm font-semibold hover:bg-lavanda">
      <span className="text-tinta-2">{icone}</span>
      <span className="flex-1">{children}</span>
      <ChevronRight className="size-4 text-tinta-3" />
    </Link>
  )
}

function ChavePix() {
  const { session, profile, entrarComGoogle, recarregarPerfil } = useAuth()
  const [editando, setEditando] = useState(() => new URLSearchParams(location.search).has('pix'))
  const [chave, setChave] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const recente = loginRecente(session)

  const salvar = async () => {
    const { data, error } = await supabase.rpc('alterar_chave_pix', { p_chave: chave })
    if (error) return setMsg(msgErro(error))
    if (!data) return setMsg('Chave Pix indisponível. Use outra chave.')
    setMsg(`Chave salva. Saques liberados a partir de ${formatData(data as string)}.`)
    setEditando(false)
    setChave('')
    await recarregarPerfil()
  }

  return (
    <Card className="space-y-3">
      <div className="flex items-center gap-3">
        <span className="grid size-10 place-items-center rounded-xl bg-verde-50 text-verde-600">
          <KeyRound className="size-5" />
        </span>
        <div className="flex-1">
          <p className="text-sm font-semibold">Chave Pix</p>
          <p className="text-xs text-tinta-3">{profile?.chave_pix ? `••••${profile.chave_pix.slice(-4)}` : 'Não cadastrada'}</p>
        </div>
        {!editando && (
          <Botao variante="fantasma" onClick={() => setEditando(true)}>
            {profile?.chave_pix ? 'Trocar' : 'Cadastrar'}
          </Botao>
        )}
      </div>
      {editando &&
        (!recente ? (
          <div className="space-y-2">
            <p className="text-xs text-tinta-2">Por segurança, entre novamente com o Google para alterar a chave.</p>
            <Botao className="w-full" onClick={() => entrarComGoogle('/conta?pix=1', true)}>Confirmar identidade</Botao>
          </div>
        ) : (
          <div className="space-y-2">
            <input className={campo} placeholder="CPF, CNPJ, e-mail, +55DDDnúmero ou aleatória" maxLength={77} value={chave} onChange={(e) => setChave(e.target.value)} />
            <p className="text-xs text-tinta-3">CPF/CNPJ só números. Trocar a chave adia saques em 24 h.</p>
            <Botao variante="verde" className="w-full" onClick={salvar} disabled={!chave.trim()}>Salvar chave</Botao>
          </div>
        ))}
      {msg && <Aviso tom="alerta">{msg}</Aviso>}
    </Card>
  )
}

function ExcluirConta() {
  const { sair } = useAuth()
  const navigate = useNavigate()
  const [aberto, setAberto] = useState(false)
  const [texto, setTexto] = useState('')
  const [msg, setMsg] = useState<string | null>(null)

  const excluir = async () => {
    const { error } = await supabase.functions.invoke('excluir-conta', { body: { confirmacao: 'EXCLUIR' } })
    if (error) {
      const corpo = await error.context?.json?.().catch(() => null)
      return setMsg(corpo?.erro ?? 'Não foi possível excluir a conta.')
    }
    await sair()
    navigate('/')
  }

  if (!aberto) {
    return (
      <button className="mx-auto flex items-center gap-1.5 text-xs text-tinta-3 hover:text-red-600" onClick={() => setAberto(true)}>
        <Trash2 className="size-3.5" /> Excluir minha conta
      </button>
    )
  }
  return (
    <Card className="space-y-3 border-red-200">
      <p className="text-sm text-tinta-2">
        Isso apaga seu perfil, alertas, cliques e comprovantes. Saldo não sacado é perdido. Registros financeiros ficam guardados
        sem vínculo com você pelo prazo legal. Digite <strong>EXCLUIR</strong> para confirmar.
      </p>
      <input className={campo} value={texto} onChange={(e) => setTexto(e.target.value)} />
      <div className="flex gap-2">
        <Botao variante="secundario" className="flex-1" onClick={() => setAberto(false)}>Cancelar</Botao>
        <Botao variante="perigo" className="flex-1" disabled={texto !== 'EXCLUIR'} onClick={excluir}>Excluir</Botao>
      </div>
      {msg && <Aviso tom="alerta">{msg}</Aviso>}
    </Card>
  )
}
