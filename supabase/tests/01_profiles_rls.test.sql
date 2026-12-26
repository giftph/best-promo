-- Roda com: npx supabase test db   (requer Supabase local / Docker)
begin;
select plan(17);

-- Usuários: A, B e um admin. O trigger cria os perfis.
insert into auth.users (id, email, aud, role, raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111', 'a@teste.local', 'authenticated', 'authenticated', '{"full_name":"Usuária A"}'),
  ('22222222-2222-2222-2222-222222222222', 'b@teste.local', 'authenticated', 'authenticated', '{"full_name":"Usuário B"}'),
  ('33333333-3333-3333-3333-333333333333', 'adm@teste.local', 'authenticated', 'authenticated', '{"full_name":"Admin"}');

select is((select count(*)::int from public.profiles), 3, 'trigger criou 3 perfis');

-- Como servidor (postgres): promove o admin e dá uma chave Pix a B.
update public.profiles set papel = 'admin' where id = '33333333-3333-3333-3333-333333333333';
update public.profiles set chave_pix = 'b-pix' where id = '22222222-2222-2222-2222-222222222222';

-- ── Usuário A ──────────────────────────────────────────────
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","aal":"aal1"}', true);

select results_eq('select id from public.profiles',
  $$values ('11111111-1111-1111-1111-111111111111'::uuid)$$, 'A vê só o próprio perfil');
select is_empty($$select 1 from public.profiles where id = '22222222-2222-2222-2222-222222222222'$$,
  'A não vê o perfil de B');
select throws_ok($$update public.profiles set plano = 'max' where id = auth.uid()$$,
  '42501', null, 'A não altera o próprio plano');
select throws_ok($$update public.profiles set papel = 'admin' where id = auth.uid()$$,
  '42501', null, 'A não altera o próprio papel');
select throws_ok($$update public.profiles set chave_pix = 'x' where id = auth.uid()$$,
  '42501', null, 'A não altera chave_pix direto');
select throws_ok($$insert into public.profiles (id) values (gen_random_uuid())$$,
  '42501', null, 'A não cria perfis');
select throws_ok($$delete from public.profiles where id = auth.uid()$$,
  '42501', null, 'A não apaga perfis');
select lives_ok($$update public.profiles set nome = 'hack' where id = '22222222-2222-2222-2222-222222222222'$$,
  'update de A na linha de B não gera erro...');
select lives_ok($$update public.profiles set nome = 'Ana' where id = auth.uid()$$,
  'A altera o próprio nome');
select is(public.is_admin(), false, 'A não é admin');

-- ── Usuário B ──────────────────────────────────────────────
select set_config('request.jwt.claims',
  '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated","aal":"aal2"}', true);
select results_eq('select id from public.profiles',
  $$values ('22222222-2222-2222-2222-222222222222'::uuid)$$, 'B vê só o próprio perfil (mesmo com aal2)');
select is((select nome from public.profiles), 'Usuário B', '...e o nome de B continua intacto');

-- ── Anônimo ────────────────────────────────────────────────
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok('select * from public.profiles', '42501', null, 'anônimo não lê perfis');

-- ── Admin sem MFA (aal1) ───────────────────────────────────
reset role;
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated","aal":"aal1"}', true);
select is((select count(*)::int from public.profiles), 1, 'admin sem MFA vê só o próprio perfil');

-- ── Admin com MFA (aal2) ───────────────────────────────────
select set_config('request.jwt.claims',
  '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated","aal":"aal2"}', true);
select is((select count(*)::int from public.profiles), 3, 'admin com MFA vê todos');
select throws_ok($$update public.profiles set plano = 'max' where id = '11111111-1111-1111-1111-111111111111'$$,
  '42501', null, 'nem admin altera plano pelo cliente');

select * from finish();
rollback;
