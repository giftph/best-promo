-- Fase 3: lojas e ofertas.
-- Público lê ofertas ativas de lojas ativas. Só admin (aal2) escreve.
-- O link de afiliado fica em tabela separada, legível só por admin/servidor,
-- para que o clique passe obrigatoriamente pela Edge Function (fase 4).

create function public.dominios_validos(d text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(bool_and(x ~ '^([a-z0-9-]+\.)+[a-z]{2,}$' and char_length(x) <= 253), true)
  from unnest(d) as x;
$$;

create table public.stores (
  id                  uuid primary key default gen_random_uuid(),
  slug                text not null unique check (slug ~ '^[a-z0-9-]{2,40}$'),
  nome                text not null check (char_length(nome) between 1 and 80),
  ativa               boolean not null default false,
  dominios_permitidos text[] not null default '{}'
                      check (cardinality(dominios_permitidos) <= 20
                             and public.dominios_validos(dominios_permitidos)),
  -- Loja só liga com ao menos um domínio permitido para redirecionamento.
  constraint stores_ativa_exige_dominio check (not ativa or cardinality(dominios_permitidos) > 0),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create table public.offers (
  id                    uuid primary key default gen_random_uuid(),
  store_id              uuid not null references public.stores (id) on delete restrict,
  titulo                text not null check (char_length(titulo) between 3 and 200),
  imagem_url            text check (imagem_url ~ '^https://' and char_length(imagem_url) <= 2048),
  preco                 numeric(12, 2) not null check (preco > 0),
  preco_antigo          numeric(12, 2) check (preco_antigo is null or preco_antigo > preco),
  -- Comissão estimada em % do preço (ex.: 8.00 = 8%).
  comissao_estimada_pct numeric(5, 2) not null check (comissao_estimada_pct between 0 and 100),
  desconto_pct          integer generated always as (
                          case when preco_antigo is null then 0
                               else floor((1 - preco / preco_antigo) * 100)::integer end
                        ) stored,
  ativa                 boolean not null default true,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create index offers_store_idx on public.offers (store_id) where ativa;
create index offers_created_idx on public.offers (created_at desc) where ativa;

create table public.offer_links (
  offer_id      uuid primary key references public.offers (id) on delete cascade,
  link_afiliado text not null check (link_afiliado ~ '^https://' and char_length(link_afiliado) <= 2048),
  updated_at    timestamptz not null default now()
);

alter table public.stores      enable row level security;
alter table public.offers      enable row level security;
alter table public.offer_links enable row level security;

revoke all on public.stores, public.offers, public.offer_links from anon, authenticated;
grant select on public.stores, public.offers to anon, authenticated;
grant insert, update on public.stores to authenticated;
grant insert, update, delete on public.offers to authenticated;
grant select, insert, update, delete on public.offer_links to authenticated;

-- stores
create policy stores_select_public on public.stores
  for select to anon, authenticated using (ativa);
create policy stores_select_admin on public.stores
  for select to authenticated using ((select public.is_admin()));
create policy stores_insert_admin on public.stores
  for insert to authenticated with check ((select public.is_admin()));
create policy stores_update_admin on public.stores
  for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- offers
create policy offers_select_public on public.offers
  for select to anon, authenticated
  using (ativa and exists (select 1 from public.stores s where s.id = store_id and s.ativa));
create policy offers_select_admin on public.offers
  for select to authenticated using ((select public.is_admin()));
create policy offers_insert_admin on public.offers
  for insert to authenticated with check ((select public.is_admin()));
create policy offers_update_admin on public.offers
  for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy offers_delete_admin on public.offers
  for delete to authenticated using ((select public.is_admin()));

-- offer_links: só admin
create policy offer_links_admin on public.offer_links
  for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- updated_at
create function public.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end; $$;

create trigger stores_touch      before update on public.stores      for each row execute function public.touch_updated_at();
create trigger offers_touch      before update on public.offers      for each row execute function public.touch_updated_at();
create trigger offer_links_touch before update on public.offer_links for each row execute function public.touch_updated_at();

-- Salva oferta + link numa transação. Valida admin no servidor.
create function public.admin_salvar_oferta(
  p_id                    uuid,
  p_store_id              uuid,
  p_titulo                text,
  p_imagem_url            text,
  p_preco                 numeric,
  p_preco_antigo          numeric,
  p_comissao_estimada_pct numeric,
  p_link_afiliado         text,
  p_ativa                 boolean
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'apenas admin com MFA' using errcode = '42501';
  end if;

  if p_id is null then
    insert into public.offers (store_id, titulo, imagem_url, preco, preco_antigo, comissao_estimada_pct, ativa)
    values (p_store_id, trim(p_titulo), nullif(trim(p_imagem_url), ''), p_preco, p_preco_antigo,
            p_comissao_estimada_pct, coalesce(p_ativa, true))
    returning id into v_id;
  else
    update public.offers
       set store_id = p_store_id, titulo = trim(p_titulo), imagem_url = nullif(trim(p_imagem_url), ''),
           preco = p_preco, preco_antigo = p_preco_antigo,
           comissao_estimada_pct = p_comissao_estimada_pct, ativa = coalesce(p_ativa, true)
     where id = p_id
    returning id into v_id;
    if v_id is null then
      raise exception 'oferta não encontrada' using errcode = 'P0002';
    end if;
  end if;

  insert into public.offer_links (offer_id, link_afiliado)
  values (v_id, trim(p_link_afiliado))
  on conflict (offer_id) do update set link_afiliado = excluded.link_afiliado;

  return v_id;
end;
$$;

revoke execute on function public.admin_salvar_oferta(uuid, uuid, text, text, numeric, numeric, numeric, text, boolean) from public, anon;
grant execute on function public.admin_salvar_oferta(uuid, uuid, text, text, numeric, numeric, numeric, text, boolean) to authenticated;

-- Lojas iniciais: todas desligadas. Domínios vazios até você confirmar cada um.
-- Amazon fora por regra do projeto.
insert into public.stores (slug, nome, ativa) values
  ('shopee', 'Shopee', false),
  ('awin', 'Awin', false),
  ('mercado-livre', 'Mercado Livre', false);
