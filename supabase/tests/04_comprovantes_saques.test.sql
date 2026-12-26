-- Comprovantes, saques e troca de chave Pix.
begin;
select plan(24);

insert into auth.users (id, email, aud, role) values
  ('11111111-1111-1111-1111-111111111111', 'a@teste.local', 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'b@teste.local', 'authenticated', 'authenticated'),
  ('33333333-3333-3333-3333-333333333333', 'adm@teste.local', 'authenticated', 'authenticated');
update public.profiles set papel = 'admin' where id = '33333333-3333-3333-3333-333333333333';
update public.profiles set chave_pix = '12345678901' where id = '11111111-1111-1111-1111-111111111111';

insert into public.stores (id, slug, nome, ativa, dominios_permitidos)
values ('aaaaaaaa-0000-0000-0000-000000000001', 'loja-teste', 'Loja Teste', true, '{loja.example.com}');
-- Pedido do relatório sem clique (P9) e pedido com saldo liberado para A (P1).
insert into public.orders (id, store_id, numero_pedido, comissao, status) values
  ('cccccccc-0000-0000-0000-000000000009', 'aaaaaaaa-0000-0000-0000-000000000001', 'P9', 10, 'confirmado');
insert into public.orders (id, store_id, numero_pedido, user_id, comissao, cashback_pct, status, comissao_recebida_em) values
  ('cccccccc-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'P1',
   '11111111-1111-1111-1111-111111111111', 100, 40, 'confirmado', now());
select public._reconciliar_pedido('cccccccc-0000-0000-0000-000000000001');

insert into storage.objects (bucket_id, name) values
  ('comprovantes', '11111111-1111-1111-1111-111111111111/p9.jpg'),
  ('comprovantes', '22222222-2222-2222-2222-222222222222/b.jpg');

select is((select public from storage.buckets where id = 'comprovantes'), false, 'bucket de comprovantes é privado');
select is((select file_size_limit from storage.buckets where id = 'comprovantes'), 5242880::bigint, 'limite de 5 MB');

-- ── Usuário A ──────────────────────────────────────────────
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","aal":"aal1"}', true);

select results_eq('select name from storage.objects', $$values ('11111111-1111-1111-1111-111111111111/p9.jpg'::text)$$,
  'A vê só os próprios arquivos');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('comprovantes', '22222222-2222-2222-2222-222222222222/x.jpg')$$,
  '42501', null, 'A não envia arquivo para a pasta de B');
select throws_ok($$select public.enviar_comprovante('aaaaaaaa-0000-0000-0000-000000000001', 'P9', '22222222-2222-2222-2222-222222222222/b.jpg')$$,
  '22023', null, 'A não usa o arquivo de B');
select lives_ok($$select public.enviar_comprovante('aaaaaaaa-0000-0000-0000-000000000001', 'P9', '11111111-1111-1111-1111-111111111111/p9.jpg')$$,
  'A envia comprovante de P9');
select lives_ok($$select public.enviar_comprovante('aaaaaaaa-0000-0000-0000-000000000001', 'NAO-EXISTE', '11111111-1111-1111-1111-111111111111/p9.jpg')$$,
  'A envia comprovante de pedido que não está no relatório');

select results_eq('select disponivel from public.meu_saldo()', $$values (40.00::numeric)$$, 'A tem R$ 40 disponível');
select throws_ok('select public.solicitar_saque(50)', 'P0001', null, 'não saca mais que o disponível');
select throws_ok('select public.solicitar_saque(1)', '22023', null, 'respeita o saque mínimo');
select throws_ok('select public.solicitar_saque(10.001)', '22023', null, 'no máximo 2 casas decimais');
select lives_ok('select public.solicitar_saque(30)', 'A pede saque de R$ 30');
select throws_ok('select public.solicitar_saque(5)', '23505', null, 'segundo saque simultâneo é recusado');
select results_eq('select disponivel from public.meu_saldo()', $$values (10.00::numeric)$$, 'saldo reservado no pedido de saque');

select throws_ok($$select public.alterar_chave_pix('a@b.com')$$, 'BP401', null, 'trocar Pix sem login recente é recusado');
select set_config('request.jwt.claims', format(
  '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","aal":"aal1","amr":[{"method":"oauth","timestamp":%s}]}',
  extract(epoch from now())::bigint), true);
select throws_ok($$select public.alterar_chave_pix('nao é chave')$$, '22023', null, 'chave Pix inválida é recusada');
select lives_ok($$select public.alterar_chave_pix('nova@pix.com')$$, 'A troca a chave com login recente');

-- ── Usuário B não vê nada de A ─────────────────────────────
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated","aal":"aal2"}', true);
select is_empty('select 1 from public.claims union all select 1 from public.withdrawals union all select 1 from public.ledger',
  'B não vê comprovantes, saques nem ledger de A');

-- ── Admin ──────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated","aal":"aal2"}', true);
select throws_ok($$select public.admin_decidir_claim((select id from public.claims where numero_pedido = 'NAO-EXISTE'), true)$$,
  'P0002', null, 'comprovante de pedido fora do relatório não gera crédito');
select lives_ok($$select public.admin_decidir_claim((select id from public.claims where numero_pedido = 'P9'), true)$$,
  'comprovante de P9 (consta no relatório) aprovado');
select throws_ok($$select public.admin_decidir_saque((select id from public.withdrawals), 'aprovar')$$,
  'P0001', null, 'saque adiado após troca de chave Pix');

reset role;
select is((select chave_pix from public.withdrawals), 'nova@pix.com', 'saque em aberto passa a usar a chave nova');
select results_eq($$select conta::text, valor from public.ledger where order_id = 'cccccccc-0000-0000-0000-000000000009'$$,
  $$values ('pendente', 4.00::numeric)$$, 'P9 vira R$ 4 pendente para A');

-- Simula fim do prazo e conclui o fluxo manual.
update public.withdrawals set liberado_em = now() - interval '1 second';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated","aal":"aal2"}', true);
select lives_ok($$select public.admin_decidir_saque((select id from public.withdrawals), 'aprovar');
                  select public.admin_decidir_saque((select id from public.withdrawals), 'pagar')$$,
  'admin aprova e marca como pago');

select * from finish();
rollback;
