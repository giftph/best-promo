-- Fase 2: perfis de usuário.
-- Regras: RLS; usuário lê só o próprio perfil; não altera plano, papel nem chave_pix;
-- admin só é admin com MFA concluído (aal2), verificado no banco.

create type public.plano as enum ('basico', 'plus', 'max');
create type public.papel as enum ('usuario', 'admin');

create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  nome       text check (char_length(nome) between 1 and 80),
  plano      public.plano not null default 'basico',
  papel      public.papel not null default 'usuario',
  chave_pix  text check (char_length(chave_pix) between 1 and 140),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- Privilégios mínimos (o Supabase concede ALL por padrão a anon/authenticated).
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (nome) on public.profiles to authenticated;

-- Admin = papel admin E sessão com MFA (aal2). SECURITY DEFINER evita recursão de RLS.
create function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
     and exists (
       select 1 from public.profiles p
       where p.id = auth.uid() and p.papel = 'admin'
     );
$$;

revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

create policy profiles_select_own on public.profiles
  for select to authenticated
  using (id = (select auth.uid()));

create policy profiles_select_admin on public.profiles
  for select to authenticated
  using ((select public.is_admin()));

create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- Sem políticas de INSERT/DELETE: só o servidor cria/apaga perfis.

-- Defesa extra: mesmo que um GRANT seja aberto por engano, cliente não muda campos sensíveis.
create function public.profiles_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') and (
       new.id        is distinct from old.id
    or new.plano     is distinct from old.plano
    or new.papel     is distinct from old.papel
    or new.chave_pix is distinct from old.chave_pix
    or new.created_at is distinct from old.created_at
  ) then
    raise exception 'campo protegido: alteração não permitida' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_guard
  before update on public.profiles
  for each row execute function public.profiles_guard();

-- Cria o perfil no primeiro login (nome vindo do Google).
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, nome)
  values (
    new.id,
    left(nullif(trim(coalesce(new.raw_user_meta_data ->> 'full_name',
                              new.raw_user_meta_data ->> 'name', '')), ''), 80)
  );
  return new;
end;
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
