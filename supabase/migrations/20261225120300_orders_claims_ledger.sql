-- Fase 5: pedidos, reivindicações e ledger.
-- Saldo = soma do ledger. Ledger só aceita INSERT feito pelo servidor; UPDATE/DELETE bloqueados.
-- Idempotência: pedido único por loja e lançamentos calculados por diferença (reconciliação),
-- então importar o mesmo relatório duas vezes não gera saldo duplicado.

create type public.pedido_status as enum ('pendente', 'confirmado', 'cancelado');
create type public.ledger_conta  as enum ('pendente', 'disponivel');
create type public.ledger_tipo   as enum ('compra', 'ajuste', 'liberacao', 'estorno', 'saque', 'saque_estorno');
create type public.claim_status  as enum ('enviado', 'aprovado', 'rejeitado');

create table public.orders (
  id                   uuid primary key default gen_random_uuid(),
  store_id             uuid not null references public.stores (id) on delete restrict,
  numero_pedido        text not null check (char_length(numero_pedido) between 1 and 100),
  click_id             uuid references public.clicks (id) on delete set null,
  -- Sem FK: se a conta for excluída, o registro financeiro fica pseudonimizado.
  user_id              uuid,
  valor_compra         numeric(12, 2) check (valor_compra >= 0),
  comissao             numeric(12, 2) not null check (comissao >= 0),
  cashback_pct         numeric(5, 2) not null default 0 check (cashback_pct between 0 and 100),
  cashback             numeric(12, 2) generated always as (floor(comissao * cashback_pct) / 100) stored,
  status               public.pedido_status not null,
  comissao_recebida_em timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint orders_pedido_unico_por_loja unique (store_id, numero_pedido)
);

create index orders_user_idx on public.orders (user_id);

create table public.ledger (
  id            bigint generated always as identity primary key,
  user_id       uuid not null,
  conta         public.ledger_conta not null,
  tipo          public.ledger_tipo not null,
  valor         numeric(12, 2) not null check (valor <> 0),
  order_id      uuid references public.orders (id) on delete restrict,
  withdrawal_id uuid,
  chave         text not null unique,
  created_at    timestamptz not null default now()
);

create index ledger_user_idx on public.ledger (user_id, created_at desc);

create table public.claims (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users (id) on delete cascade,
  store_id         uuid not null references public.stores (id) on delete restrict,
  numero_pedido    text not null check (char_length(numero_pedido) between 1 and 100),
  comprovante_path text check (char_length(comprovante_path) <= 300),
  cashback_pct     numeric(5, 2) not null check (cashback_pct between 0 and 100),
  status           public.claim_status not null default 'enviado',
  motivo           text check (char_length(motivo) <= 300),
  created_at       timestamptz not null default now(),
  decidido_em      timestamptz
);

create unique index claims_pedido_ativo on public.claims (store_id, numero_pedido) where status <> 'rejeitado';
create index claims_user_idx on public.claims (user_id, created_at desc);

alter table public.orders enable row level security;
alter table public.ledger enable row level security;
alter table public.claims enable row level security;

revoke all on public.orders, public.ledger, public.claims from anon, authenticated;
grant select on public.orders, public.ledger, public.claims to authenticated;

create policy orders_select_own   on public.orders for select to authenticated using (user_id = (select auth.uid()));
create policy orders_select_admin on public.orders for select to authenticated using ((select public.is_admin()));
create policy ledger_select_own   on public.ledger for select to authenticated using (user_id = (select auth.uid()));
create policy ledger_select_admin on public.ledger for select to authenticated using ((select public.is_admin()));
create policy claims_select_own   on public.claims for select to authenticated using (user_id = (select auth.uid()));
create policy claims_select_admin on public.claims for select to authenticated using ((select public.is_admin()));

create trigger orders_touch before update on public.orders for each row execute function public.touch_updated_at();

-- Ledger imutável, inclusive para service_role e postgres.
create function public.ledger_imutavel()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'ledger é somente inserção' using errcode = '42501';
end; $$;

create trigger ledger_sem_update   before update or delete on public.ledger for each row execute function public.ledger_imutavel();
create trigger ledger_sem_truncate before truncate on public.ledger for each statement execute function public.ledger_imutavel();
revoke update, delete, truncate on public.ledger from service_role;

