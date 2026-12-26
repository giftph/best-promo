-- Antifraude: gerar link, limite diário, Pix único, item único, alertas de risco e log de auditoria.
begin;
select plan(27);

insert into auth.users (id, email, aud, role) values
  ('11111111-1111-1111-1111-111111111111', 'a@teste.local', 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'b@teste.local', 'authenticated', 'authenticated'),
  ('33333333-3333-3333-3333-333333333333', 'adm@teste.local', 'authenticated', 'authenticated');
update public.profiles set papel = 'admin' where id = '33333333-3333-3333-3333-333333333333';
update public.profiles set chave_pix = '12345678901' where id = '11111111-1111-1111-1111-111111111111';

insert into public.stores (id, slug, nome, ativa, dominios_permitidos, rede, awin_mid)
values ('aaaaaaaa-0000-0000-0000-000000000001', 'loja-awin', 'Loja Awin', true, '{loja.example.com}', 'awin', 999);

-- ── Lojas ──────────────────────────────────────────────────
select throws_ok($$update public.stores set awin_mid = null where slug = 'loja-awin'$$,
  '23514', null, 'loja Awin ativa exige ID do anunciante');

-- ── Gerar link: limite de 20 por dia ───────────────────────
select lives_ok($$select public.servidor_registrar_link('11111111-1111-1111-1111-111111111111',
  'aaaaaaaa-0000-0000-0000-000000000001', lpad(g::text, 16, 'k'), 'loja.example.com') from generate_series(1, 20) g$$,
  '20 links no dia são aceitos');
select is(public.servidor_registrar_link('11111111-1111-1111-1111-111111111111',
  'aaaaaaaa-0000-0000-0000-000000000001', 'kkkkkkkkkkkkkk21', 'loja.example.com'), null::uuid,
  '21º link no dia é bloqueado (sem clique)');
select throws_ok($$select public.servidor_registrar_link('22222222-2222-2222-2222-222222222222',
  (select id from public.stores where slug = 'shopee'), 'bbbbbbbbbbbbbbb1', 'shopee.com.br')$$,
  'P0002', null, 'loja desligada não gera link');
select is((select count(*)::int from public.clicks where origem = 'link' and offer_id is null), 20,
  'links gravados como cliques sem oferta');
select is((select count(*)::int from public.audit_log where evento = 'limite_links'), 1,
  'tentativa acima do limite fica registrada no log');
select throws_ok($$insert into public.clicks (codigo, user_id, store_id, cashback_pct, origem)
  values ('cccccccccccccccc', '11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-000000000001', 40, 'oferta')$$,
  '23514', null, 'clique de oferta exige oferta');
select throws_ok($$select public._log('teste', null, null, '{"url":"https://x"}')$$,
  '22023', null, 'log recusa dado sensível (url)');

-- ── Usuário comum não acessa funções de servidor nem o log ─
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","aal":"aal2"}', true);
select throws_ok($$select public.servidor_registrar_link(auth.uid(), 'aaaaaaaa-0000-0000-0000-000000000001', 'dddddddddddddddd', 'loja.example.com')$$,
  '42501', null, 'usuário não chama registrar_link direto (pularia o Turnstile)');
select throws_ok($$select public.servidor_log('falso', auth.uid(), null, '{}')$$, '42501', null, 'usuário não escreve no log');
select throws_ok($$insert into public.audit_log (evento) values ('falso')$$, '42501', null, 'usuário não insere no log');
select is_empty('select 1 from public.audit_log', 'usuário não lê o log');
select is_empty('select 1 from public.risk_flags', 'usuário não lê alertas de risco');

-- ── Pix único entre contas ─────────────────────────────────
select set_config('request.jwt.claims', format(
  '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated","aal":"aal1","amr":[{"method":"oauth","timestamp":%s}]}',
  extract(epoch from now())::bigint), true);
select is(public.alterar_chave_pix('12345678901'), null::timestamptz, 'mesma chave Pix em outra conta é recusada');
select is((select chave_pix from public.profiles where id = auth.uid()), null::text, 'chave de B continua vazia');

