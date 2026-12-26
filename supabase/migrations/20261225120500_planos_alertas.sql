-- Fase 8: planos (pagamento desligado por configuração) e alertas com limite por plano.

create table public.plans (
  id                public.plano primary key,
  nome              text not null,
  preco_centavos    integer not null check (preco_centavos >= 0),
  cashback_pct      numeric(5, 2) not null check (cashback_pct between 0 and 100),
  limite_alertas    integer check (limite_alertas >= 0),  -- null = sem limite
  historico_preco   boolean not null default false,
  cupons            boolean not null default false,
  alerta_antecipado boolean not null default false,
  preco_desejado    boolean not null default false,
  bonus_indicacao   boolean not null default false,
  destaque          boolean not null default false,
  ordem             integer not null
);

alter table public.plans enable row level security;
revoke all on public.plans from anon, authenticated;
grant select on public.plans to anon, authenticated;
create policy plans_select_public on public.plans for select to anon, authenticated using (true);

insert into public.plans
  (id, nome, preco_centavos, cashback_pct, limite_alertas, historico_preco, cupons, alerta_antecipado, preco_desejado, bonus_indicacao, destaque, ordem)
values
  ('basico', 'Básico', 1490, 40, 3,    false, false, false, false, false, false, 1),
  ('plus',   'Plus',   1790, 60, 30,   true,  true,  false, false, false, true,  2),
  ('max',    'Max',    2990, 70, null, true,  true,  true,  true,  true,  false, 3);

-- Pagamento desligado. Ligar exige migration/decisão sua; nenhum gateway integrado.
insert into public.app_config (chave, valor, publico) values ('pagamento_ativo', 'false', true);

-- Agora o % vem do plano do usuário (gravado no clique/comprovante = plano na data).
create or replace function public._cashback_pct(p_user uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select pl.cashback_pct from public.profiles p join public.plans pl on pl.id = p.plano where p.id = p_user),
    (select cashback_pct from public.plans where id = 'basico')
  )
$$;

-- ── Alertas ────────────────────────────────────────────────────────────
create table public.alerts (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  termo          text not null check (char_length(termo) between 2 and 80),
  preco_desejado numeric(12, 2) check (preco_desejado > 0),
  antecipado     boolean not null default false,
  created_at     timestamptz not null default now()
);

create index alerts_user_idx on public.alerts (user_id);

alter table public.alerts enable row level security;
revoke all on public.alerts from anon, authenticated;
grant select, delete on public.alerts to authenticated;
grant insert (termo, preco_desejado, antecipado) on public.alerts to authenticated;

create policy alerts_select_own on public.alerts for select to authenticated using (user_id = (select auth.uid()));
create policy alerts_insert_own on public.alerts for insert to authenticated with check (user_id = (select auth.uid()));
create policy alerts_delete_own on public.alerts for delete to authenticated using (user_id = (select auth.uid()));

create function public.alerts_limite_plano()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  pl public.plans;
begin
  select pl2.* into pl from public.profiles p join public.plans pl2 on pl2.id = p.plano where p.id = new.user_id;
  if pl.id is null then raise exception 'perfil não encontrado' using errcode = 'P0002'; end if;

  -- Trava por usuário para a contagem não ser furada por inserções simultâneas.
  perform pg_advisory_xact_lock(hashtext('alerts:' || new.user_id::text));
  if pl.limite_alertas is not null
     and (select count(*) from public.alerts where user_id = new.user_id) >= pl.limite_alertas then
    raise exception 'limite de % alertas do plano %', pl.limite_alertas, pl.nome using errcode = 'BP403';
  end if;
  if new.preco_desejado is not null and not pl.preco_desejado then
    raise exception 'preço desejado é recurso do plano Max' using errcode = 'BP403';
  end if;
  if new.antecipado and not pl.alerta_antecipado then
    raise exception 'alerta antecipado é recurso do plano Max' using errcode = 'BP403';
  end if;
  return new;
end;
$$;

create trigger alerts_limite_plano before insert on public.alerts
  for each row execute function public.alerts_limite_plano();