-- Reconciliação: calcula o saldo que o pedido DEVERIA ter em cada conta e lança só a diferença.
create function public._reconciliar_pedido(p_order uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  o      public.orders;
  alvo_p numeric; alvo_d numeric;
  cur_p  numeric; cur_d  numeric;
  n      int;
  t      public.ledger_tipo;
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null or o.user_id is null then return; end if;

  alvo_p := case when o.status <> 'cancelado' and o.comissao_recebida_em is null     then o.cashback else 0 end;
  alvo_d := case when o.status <> 'cancelado' and o.comissao_recebida_em is not null then o.cashback else 0 end;

  select coalesce(sum(valor) filter (where conta = 'pendente'), 0),
         coalesce(sum(valor) filter (where conta = 'disponivel'), 0),
         count(*)
    into cur_p, cur_d, n
    from public.ledger where order_id = o.id;

  t := case
         when o.status = 'cancelado' then 'estorno'
         when o.comissao_recebida_em is not null and alvo_d <> cur_d then 'liberacao'
         when n = 0 then 'compra'
         else 'ajuste'
       end;

  if alvo_p <> cur_p then
    insert into public.ledger (user_id, conta, tipo, valor, order_id, chave)
    values (o.user_id, 'pendente', t, alvo_p - cur_p, o.id, format('pedido:%s:%s', o.id, n));
    n := n + 1;
  end if;
  if alvo_d <> cur_d then
    insert into public.ledger (user_id, conta, tipo, valor, order_id, chave)
    values (o.user_id, 'disponivel', t, alvo_d - cur_d, o.id, format('pedido:%s:%s', o.id, n));
  end if;
end;
$$;

revoke execute on function public._reconciliar_pedido(uuid) from public, anon, authenticated;

-- Importação (linhas já normalizadas pelo Admin a partir do CSV da loja):
-- [{ "numero_pedido": "...", "codigo_clique": "...", "valor_compra": 0, "comissao": 0,
--    "status": "pendente|confirmado|cancelado" }]
create function public.admin_importar_pedidos(p_store_id uuid, p_linhas jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r        jsonb;
  v_click  public.clicks;
  v_id     uuid;
  v_novo   boolean;
  novos    int := 0;
  atualiz  int := 0;
  sem_dono int := 0;
begin
  if not public.is_admin() then
    raise exception 'apenas admin com MFA' using errcode = '42501';
  end if;
  if jsonb_typeof(p_linhas) is distinct from 'array' or jsonb_array_length(p_linhas) > 5000 then
    raise exception 'linhas inválidas (máx. 5000)' using errcode = '22023';
  end if;
  if not exists (select 1 from public.stores where id = p_store_id) then
    raise exception 'loja inexistente' using errcode = 'P0002';
  end if;

  for r in select * from jsonb_array_elements(p_linhas) loop
    v_click := null;
    select * into v_click from public.clicks
     where codigo = r ->> 'codigo_clique' and store_id = p_store_id;

    insert into public.orders as o
      (store_id, numero_pedido, click_id, user_id, valor_compra, comissao, cashback_pct, status)
    values (
      p_store_id,
      trim(r ->> 'numero_pedido'),
      v_click.id,
      v_click.user_id,
      (r ->> 'valor_compra')::numeric,
      (r ->> 'comissao')::numeric,
      coalesce(v_click.cashback_pct, 0),
      (r ->> 'status')::public.pedido_status
    )
    on conflict (store_id, numero_pedido) do update set
      valor_compra = excluded.valor_compra,
      -- Comissão já recebida não muda mais.
      comissao     = case when o.comissao_recebida_em is null then excluded.comissao else o.comissao end,
      status       = excluded.status,
      click_id     = coalesce(o.click_id, excluded.click_id),
      cashback_pct = case when o.user_id is null then excluded.cashback_pct else o.cashback_pct end,
      user_id      = coalesce(o.user_id, excluded.user_id)
    returning o.id, (o.xmax = 0) into v_id, v_novo;

    if v_novo then novos := novos + 1; else atualiz := atualiz + 1; end if;
    if v_click.id is null then sem_dono := sem_dono + 1; end if;
    perform public._reconciliar_pedido(v_id);
  end loop;

  return jsonb_build_object('novos', novos, 'atualizados', atualiz, 'sem_clique', sem_dono);
end;
$$;

revoke execute on function public.admin_importar_pedidos(uuid, jsonb) from public, anon;
grant execute on function public.admin_importar_pedidos(uuid, jsonb) to authenticated;

-- Você marca a comissão como recebida → cashback passa de pendente para disponível.
create function public.admin_marcar_comissao_recebida(p_ids uuid[])
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  n    int := 0;
begin
  if not public.is_admin() then
    raise exception 'apenas admin com MFA' using errcode = '42501';
  end if;
  for v_id in
    update public.orders set comissao_recebida_em = now()
     where id = any (p_ids) and status <> 'cancelado' and comissao_recebida_em is null
    returning id
  loop
    perform public._reconciliar_pedido(v_id);
    n := n + 1;
  end loop;
  return n;
end;
$$;

revoke execute on function public.admin_marcar_comissao_recebida(uuid[]) from public, anon;
grant execute on function public.admin_marcar_comissao_recebida(uuid[]) to authenticated;

-- Saldo do usuário logado (RLS do ledger garante que é só o dele).
create function public.meu_saldo()
returns table (pendente numeric, disponivel numeric)
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(sum(valor) filter (where conta = 'pendente'), 0),
         coalesce(sum(valor) filter (where conta = 'disponivel'), 0)
    from public.ledger
   where user_id = auth.uid();
$$;

revoke execute on function public.meu_saldo() from public, anon;
grant execute on function public.meu_saldo() to authenticated;
