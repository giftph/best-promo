-- Planos e limites de alertas.
begin;
select plan(11);

insert into auth.users (id, email, aud, role) values
  ('11111111-1111-1111-1111-111111111111', 'a@teste.local', 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'b@teste.local', 'authenticated', 'authenticated');
update public.profiles set plano = 'max' where id = '22222222-2222-2222-2222-222222222222';

select results_eq('select id::text, preco_centavos, cashback_pct, limite_alertas from public.plans order by ordem',
  $$values ('basico', 1490, 40.00::numeric(5,2), 3), ('plus', 1790, 60.00, 30), ('max', 2990, 70.00, null::int)$$,
  'planos e preços');
select is((select id::text from public.plans where destaque), 'plus', 'Plus em destaque');
select is((select valor from public.app_config where chave = 'pagamento_ativo'), 'false'::jsonb, 'pagamento desligado');

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is((select count(*)::int from public.plans), 3, 'anônimo vê os planos');
select throws_ok($$update public.app_config set valor = 'true' where chave = 'pagamento_ativo'$$,
  '42501', null, 'anônimo não liga o pagamento');

reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","aal":"aal1"}', true);
select lives_ok($$insert into public.alerts (termo) values ('tv'), ('fone'), ('notebook')$$, 'Básico cria 3 alertas');
select throws_ok($$insert into public.alerts (termo) values ('quarto')$$, 'BP403', null, 'Básico não cria o 4º alerta');
update public.app_config set valor = 'true' where chave = 'pagamento_ativo';  -- RLS: 0 linhas
select is((select valor from public.app_config where chave = 'pagamento_ativo'), 'false'::jsonb,
  'usuário não liga o pagamento (RLS ignora o update)');

select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated","aal":"aal1"}', true);
select lives_ok($$insert into public.alerts (termo, preco_desejado, antecipado) values ('tv', 1500, true)$$,
  'Max usa preço desejado e alerta antecipado');
select is((select count(*)::int from public.alerts), 1, 'B vê só os próprios alertas');
select throws_ok($$insert into public.alerts (termo, user_id) values ('x', '11111111-1111-1111-1111-111111111111')$$,
  '42501', null, 'B não cria alerta em nome de A');

select * from finish();
rollback;
