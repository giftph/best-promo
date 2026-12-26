-- Fase 6: comprovante (bucket privado) e saque por Pix com aprovação manual.
-- O app não movimenta dinheiro: o admin faz o Pix fora do app e marca como pago.

-- Configuração editável pelo admin.
create table public.app_config (
  chave   text primary key check (chave ~ '^[a-z0-9_]{2,60}$'),
  valor   jsonb not null,
  publico boolean not null default false
);
alter table public.app_config enable row level security;
revoke all on public.app_config from anon, authenticated;
grant select on public.app_config to anon, authenticated;
grant update (valor) on public.app_config to authenticated;
create policy app_config_select on public.app_config
  for select to anon, authenticated using (publico or (select public.is_admin()));
create policy app_config_update_admin on public.app_config
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

insert into public.app_config (chave, valor, publico) values
  ('saque_atraso_troca_pix_horas', '24', true),
  ('saque_minimo', '5', true),
  ('comprovantes_por_dia', '5', false);

create function public._config_num(p_chave text, p_padrao numeric)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce((select (valor #>> '{}')::numeric from public.app_config where chave = p_chave), p_padrao)
$$;
revoke execute on function public._config_num(text, numeric) from public, anon, authenticated;

-- ── Perfil: data da última troca de chave Pix ─────────────────────────
alter table public.profiles add column pix_alterada_em timestamptz;

create or replace function public.profiles_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') and (
       new.id              is distinct from old.id
    or new.plano           is distinct from old.plano
    or new.papel           is distinct from old.papel
    or new.chave_pix       is distinct from old.chave_pix
    or new.pix_alterada_em is distinct from old.pix_alterada_em
    or new.created_at      is distinct from old.created_at
  ) then
    raise exception 'campo protegido: alteração não permitida' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- ── Bucket privado de comprovantes ─────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('comprovantes', 'comprovantes', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Cada usuário só envia para a própria pasta (<uid>/arquivo). Sem UPDATE/DELETE: não sobrescreve.
create policy comprovantes_insert_own on storage.objects
  for insert to authenticated
  with check (bucket_id = 'comprovantes' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy comprovantes_select_own_admin on storage.objects
  for select to authenticated
  using (bucket_id = 'comprovantes'
         and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_admin())));

-- Usuário registra o comprovante. Crédito só sai se o pedido constar no relatório (admin_decidir_claim).
create function public.enviar_comprovante(p_store_id uuid, p_numero_pedido text, p_path text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_id  uuid;
  v_num text := trim(p_numero_pedido);
begin
  if v_uid is null then raise exception 'login necessário' using errcode = '42501'; end if;
  if v_num !~ '^[A-Za-z0-9._/-]{1,100}$' then
    raise exception 'número do pedido inválido' using errcode = '22023';
  end if;
  if p_path !~ ('^' || v_uid::text || '/[A-Za-z0-9._-]{1,100}$') then
    raise exception 'arquivo inválido' using errcode = '22023';
  end if;
  if not exists (select 1 from storage.objects where bucket_id = 'comprovantes' and name = p_path) then
    raise exception 'arquivo não encontrado' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.stores where id = p_store_id and ativa) then
    raise exception 'loja indisponível' using errcode = 'P0002';
  end if;
  if (select count(*) from public.claims
       where user_id = v_uid and created_at > now() - interval '1 day')
     >= public._config_num('comprovantes_por_dia', 5) then
    raise exception 'limite diário de comprovantes atingido' using errcode = 'BP429';
  end if;

  insert into public.claims (user_id, store_id, numero_pedido, comprovante_path, cashback_pct)
  values (v_uid, p_store_id, v_num, p_path, public._cashback_pct(v_uid))
  returning id into v_id;
  return v_id;
exception when unique_violation then
  raise exception 'este pedido já foi reivindicado' using errcode = '23505';
end;
$$;

revoke execute on function public.enviar_comprovante(uuid, text, text) from public, anon;
grant execute on function public.enviar_comprovante(uuid, text, text) to authenticated;

create function public.admin_decidir_claim(p_id uuid, p_aprovar boolean, p_motivo text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.claims;
  o public.orders;
begin
  if not public.is_admin() then raise exception 'apenas admin com MFA' using errcode = '42501'; end if;

  select * into c from public.claims where id = p_id and status = 'enviado' for update;
  if c.id is null then raise exception 'comprovante não encontrado ou já decidido' using errcode = 'P0002'; end if;

  if not p_aprovar then
    update public.claims set status = 'rejeitado', motivo = left(p_motivo, 300), decidido_em = now() where id = c.id;
    return;
  end if;

  select * into o from public.orders
   where store_id = c.store_id and numero_pedido = c.numero_pedido for update;
  if o.id is null then
    raise exception 'pedido não consta no relatório da loja' using errcode = 'P0002';
  end if;
  if o.user_id is not null and o.user_id <> c.user_id then
    raise exception 'pedido já vinculado a outro usuário' using errcode = '23505';
  end if;

  if o.user_id is null then
    update public.orders set user_id = c.user_id, cashback_pct = c.cashback_pct where id = o.id;
  end if;
  update public.claims set status = 'aprovado', motivo = left(p_motivo, 300), decidido_em = now() where id = c.id;
  perform public._reconciliar_pedido(o.id);
end;
$$;

revoke execute on function public.admin_decidir_claim(uuid, boolean, text) from public, anon;
grant execute on function public.admin_decidir_claim(uuid, boolean, text) to authenticated;

-- ── Saques ─────────────────────────────────────────────────────────────
create type public.saque_status as enum ('solicitado', 'aprovado', 'pago', 'rejeitado');

create table public.withdrawals (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null,  -- sem FK: registro financeiro sobrevive (pseudonimizado) à exclusão da conta
  valor       numeric(12, 2) not null check (valor > 0),
  chave_pix   text not null,
  status      public.saque_status not null default 'solicitado',
  liberado_em timestamptz not null default now(),
  motivo      text check (char_length(motivo) <= 300),
  created_at  timestamptz not null default now(),
  decidido_em timestamptz,
  pago_em     timestamptz
);

-- No máximo um saque em aberto por usuário (impede pedidos simultâneos).
create unique index withdrawals_um_aberto on public.withdrawals (user_id) where status in ('solicitado', 'aprovado');
create index withdrawals_status_idx on public.withdrawals (status, created_at);

alter table public.ledger add constraint ledger_withdrawal_fk
  foreign key (withdrawal_id) references public.withdrawals (id) on delete restrict;

alter table public.withdrawals enable row level security;
revoke all on public.withdrawals from anon, authenticated;
grant select on public.withdrawals to authenticated;
create policy withdrawals_select_own   on public.withdrawals for select to authenticated using (user_id = (select auth.uid()));
create policy withdrawals_select_admin on public.withdrawals for select to authenticated using ((select public.is_admin()));

create function public.solicitar_saque(p_valor numeric)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  p       public.profiles;
  v_disp  numeric;
  v_id    uuid;
  v_lib   timestamptz;
begin
  if v_uid is null then raise exception 'login necessário' using errcode = '42501'; end if;
  if p_valor is null or p_valor <> round(p_valor, 2) or p_valor < public._config_num('saque_minimo', 5) then
    raise exception 'valor inválido' using errcode = '22023';
  end if;

  -- Trava a linha do perfil: pedidos simultâneos do mesmo usuário são serializados.
  select * into p from public.profiles where id = v_uid for update;
  if p.chave_pix is null then raise exception 'cadastre uma chave Pix' using errcode = 'P0001'; end if;
  if exists (select 1 from public.withdrawals where user_id = v_uid and status in ('solicitado', 'aprovado')) then
    raise exception 'já existe um saque em andamento' using errcode = '23505';
  end if;

  select coalesce(sum(valor), 0) into v_disp from public.ledger where user_id = v_uid and conta = 'disponivel';
  if p_valor > v_disp then raise exception 'saldo disponível insuficiente' using errcode = 'P0001'; end if;

  v_lib := greatest(now(), coalesce(p.pix_alterada_em, '-infinity')
                         + make_interval(hours => public._config_num('saque_atraso_troca_pix_horas', 24)::int));

  insert into public.withdrawals (user_id, valor, chave_pix, liberado_em)
  values (v_uid, p_valor, p.chave_pix, v_lib)
  returning id into v_id;

  insert into public.ledger (user_id, conta, tipo, valor, withdrawal_id, chave)
  values (v_uid, 'disponivel', 'saque', -p_valor, v_id, 'saque:' || v_id);
  return v_id;
end;
$$;

revoke execute on function public.solicitar_saque(numeric) from public, anon;
grant execute on function public.solicitar_saque(numeric) to authenticated;

-- p_acao: 'aprovar' | 'pagar' | 'rejeitar'. 'pagar' = você já fez o Pix manualmente.
create function public.admin_decidir_saque(p_id uuid, p_acao text, p_motivo text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  w public.withdrawals;
begin
  if not public.is_admin() then raise exception 'apenas admin com MFA' using errcode = '42501'; end if;
  select * into w from public.withdrawals where id = p_id for update;
  if w.id is null then raise exception 'saque não encontrado' using errcode = 'P0002'; end if;

  if p_acao in ('aprovar', 'pagar') and now() < w.liberado_em then
    raise exception 'saque adiado até % (troca recente de chave Pix)', w.liberado_em using errcode = 'P0001';
  end if;

  if p_acao = 'aprovar' and w.status = 'solicitado' then
    update public.withdrawals set status = 'aprovado', decidido_em = now() where id = w.id;
  elsif p_acao = 'pagar' and w.status = 'aprovado' then
    update public.withdrawals set status = 'pago', pago_em = now() where id = w.id;
  elsif p_acao = 'rejeitar' and w.status in ('solicitado', 'aprovado') then
    update public.withdrawals set status = 'rejeitado', motivo = left(p_motivo, 300), decidido_em = now() where id = w.id;
    insert into public.ledger (user_id, conta, tipo, valor, withdrawal_id, chave)
    values (w.user_id, 'disponivel', 'saque_estorno', w.valor, w.id, 'saque_estorno:' || w.id);
  else
    raise exception 'ação % inválida para saque %', p_acao, w.status using errcode = '22023';
  end if;
end;
$$;

revoke execute on function public.admin_decidir_saque(uuid, text, text) from public, anon;
grant execute on function public.admin_decidir_saque(uuid, text, text) to authenticated;

-- Troca de chave Pix: exige login recente (≤ 5 min) e adia saques em aberto.
create function public.alterar_chave_pix(p_chave text)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_chave text := lower(trim(p_chave));
  v_login numeric;
  v_lib   timestamptz;
begin
  if v_uid is null then raise exception 'login necessário' using errcode = '42501'; end if;

  select max((x ->> 'timestamp')::numeric) into v_login
    from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]')) as x;
  if v_login is null or v_login < extract(epoch from now()) - 300 then
    raise exception 'entre novamente para trocar a chave Pix' using errcode = 'BP401';
  end if;

  if not (
       v_chave ~ '^\d{11}$'                                    -- CPF
    or v_chave ~ '^\d{14}$'                                    -- CNPJ
    or v_chave ~ '^\+55\d{10,11}$'                             -- telefone
    or (v_chave ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(v_chave) <= 77)  -- e-mail
    or v_chave ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' -- aleatória
  ) then
    raise exception 'chave Pix inválida' using errcode = '22023';
  end if;

  v_lib := now() + make_interval(hours => public._config_num('saque_atraso_troca_pix_horas', 24)::int);
  update public.profiles set chave_pix = v_chave, pix_alterada_em = now() where id = v_uid;
  update public.withdrawals set chave_pix = v_chave, liberado_em = greatest(liberado_em, v_lib)
   where user_id = v_uid and status in ('solicitado', 'aprovado');
  return v_lib;
end;
$$;

revoke execute on function public.alterar_chave_pix(text) from public, anon;
grant execute on function public.alterar_chave_pix(text) to authenticated;