-- ── Importação item a item (admin com MFA) ─────────────────
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated","aal":"aal2"}', true);
select lives_ok($$select public.admin_importar_pedidos('aaaaaaaa-0000-0000-0000-000000000001', '[
  {"numero_pedido":"P1","item_ref":"I1","codigo_clique":"kkkkkkkkkkkkkkk1","valor_compra":100,"comissao":10,"status":"pendente"},
  {"numero_pedido":"P1","item_ref":"I2","codigo_clique":"kkkkkkkkkkkkkkk1","valor_compra":50,"comissao":5,"status":"pendente"}
]'); select public.admin_importar_pedidos('aaaaaaaa-0000-0000-0000-000000000001', '[
  {"numero_pedido":"P1","item_ref":"I1","codigo_clique":"kkkkkkkkkkkkkkk1","valor_compra":100,"comissao":10,"status":"pendente"},
  {"numero_pedido":"P1","item_ref":"I2","codigo_clique":"kkkkkkkkkkkkkkk1","valor_compra":50,"comissao":5,"status":"pendente"}
]')$$, 'mesmo relatório importado duas vezes');
select is((select count(*)::int from public.orders where numero_pedido = 'P1'), 2, 'um registro por item');
select results_eq($$select sum(valor) from public.ledger where user_id = '11111111-1111-1111-1111-111111111111'$$,
  $$values (6.00::numeric)$$, 'cada item creditado uma vez, com a comissão real (40% de R$ 15)');

-- Cancelamentos fora do normal → alerta.
select lives_ok($$select public.admin_importar_pedidos('aaaaaaaa-0000-0000-0000-000000000001', '[
  {"numero_pedido":"P2","codigo_clique":"kkkkkkkkkkkkkkk2","valor_compra":10,"comissao":1,"status":"cancelado"},
  {"numero_pedido":"P3","codigo_clique":"kkkkkkkkkkkkkkk3","valor_compra":10,"comissao":1,"status":"cancelado"},
  {"numero_pedido":"P4","codigo_clique":"kkkkkkkkkkkkkkk4","valor_compra":10,"comissao":1,"status":"cancelado"}
]')$$, 'importa 3 cancelamentos');
select is((select count(*)::int from public.risk_flags where user_id = '11111111-1111-1111-1111-111111111111' and tipo = 'cancelamentos'), 1,
  'alerta de cancelamentos criado (3 de 5)');

-- Comprovante: pedido do relatório com 2 itens, sem clique → aprovado liga os dois.
select lives_ok($$select public.admin_importar_pedidos('aaaaaaaa-0000-0000-0000-000000000001', '[
  {"numero_pedido":"P9","item_ref":"X","valor_compra":10,"comissao":10,"status":"confirmado"},
  {"numero_pedido":"P9","item_ref":"Y","valor_compra":10,"comissao":10,"status":"confirmado"}
]')$$, 'importa P9 sem clique');
reset role;
insert into public.claims (user_id, store_id, numero_pedido, cashback_pct)
values ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-000000000001', 'P9', 40);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated","aal":"aal2"}', true);
select public.admin_decidir_claim((select id from public.claims where numero_pedido = 'P9'), true);
select is((select count(*)::int from public.ledger l join public.orders o on o.id = l.order_id where o.numero_pedido = 'P9'), 2,
  'comprovante aprovado credita os itens que constam no relatório');

-- ── Saque com alerta exige revisão ─────────────────────────
select public.admin_marcar_comissao_recebida(array(select id from public.orders where numero_pedido = 'P1'));
reset role;
update public.app_config set valor = '5' where chave = 'risco_saque_valor';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","aal":"aal1"}', true);
select lives_ok('select public.solicitar_saque(5)', 'A pede saque de R$ 5');
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated","aal":"aal2"}', true);
select is((select count(*)::int from public.risk_flags where tipo = 'saque_alto'), 1, 'alerta de saque acima do limite');
select throws_ok($$select public.admin_decidir_saque((select id from public.withdrawals), 'aprovar')$$,
  'P0001', null, 'saque de usuário com alerta não é aprovado sem revisão');
select lives_ok($$select public.admin_decidir_saque((select id from public.withdrawals), 'aprovar', null, true)$$,
  'admin aprova marcando "revisei"');

-- ── Log sem dados sensíveis ────────────────────────────────
select is((select count(*)::int from public.audit_log where dados::text like '%12345678901%' or dados::text like '%http%'), 0,
  'log não contém chave Pix nem URL');

select * from finish();
rollback;
