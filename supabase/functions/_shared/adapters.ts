// Um adaptador por loja: recebe o link de afiliado cadastrado e o código do clique,
// e devolve a URL final com o código no parâmetro de rastreio DA LOJA.
//
// IMPORTANTE: os formatos NÃO foram inventados. Cada adaptador fica bloqueado até o dono
// enviar um link real de exemplo e a documentação do parâmetro de rastreio (subid) da loja.

export class AdaptadorNaoConfigurado extends Error {}

export type Adaptador = (linkAfiliado: string, codigo: string) => string

const pendente =
  (loja: string): Adaptador =>
  () => {
    throw new AdaptadorNaoConfigurado(`adaptador ${loja} aguardando link real de exemplo`)
  }

export const adaptadores: Record<string, Adaptador> = {
  shopee: pendente('shopee'),
  awin: pendente('awin'),
  'mercado-livre': pendente('mercado-livre'),
}

// Domínio permitido: host EXATAMENTE igual a um da lista (subdomínio não vale). Só https.
export function destinoPermitido(url: string, dominios: string[]): boolean {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return false
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return false
  const host = u.hostname.toLowerCase().replace(/\.$/, '')
  return dominios.map((d) => d.toLowerCase()).includes(host)
}
