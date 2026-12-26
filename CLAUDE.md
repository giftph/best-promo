# Best Promo (best-promo)

App de ofertas com cashback: o usuário compra pelo link de afiliado do dono e recebe parte da comissão.

Stack: Vite + React + TypeScript + Tailwind v4, PWA (celular primeiro), Supabase (Auth Google, Postgres, Storage, Edge Functions), Cloudflare Pages, Turnstile.

## Regras (obrigatórias)
- Custo zero até 100 usuários. Não ativar faturamento nem serviço pago.
- Amazon fora. Shopee, Awin e Mercado Livre começam desligadas (`stores.ativa = false`); o dono liga cada uma quando tiver autorização escrita.
- RLS em todas as tabelas. `service_role` e segredos nunca no front, no Git ou no chat; dizer ao dono onde colar cada variável (ver `.env.example`).
- Usuário não altera plano, papel, saldo ou status. Admin exige MFA (aal2), também nas políticas do banco (`public.is_admin()`).
- Saldo é a soma do ledger, que só o servidor grava, sem editar ou apagar.
- Mudança no banco vira migration nova em `supabase/migrations/` (nunca editar migration já aplicada).
- Não inventar parâmetros de link nem formato de relatório: pedir exemplo real ao dono.
- Antes de criar, apagar ou publicar algo nas contas do dono, dizer o que será feito e esperar ok.

## Como trabalhar
Em cada fase: plano curto → ok do dono → implementar → testar (inclusive dois usuários para provar RLS) → mostrar resultado → parar.

## Fases
1. Base: projeto, rotas, .env.example, CLAUDE.md. ✅
2. Login Google + profiles (nome, plano, papel, chave_pix). ✅
3. stores/offers, Admin, vitrine com busca, filtros e cashback estimado. ✅
4. clicks + Edge Function `ir` com adaptador por loja. ✅ (adaptadores bloqueados até links reais de exemplo)
5. orders, claims, ledger, importação idempotente (RPC). ✅ (parser de CSV aguarda arquivo real de exemplo)
6. Comprovante em bucket privado; saque Pix manual; troca de Pix exige login recente e adia saque. ✅
7. Segurança e LGPD: Turnstile, rate limit, Dependabot, Semgrep, Gitleaks, backup age, exclusão de conta, rascunhos legais. ✅
8. ✅ Planos (pagamento desligado via app_config.pagamento_ativo): Básico R$14,90 40% 3 alertas; Plus R$17,90 60% 30 alertas (destaque); Max R$29,90 70%. Percentual = plano na data do clique.

## Comandos
- `npm run dev` — dev em http://localhost:5173
- `npm run build` / `npm run lint`
- `npm test` — migrations + testes de RLS (Postgres embutido PGlite, sem Docker) + adaptadores
- `npx supabase test db` — mesmos testes no Supabase local (requer Docker)

## Implantação
- App: https://best-promo.pages.dev (Cloudflare Pages, direct upload). Supabase plano Free, região sa-east-1.
- Detalhes operacionais (IDs, caminhos de segredos, backup) ficam em `CLAUDE.local.md`, fora do Git.
- Repositório público: nada de segredos, dados pessoais ou valores reais de antifraude no código.
- Backup diário criptografado roda num repositório PRIVADO separado (artifacts de repositório público são baixáveis).

