-- Fase 4: cliques rastreados.
-- Código aleatório sem dados pessoais. Só o servidor (Edge Function com service_role) grava.

create table public.clicks (
  id           uuid primary key default gen_random_uuid(),
  codigo       text not null unique check (codigo ~ '^[a-z0-9]{16}$'),
  user_id      uuid not null references auth.users (id) on delete cascade,
  offer_id     uuid not null references public.offers (id) on delete restrict,
  store_id     uuid not null references public.stores (id) on delete restrict,
  -- % do cashback do plano do usuário NA DATA DO CLIQUE.
  cashback_pct numeric(5, 2) not null check (cashback_pct between 0 and 100),
  created_at   timestamptz not null default now()
);

create index clicks_user_created_idx on public.clicks (user_id, created_at desc);

alter table public.clicks enable row level security;
revoke all on public.clicks from anon, authenticated;
grant select on public.clicks to authenticated;

create policy clicks_select_own on public.clicks
  for select to authenticated using (user_id = (select auth.uid()));
create policy clicks_select_admin on public.clicks
  for select to authenticated using ((select public.is_admin()));

-- % de cashback do usuário. Provisório (40%); a fase 8 substitui pela tabela de planos.
create function public._cashback_pct(p_user uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$ select 40.00::numeric $$;

revoke execute on function public._cashback_pct(uuid) from public, anon, authenticated;

-- Chamada só pela Edge Function (service_role). Valida oferta/loja, limita taxa e grava.
create function public.servidor_registrar_clique(p_user uuid, p_offer uuid, p_codigo text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store uuid;
  v_id    uuid;
begin
  select o.store_id into v_store
    from public.offers o join public.stores s on s.id = o.store_id
   where o.id = p_offer and o.ativa and s.ativa;
  if v_store is null then
    raise exception 'oferta indisponível' using errcode = 'P0002';
  end if;

  -- Limite: 20 cliques por minuto por usuário.
  if (select count(*) from public.clicks
       where user_id = p_user and created_at > now() - interval '1 minute') >= 20 then
    raise exception 'muitos cliques, tente em instantes' using errcode = 'BP429';
  end if;

  insert into public.clicks (codigo, user_id, offer_id, store_id, cashback_pct)
  values (p_codigo, p_user, p_offer, v_store, public._cashback_pct(p_user))
  returning id into v_id;
  return v_id;
end;
$$;

revoke execute on function public.servidor_registrar_clique(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.servidor_registrar_clique(uuid, uuid, text) to service_role;
