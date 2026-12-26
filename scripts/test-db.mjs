// Roda as migrations e os testes de RLS num Postgres real embutido (PGlite), sem Docker.
// Simula a parte do Supabase que as políticas usam: papéis anon/authenticated,
// auth.uid(), auth.jwt() e os GRANTs padrão (permissivos) do Supabase.
// No Supabase real, os mesmos testes rodam com `npx supabase test db`.
import { PGlite } from '@electric-sql/pglite'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const migDir = join(root, 'supabase', 'migrations')
const testDir = join(root, 'supabase', 'tests')

const SHIM_SUPABASE = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create schema extensions;
create table auth.users (
  id uuid primary key, email text, aud text, role text,
  raw_user_meta_data jsonb not null default '{}', created_at timestamptz not null default now()
);
create function auth.jwt() returns jsonb language sql stable as
  $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
create function auth.role() returns text language sql stable as
  $$ select auth.jwt() ->> 'role' $$;
create schema storage;
create table storage.buckets (
  id text primary key, name text not null, public boolean not null default false,
  file_size_limit bigint, allowed_mime_types text[]
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id),
  name text not null, owner uuid, created_at timestamptz not null default now()
);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as
  $$ select (string_to_array(name, '/'))[1:cardinality(string_to_array(name, '/')) - 1] $$;
grant usage on schema storage to anon, authenticated, service_role;
grant all on storage.objects to anon, authenticated, service_role;
grant select on storage.buckets to anon, authenticated, service_role;
grant usage on schema auth, public, extensions to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;
-- Padrão do Supabase: tudo liberado; cada migration precisa restringir.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`

// Mini pgTAP: só o necessário. Funções que executam a consulta do teste são
// SECURITY INVOKER (rodam com o papel do teste, sob RLS); só o registro é DEFINER.
const SHIM_TAP = `
create schema tap;
grant usage on schema tap to public;
create table tap.results (n serial, ok boolean, descr text, diag text);
create table tap.planned (n int);
create function tap._rec(p_ok boolean, p_descr text, p_diag text default null) returns text
language plpgsql security definer set search_path = '' as $$
begin
  insert into tap.results (ok, descr, diag) values (p_ok, p_descr, p_diag);
  return case when p_ok then 'ok' else 'not ok' end || ' - ' || coalesce(p_descr, '');
end $$;
create function tap.plan(n int) returns text language plpgsql security definer set search_path = '' as $$
begin insert into tap.planned values (n); return '1..' || n; end $$;
create function tap.is(a anyelement, b anyelement, d text) returns text language sql as
  $$ select tap._rec(a is not distinct from b, d, format('obtido %s, esperado %s', a, b)) $$;
create function tap.isnt(a anyelement, b anyelement, d text) returns text language sql as
  $$ select tap._rec(a is distinct from b, d, format('obtido %s', a)) $$;
create function tap.results_eq(q text, esperado text, d text) returns text language plpgsql as $$
declare a text[]; b text[];
begin
  execute format('select coalesce(array_agg(x::text order by x::text), ''{}'') from (%s) x', q) into a;
  execute format('select coalesce(array_agg(x::text order by x::text), ''{}'') from (%s) x', esperado) into b;
  return tap._rec(a = b, d, format('obtido %s, esperado %s', a, b));
end $$;
create function tap.is_empty(q text, d text) returns text language plpgsql as $$
declare e boolean;
begin
  execute format('select exists (%s)', q) into e;
  return tap._rec(not e, d, 'consulta retornou linhas');
end $$;
create function tap.throws_ok(q text, estado text, msg text, d text) returns text language plpgsql as $$
begin
  execute q;
  return tap._rec(false, d, 'não gerou erro');
exception when others then
  return tap._rec(sqlstate = estado, d, format('erro %s: %s', sqlstate, sqlerrm));
end $$;
create function tap.lives_ok(q text, d text) returns text language plpgsql as $$
begin
  execute q;
  return tap._rec(true, d);
exception when others then
  return tap._rec(false, d, format('erro %s: %s', sqlstate, sqlerrm));
end $$;
create function tap.finish() returns setof text language sql as $$ select 'fim'::text $$;
grant execute on all functions in schema tap to public;
`

const db = new PGlite()
await db.exec(SHIM_SUPABASE)
await db.exec(SHIM_TAP)

for (const f of readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort()) {
  try {
    // pgtap não existe no PGlite; o mini-pgTAP acima substitui.
    await db.exec(readFileSync(join(migDir, f), 'utf8').replace(/create extension if not exists pgtap[^;]*;/gi, ''))
    console.log(`migration ok  ${f}`)
  } catch (e) {
    console.error(`migration FALHOU  ${f}\n  ${e.message}`)
    process.exit(1)
  }
}

let falhas = 0
for (const f of readdirSync(testDir).filter((f) => f.endsWith('.sql')).sort()) {
  const sql = readFileSync(join(testDir, f), 'utf8').replace(/rollback;\s*$/i, '')
  await db.exec('set search_path to public, tap, extensions')
  try {
    await db.exec(sql)
  } catch (e) {
    console.error(`\n${f}: ERRO no script: ${e.message}`)
    falhas++
    await db.exec('rollback').catch(() => {})
    continue
  }
  await db.exec('reset role')
  const { rows } = await db.query('select ok, descr, diag from tap.results order by n')
  const { rows: p } = await db.query('select n from tap.planned')
  await db.exec('rollback')
  console.log(`\n${f}`)
  for (const r of rows) {
    console.log(`  ${r.ok ? '✓' : '✗'} ${r.descr}${r.ok ? '' : `  → ${r.diag}`}`)
    if (!r.ok) falhas++
  }
  if (p[0] && p[0].n !== rows.length) {
    console.log(`  ✗ plano: esperado ${p[0].n} testes, rodaram ${rows.length}`)
    falhas++
  }
}

console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTodos os testes passaram.')
process.exit(falhas ? 1 : 0)
