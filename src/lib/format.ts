// Cashback de quem não está logado ou sem plano carregado: Básico (40% da comissão).
export const CASHBACK_PCT_PADRAO = 40

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
export const formatBRL = (v: number) => brl.format(Number(v))

const data = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
export const formatData = (s: string) => data.format(new Date(s))

// pctPlano em % (40 = 40% da comissão).
export function cashbackEstimado(preco: number, comissaoPct: number, pctPlano = CASHBACK_PCT_PADRAO) {
  return Math.floor(preco * comissaoPct * pctPlano / 100) / 100
}

// Escapa curingas do ILIKE.
export const escaparLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`)

// Mensagem de erro segura para o usuário.
export function msgErro(e: { message?: string; code?: string } | null | undefined): string {
  if (!e) return ''
  const conhecidos = ['P0001', 'P0002', '22023', '23505', 'BP401', 'BP403', 'BP429']
  return e.code && conhecidos.includes(e.code) && e.message ? e.message : 'Algo deu errado. Tente novamente.'
}
