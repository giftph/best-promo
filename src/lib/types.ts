export type Plano = 'basico' | 'plus' | 'max'
export type Papel = 'usuario' | 'admin'

export interface Profile {
  id: string
  nome: string | null
  plano: Plano
  papel: Papel
  chave_pix: string | null
  pix_alterada_em: string | null
}

export interface Store {
  id: string
  slug: string
  nome: string
  ativa: boolean
  dominios_permitidos: string[]
  rede?: 'shopee' | 'awin' | 'mercado-livre' | null
  awin_mid?: number | null
  comissao_padrao_pct?: number | null
}

export interface Offer {
  id: string
  store_id: string
  titulo: string
  imagem_url: string | null
  preco: number
  preco_antigo: number | null
  comissao_estimada_pct: number
  desconto_pct: number
  ativa: boolean
  created_at: string
  store?: Pick<Store, 'id' | 'nome' | 'slug'> | null
}

export interface PlanoInfo {
  id: Plano
  nome: string
  preco_centavos: number
  cashback_pct: number
  limite_alertas: number | null
  historico_preco: boolean
  cupons: boolean
  alerta_antecipado: boolean
  preco_desejado: boolean
  bonus_indicacao: boolean
  destaque: boolean
  ordem: number
}

export interface Lancamento {
  id: number
  conta: 'pendente' | 'disponivel'
  tipo: 'compra' | 'ajuste' | 'liberacao' | 'estorno' | 'saque' | 'saque_estorno'
  valor: number
  created_at: string
}

export interface Saque {
  id: string
  user_id: string
  valor: number
  chave_pix: string
  status: 'solicitado' | 'aprovado' | 'pago' | 'rejeitado'
  liberado_em: string
  motivo: string | null
  created_at: string
}

export interface Claim {
  id: string
  user_id: string
  store_id: string
  numero_pedido: string
  comprovante_path: string | null
  status: 'enviado' | 'aprovado' | 'rejeitado'
  motivo: string | null
  created_at: string
}

export interface Pedido {
  id: string
  store_id: string
  numero_pedido: string
  user_id: string | null
  comissao: number
  cashback: number
  status: 'pendente' | 'confirmado' | 'cancelado'
  comissao_recebida_em: string | null
  created_at: string
}
