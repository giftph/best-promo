import { Pagina } from '../components/ui'

// RASCUNHOS — revisar com advogado antes de publicar. Campos entre [colchetes] precisam ser preenchidos.

const Aviso = () => (
  <p className="mb-4 rounded-lg bg-amber-50 p-2 text-xs text-amber-700">Rascunho — sujeito a revisão jurídica.</p>
)

export function Termos() {
  return (
    <Pagina titulo="Termos de Uso">
      <Aviso />
      <div className="space-y-3 text-sm leading-relaxed text-tinta-2">
        <p><strong>1. Serviço.</strong> O Best Promo divulga ofertas de lojas parceiras por links de afiliado. Quando você compra por esses links, a loja pode nos pagar uma comissão, e repassamos a você uma parte dela (cashback), conforme seu plano.</p>
        <p><strong>2. Cashback.</strong> Valores exibidos são estimativas. O cashback fica <em>pendente</em> quando a compra aparece no relatório da loja e só fica <em>disponível</em> depois que recebemos a comissão. Compras canceladas, devolvidas ou não confirmadas pela loja são estornadas.</p>
        <p><strong>3. Comprovantes.</strong> Se uma compra não aparecer, você pode enviar o comprovante. O crédito só é concedido se o pedido constar no relatório da loja.</p>
        <p><strong>4. Saques.</strong> Saques são feitos por Pix para a chave cadastrada em seu nome, com análise e pagamento manuais. Valor mínimo: [R$ 5,00]. Ao trocar a chave Pix, saques ficam adiados por 24 horas por segurança.</p>
        <p><strong>5. Planos.</strong> Os percentuais de cashback dependem do plano vigente na data do clique. A cobrança de planos ainda não está ativa.</p>
        <p><strong>6. Uso indevido.</strong> Fraudes, múltiplas contas, autocompras artificiais ou automação podem levar ao cancelamento da conta e do saldo.</p>
        <p><strong>7. Lojas.</strong> Preços, estoque, entrega e garantia são de responsabilidade da loja onde a compra é feita.</p>
        <p><strong>8. Contato.</strong> [e-mail de contato]. Responsável: [nome/razão social, CPF/CNPJ].</p>
      </div>
    </Pagina>
  )
}

export function Privacidade() {
  return (
    <Pagina titulo="Política de Privacidade">
      <Aviso />
      <div className="space-y-3 text-sm leading-relaxed text-tinta-2">
        <p><strong>Controlador:</strong> [nome/razão social, CPF/CNPJ, e-mail do encarregado].</p>
        <p><strong>Dados coletados:</strong> nome e e-mail da sua conta Google; chave Pix; cliques em ofertas (com código aleatório, sem dados pessoais enviados às lojas); pedidos informados pelas lojas; comprovantes que você enviar; alertas criados.</p>
        <p><strong>Finalidades e bases legais (LGPD):</strong> execução do contrato (cashback, saques, alertas); cumprimento de obrigação legal (registros financeiros); legítimo interesse (prevenção a fraude e segurança).</p>
        <p><strong>Compartilhamento:</strong> não vendemos dados. Operadores: Supabase (banco e login), Cloudflare (hospedagem e proteção anti-robô), Google (login). As lojas recebem apenas o código aleatório do clique.</p>
        <p><strong>Retenção:</strong> dados de conta enquanto ela existir. Registros financeiros (pedidos, lançamentos e saques) por [5] anos, sem vínculo com sua identidade após a exclusão da conta.</p>
        <p><strong>Seus direitos:</strong> acesso, correção, portabilidade e exclusão. A exclusão pode ser feita em Conta → Excluir minha conta, ou pelo e-mail [contato].</p>
        <p><strong>Segurança:</strong> acesso restrito por usuário no banco de dados, comprovantes em armazenamento privado, MFA para administradores e backups criptografados.</p>
      </div>
    </Pagina>
  )
}
