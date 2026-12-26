-- Cliques, pedidos, ledger e importação idempotente.
begin;
select plan(24);

insert into auth.users (id, email, aud, role) values
  ('11111111-1111-1111-1111-111111111111', 'a@teste.local', 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'b@teste.local', 'authenticated', 'authenticated'),
  ('33333333-3333-3333-3333-333333333333', 'adm@teste.local', 'authenticated', 'authenticated');
update public.profiles set papel = 'admin' where id = '33333333-3333-3333-3333-333333333333';
update public.profiles set plano = 'plus'  where id = '22222222-2222-2222-2222-222222222222';

insert into public.stores (id, slug, nome, ativa, dominios_permitidos)
values ('aaaaaaaa-0000-0000-0000-000000000001', 'loja-teste', 'Loja Teste', true, '{loja.example.com}');
insert into public.offers (id, store_id, titulo, preco, comissao_estimada_pct)
values ('bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Oferta', 100, 10);

-- ── Cliques (servidor) ─────────────────────────────────────
select is(public.servidor_registrar_clique('11111111-1111-1111-1111-111111111111',
  'bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaaaaaaaaa1') is not null, true, 'servidor grava clique de A');
select is(public.servidor_registrar_clique('22222222-2222-2222-2222-222222222222',
  'bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbbbbbbbbb2') is not null, true, 'servidor grava clique de B');
select is((select cashback_pct from public.clicks where codigo = 'aaaaaaaaaaaaaaa1'), 40.00::numeric(5,2),
  'clique de A guarda 40% (Básico)');
select is((select cashback_pct from public.clicks where codigo = 'bbbbbbbbbbbbbbb2'), 60.00::numeric(5,2),
  'clique de B guarda 60% (Plus)');
select throws_ok($$select public.servidor_registrar_clique('11111111-1111-1111-1111-111111111111',
  'bbbbbbbb-0000-0000-0000-000000000001', 'NAO-VALIDO')$$, '23514', null, 'código fora do formato é recusado');

-- Troca de plano depois do clique não muda o % gravado.
update public.profiles set plano = 'max' where id = '11111111-1111-1111-1111-111111111111';
select is((select cashback_pct from public.clicks where codigo = 'aaaaaaaaaaaaaaa1'), 40.00::numeric(5,2),
  '% do clique é o do plano na data do clique');

-- ── Usuário não grava clique nem lê cliques alheios ─────────
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$select public.servidor_registrar_clique(auth.uid(), 'bbbbbbbb-0000-0000-0000-000000000001', 'ccccccccccccccc3')$$,
  '42501', null, 'usuário não chama a função de servidor');
select throws_ok($$insert into public.clicks (codigo, user_id, offer_id, store_id, cashback_pct)
  values ('ccccccccccccccc3', auth.uid(), 'bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 99)$$,
  '42501', null, 'usuário não insere clique');
select results_eq('select codigo from public.clicks', $$values ('aaaaaaaaaaaaaaa1'::text)$$, 'A vê só o próprio clique');
select throws_ok($$select public.admin_importar_pedidos('aaaaaaaa-0000-0000-0000-000000000001', '[]')$$,
  '42501', null, 'usuário não importa relatório');

-- ── Importação (admin com MFA) ─────────────────────────────
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated","aal":"aal2"}', true);
select is(public.admin_importar_pedidos('aaaaaaaa-0000-0000-0000-000000000001', $$[
  {"numero_pedido":"P1","codigo_clique":"aaaaaaaaaaaaaaa1","valor_compra":100,"comissao":10,"status":"pendente"},
  {"numero_pedido":"P2","codigo_clique":"bbbbbbbbbbbbbbb2","valor_compra":200,"comissao":20,"status":"pendente"},
  {"numero_pedido":"P3","codigo_clique":"desconhecido0000","valor_compra":50,"comissao":5,"status":"pendente"}
]$$)::text, '{"novos": 3, "sem_clique": 1, "atualizados": 0}', 'primeira importação');

-- Mesmo arquivo de novo: nada duplica.
select is(public.admin_importar_pedidos('aaaaaaaa-0000-0000-0000-000000000001', $$[
  {"numero_pedido":"P1","codigo_clique":"aaaaaaaaaaaaaaa1","valor_compra":100,"comissao":10,"status":"pendente"},
  {"numero_pedido":"P2","codigo_clique":"bbbbbbbbbbbbbbb2","valor_compra":200,"comissao":20,"status":"pendente"},
  {"numero_pedido":"P3","codigo_clique":"desconhecido0000","valor_compra":50,"comissao":5,"status":"pendente"}
]$$)::text, '{"novos": 0, "sem_clique": 1, "atualizados": 3}', 'reimportação só atualiza');
select is((select count(*)::int from public.orders), 3, 'continua com 3 pedidos');
select is((select count(*)::int from public.ledger), 2, 'continua com 2 lançamentos (P3 sem dono não gera saldo)');

-- ── Saldo de A ─────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","aal":"aal1"}', true);
select results_eq('select pendente, disponivel from public.meu_saldo()', $$values (4.00::numeric, 0::numeric)$$,
  'A: R$ 4,00 pendente (40% de R$ 10)');
select results_eq('select numero_pedido from public.orders', $$values ('P1'::text)$$, 'A vê só o próprio pedido');
select throws_ok($$insert into public.ledger (user_id, conta, tipo, valor, chave) values (auth.uid(), 'disponivel', 'ajuste', 1000, 'hack')$$,
  '42501', null, 'usuário não grava no ledger');

-- ── Admin marca comissão de P1 como recebida ───────────────
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$select public.admin_marcar_comissao_recebida(array(select id from public.orders))$$,
  '42501', null, 'admin sem MFA não libera saldo');
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated","aal":"aal2"}', true);
select is(public.admin_marcar_comissao_recebida(array(select id from public.orders where numero_pedido = 'P1')), 1,
  'admin com MFA libera P1');

-- Cancelamento de P2 (B) em nova importação → estorno.
select lives_ok($$select public.admin_importar_pedidos('aaaaaaaa-0000-0000-0000-000000000001',
  '[{"numero_pedido":"P2","codigo_clique":"bbbbbbbbbbbbbbb2","valor_compra":200,"comissao":20,"status":"cancelado"}]')$$,
  'importa cancelamento de P2');

reset role;
select results_eq($$select conta::text, tipo::text, valor from public.ledger
  where user_id = '11111111-1111-1111-1111-111111111111' order by id$$,
  $$values ('pendente','compra',4.00::numeric), ('pendente','liberacao',-4.00), ('disponivel','liberacao',4.00)$$,
  'A: compra → liberação (pendente para disponível)');
select results_eq($$select conta::text, tipo::text, valor from public.ledger
  where user_id = '22222222-2222-2222-2222-222222222222' order by id$$,
  $$values ('pendente','compra',12.00::numeric), ('pendente','estorno',-12.00)$$,
  'B: compra de R$ 12 (60%) e estorno no cancelamento');

-- ── Ledger imutável até para o servidor ────────────────────
select throws_ok('update public.ledger set valor = 999', '42501', null, 'ledger não aceita UPDATE');
select throws_ok('delete from public.ledger', '42501', null, 'ledger não aceita DELETE');

select * from finish();
rollback;
