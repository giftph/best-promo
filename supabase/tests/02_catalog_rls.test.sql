-- Roda com: npx supabase test db   (requer Supabase local / Docker)
begin;
select plan(14);

insert into auth.users (id, email, aud, role, raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111', 'a@teste.local', 'authenticated', 'authenticated', '{}'),
  ('33333333-3333-3333-3333-333333333333', 'adm@teste.local', 'authenticated', 'authenticated', '{}');
update public.profiles set papel = 'admin' where id = '33333333-3333-3333-3333-333333333333';

select is((select count(*)::int from public.stores where slug in ('shopee','awin','mercado-livre') and not ativa), 3,
  'Shopee, Awin e Mercado Livre começam desligadas');
select is((select count(*)::int from public.stores where slug ilike '%amazon%' or nome ilike '%amazon%'), 0,
  'Amazon não existe');
select throws_ok($$update public.stores set ativa = true where slug = 'shopee'$$,
  '23514', null, 'loja não liga sem domínio permitido');

-- Loja ativa de teste + ofertas (como servidor).
insert into public.stores (id, slug, nome, ativa, dominios_permitidos)
values ('aaaaaaaa-0000-0000-0000-000000000001', 'loja-teste', 'Loja Teste', true, '{loja.example.com}');
insert into public.offers (id, store_id, titulo, preco, preco_antigo, comissao_estimada_pct) values
  ('bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Oferta visível', 50, 100, 10),
  ('bbbbbbbb-0000-0000-0000-000000000002', (select id from public.stores where slug = 'shopee'), 'Oferta de loja desligada', 10, null, 5);
insert into public.offers (id, store_id, titulo, preco, comissao_estimada_pct, ativa) values
  ('bbbbbbbb-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000001', 'Oferta inativa', 10, 5, false);
insert into public.offer_links (offer_id, link_afiliado)
values ('bbbbbbbb-0000-0000-0000-000000000001', 'https://loja.example.com/p/1');

select is((select desconto_pct from public.offers where id = 'bbbbbbbb-0000-0000-0000-000000000001'), 50,
  'desconto calculado');

-- ── Anônimo ────────────────────────────────────────────────
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select results_eq('select titulo from public.offers',
  $$values ('Oferta visível'::text)$$, 'anônimo vê só ofertas ativas de lojas ativas');
select results_eq('select slug from public.stores', $$values ('loja-teste'::text)$$,
  'anônimo vê só lojas ativas');
select throws_ok('select * from public.offer_links', '42501', null, 'anônimo não lê links de afiliado');

-- ── Usuário comum ──────────────────────────────────────────
reset role;
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","aal":"aal2"}', true);
select is_empty('select * from public.offer_links', 'usuário não lê links de afiliado');
select throws_ok($$insert into public.offers (store_id, titulo, preco, comissao_estimada_pct)
                  values ('aaaaaaaa-0000-0000-0000-000000000001', 'hack', 1, 1)$$,
  '42501', null, 'usuário não cria oferta');
select throws_ok($$select public.admin_salvar_oferta(null, 'aaaaaaaa-0000-0000-0000-000000000001',
                  'hack', null, 1, null, 1, 'https://x.example.com', true)$$,
  '42501', null, 'usuário não usa a RPC de admin');

-- ── Admin sem MFA ──────────────────────────────────────────
select set_config('request.jwt.claims',
  '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$select public.admin_salvar_oferta(null, 'aaaaaaaa-0000-0000-0000-000000000001',
                  'Nova', null, 1, null, 1, 'https://loja.example.com/p/2', true)$$,
  '42501', null, 'admin sem MFA não escreve');

-- ── Admin com MFA ──────────────────────────────────────────
select set_config('request.jwt.claims',
  '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated","aal":"aal2"}', true);
select isnt((select public.admin_salvar_oferta(null, 'aaaaaaaa-0000-0000-0000-000000000001',
                  'Nova oferta', null, 20, 40, 8, 'https://loja.example.com/p/2', true)), null,
  'admin com MFA cria oferta + link');
select is((select count(*)::int from public.offers), 4, 'admin com MFA vê todas as ofertas');
select is((select count(*)::int from public.offer_links), 2, 'admin com MFA lê links');

select * from finish();
rollback;
