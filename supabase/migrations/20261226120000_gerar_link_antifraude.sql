-- Gerar link de afiliado + antifraude.
-- Regras: só lojas ativas; 20 links/usuário/dia; crédito só por item do relatório (uma vez);
-- chave Pix única entre contas; alertas de risco; log de auditoria sem dados sensíveis.

-- ── Configuração ───────────────────────────────────────────────────────
insert into public.app_config (chave, valor, publico) values
  ('links_por_dia', '20', true),
  ('risco_saque_valor', '500', false),
  ('risco_saques_30d', '4', false),
  ('risco_cancel_pct', '30', false),
  ('risco_cancel_min', '5', false),
  ('risco_limite_links_7d', '3', false),
  ('risco_claims_recusados_30d', '3', false),
  -- Hosts aceitos no link FINAL devolvido por cada rede. Vazio = bloqueado até o dono confirmar com link real.
  ('dominios_saida_shopee', '[]', false),
  ('dominios_saida_awin', '[]', false)
on conflict (chave) do nothing;

-- ── Lojas: rede, anunciante Awin e comissão média ─────────────────────
alter table public.stores
  add column rede text check (rede in ('shopee', 'awin', 'mercado-livre')),
  add column awin_mid bigint check (awin_mid > 0),
  add column comissao_padrao_pct numeric(5, 2) check (comissao_padrao_pct between 0 and 100);

update public.stores set rede = slug where slug in ('shopee', 'awin', 'mercado-livre');

-- Loja Awin só liga com o ID do anunciante.
alter table public.stores add constraint stores_awin_exige_mid
  check (not ativa or rede is distinct from 'awin' or awin_mid is not null);

-- ── Cliques: origem 'oferta' (vitrine) ou 'link' (gerado pelo usuário) ──
alter table public.clicks
  alter column offer_id drop not null,
  add column origem text not null default 'oferta' check (origem in ('oferta', 'link')),
  add column produto_host text check (char_length(produto_host) <= 253),
  add constraint clicks_oferta_exige_offer check (origem <> 'oferta' or offer_id is not null);

create index clicks_user_origem_idx on public.clicks (user_id, origem, created_at desc);

-- ── Pedidos: um crédito por ITEM do relatório ──────────────────────────
alter table public.orders add column item_ref text not null default '' check (char_length(item_ref) <= 100);
alter table public.orders drop constraint orders_pedido_unico_por_loja;
alter table public.orders add constraint orders_item_unico unique (store_id, numero_pedido, item_ref);

-- ── Chave Pix única entre contas ───────────────────────────────────────
create unique index profiles_chave_pix_unica on public.profiles (chave_pix) where chave_pix is not null;

-- ── Log de auditoria (sem URL completa, IP, Pix, tokens) ──────────────
create table public.audit_log (
  id         bigint generated always as identity primary key,
  evento     text not null check (evento ~ '^[a-z_]{3,40}$'),
  user_id    uuid,
  store_id   uuid,
  dados      jsonb not null default '{}' check (pg_column_size(dados) <= 2048),
  created_at timestamptz not null default now()
);
create index audit_log_evento_idx on public.audit_log (evento, created_at desc);
create index audit_log_user_idx on public.audit_log (user_id, created_at desc);

alter table public.audit_log enable row level security;
revoke all on public.audit_log from anon, authenticated;
grant select on public.audit_log to authenticated;
create policy audit_log_select_admin on public.audit_log for select to authenticated using ((select public.is_admin()));

-- Chaves proibidas em "dados" (defesa contra gravar dado sensível por engano).
create function public._log(p_evento text, p_user uuid, p_store uuid, p_dados jsonb default '{}')
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_dados ?| array['url', 'link', 'chave_pix', 'pix', 'token', 'ip', 'email', 'senha', 'secret'] then
    raise exception 'dado sensível no log' using errcode = '22023';
  end if;
  insert into public.audit_log (evento, user_id, store_id, dados) values (p_evento, p_user, p_store, coalesce(p_dados, '{}'));
end;
$$;
revoke execute on function public._log(text, uuid, uuid, jsonb) from public, anon, authenticated;

-- Para a Edge Function registrar eventos.
create function public.servidor_log(p_evento text, p_user uuid, p_store uuid, p_dados jsonb default '{}')
returns void language sql security definer set search_path = '' as
$$ select public._log(p_evento, p_user, p_store, p_dados) $$;
revoke execute on function public.servidor_log(text, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.servidor_log(text, uuid, uuid, jsonb) to service_role;

-- Retenção de 180 dias (pg_cron, gratuito no Supabase; ignorado onde não existir).
create function public._limpar_audit_log() returns void language sql security definer set search_path = '' as
$$ delete from public.audit_log where created_at < now() - interval '180 days' $$;
revoke execute on function public._limpar_audit_log() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('limpar-audit-log', '17 4 * * *', 'select public._limpar_audit_log()');
  end if;
end $$;

-- ── Alertas de risco ───────────────────────────────────────────────────
create table public.risk_flags (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null,
  tipo         text not null check (tipo in ('saque_alto', 'saques_frequentes', 'cancelamentos', 'limite_links', 'comprovantes_recusados')),
  detalhe      jsonb not null default '{}',
  created_at   timestamptz not null default now(),
  resolvido_em timestamptz,
  resolvido_por uuid
);
-- Um alerta aberto por tipo e usuário.
create unique index risk_flags_aberto on public.risk_flags (user_id, tipo) where resolvido_em is null;

alter table public.risk_flags enable row level security;
revoke all on public.risk_flags from anon, authenticated;
grant select on public.risk_flags to authenticated;
create policy risk_flags_select_admin on public.risk_flags for select to authenticated using ((select public.is_admin()));

create function public._sinalizar(p_user uuid, p_tipo text, p_detalhe jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.risk_flags (user_id, tipo, detalhe) values (p_user, p_tipo, p_detalhe)
  on conflict (user_id, tipo) where resolvido_em is null do nothing;
  perform public._log('alerta_risco', p_user, null, jsonb_build_object('tipo', p_tipo));
end $$;
revoke execute on function public._sinalizar(uuid, text, jsonb) from public, anon, authenticated;

create function public.admin_resolver_alerta(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'apenas admin com MFA' using errcode = '42501'; end if;
  update public.risk_flags set resolvido_em = now(), resolvido_por = auth.uid() where id = p_id and resolvido_em is null;
  perform public._log('alerta_resolvido', auth.uid(), null, jsonb_build_object('alerta', p_id));
end $$;
revoke execute on function public.admin_resolver_alerta(uuid) from public, anon;
grant execute on function public.admin_resolver_alerta(uuid) to authenticated;

-- ── Registro de link gerado (chamado só pela Edge Function) ───────────
create function public.servidor_registrar_link(p_user uuid, p_store uuid, p_codigo text, p_host text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lim int := public._config_num('links_por_dia', 20)::int;
  v_id  uuid;
begin
  if not exists (select 1 from public.stores where id = p_store and ativa and rede in ('shopee', 'awin')) then
    raise exception 'loja indisponível' using errcode = 'P0002';
  end if;

  -- Serializa por usuário para a contagem diária não ser furada por pedidos simultâneos.
  perform pg_advisory_xact_lock(hashtext('links:' || p_user::text));
  if (select count(*) from public.clicks
       where user_id = p_user and origem = 'link' and created_at > now() - interval '1 day') >= v_lim then
    perform public._log('limite_links', p_user, p_store, '{}');
    if (select count(*) from public.audit_log
         where evento = 'limite_links' and user_id = p_user and created_at > now() - interval '7 days')
       >= public._config_num('risco_limite_links_7d', 3) then
      perform public._sinalizar(p_user, 'limite_links', '{}');
    end if;
    -- Sem exceção: um erro desfaria o log e o alerta. NULL = limite atingido (Edge Function responde 429).
    return null;
  end if;

  insert into public.clicks (codigo, user_id, offer_id, store_id, cashback_pct, origem, produto_host)
  values (p_codigo, p_user, null, p_store, public._cashback_pct(p_user), 'link', lower(p_host))
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.servidor_registrar_link(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.servidor_registrar_link(uuid, uuid, text, text) to service_role;

-- Dados da loja para a Edge Function (inclui hosts de saída permitidos).
create function public.servidor_config_lojas()
returns table (id uuid, slug text, nome text, rede text, awin_mid bigint, dominios text[], comissao_padrao_pct numeric, dominios_saida text[])
language sql stable security definer set search_path = '' as $$
  select s.id, s.slug, s.nome, s.rede, s.awin_mid, s.dominios_permitidos, s.comissao_padrao_pct,
         coalesce(array(select jsonb_array_elements_text(c.valor)), '{}')
    from public.stores s
    left join public.app_config c on c.chave = 'dominios_saida_' || s.rede
   where s.ativa and s.rede in ('shopee', 'awin')
$$;
revoke execute on function public.servidor_config_lojas() from public, anon, authenticated;
grant execute on function public.servidor_config_lojas() to service_role;

-- ── Importação: item a item, comissão real, alerta de cancelamentos ───
-- Linhas: [{ numero_pedido, item_ref?, codigo_clique, valor_compra, comissao, status }]
create or replace function public.admin_importar_pedidos(p_store_id uuid, p_linhas jsonb)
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
  v_users  uuid[] := '{}';
  u        uuid;
  tot      int;
  canc     int;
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
      (store_id, numero_pedido, item_ref, click_id, user_id, valor_compra, comissao, cashback_pct, status)
    values (
      p_store_id,
      trim(r ->> 'numero_pedido'),
      coalesce(trim(r ->> 'item_ref'), ''),
      v_click.id,
      v_click.user_id,
      (r ->> 'valor_compra')::numeric,
      (r ->> 'comissao')::numeric,
      coalesce(v_click.cashback_pct, 0),
      (r ->> 'status')::public.pedido_status
    )
    on conflict (store_id, numero_pedido, item_ref) do update set
      valor_compra = excluded.valor_compra,
      comissao     = case when o.comissao_recebida_em is null then excluded.comissao else o.comissao end,
      status       = excluded.status,
      click_id     = coalesce(o.click_id, excluded.click_id),
      cashback_pct = case when o.user_id is null then excluded.cashback_pct else o.cashback_pct end,
      user_id      = coalesce(o.user_id, excluded.user_id)
    returning o.id, (o.xmax = 0) into v_id, v_novo;

    if v_novo then novos := novos + 1; else atualiz := atualiz + 1; end if;
    if v_click.id is null then sem_dono := sem_dono + 1; end if;
    if v_click.user_id is not null and not v_click.user_id = any (v_users) then
      v_users := v_users || v_click.user_id;
    end if;
    perform public._reconciliar_pedido(v_id);
  end loop;

  -- Cancelamentos fora do normal.
  foreach u in array v_users loop
    select count(*), count(*) filter (where status = 'cancelado') into tot, canc
      from public.orders where user_id = u;
    if tot >= public._config_num('risco_cancel_min', 5)
       and canc * 100 >= tot * public._config_num('risco_cancel_pct', 30) then
      perform public._sinalizar(u, 'cancelamentos', jsonb_build_object('pedidos', tot, 'cancelados', canc));
    end if;
  end loop;

  perform public._log('importacao', auth.uid(), p_store_id,
    jsonb_build_object('novos', novos, 'atualizados', atualiz, 'sem_clique', sem_dono));
  return jsonb_build_object('novos', novos, 'atualizados', atualiz, 'sem_clique', sem_dono);
end;
$$;

-- ── Comprovante: aprovar liga TODOS os itens do pedido (que constem no relatório) ──
create or replace function public.admin_decidir_claim(p_id uuid, p_aprovar boolean, p_motivo text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c   public.claims;
  oid uuid;
  n   int := 0;
begin
  if not public.is_admin() then raise exception 'apenas admin com MFA' using errcode = '42501'; end if;

  select * into c from public.claims where id = p_id and status = 'enviado' for update;
  if c.id is null then raise exception 'comprovante não encontrado ou já decidido' using errcode = 'P0002'; end if;

  if not p_aprovar then
    update public.claims set status = 'rejeitado', motivo = left(p_motivo, 300), decidido_em = now() where id = c.id;
    perform public._log('comprovante_recusado', c.user_id, c.store_id, '{}');
    if (select count(*) from public.claims
         where user_id = c.user_id and status = 'rejeitado' and decidido_em > now() - interval '30 days')
       >= public._config_num('risco_claims_recusados_30d', 3) then
      perform public._sinalizar(c.user_id, 'comprovantes_recusados', '{}');
    end if;
    return;
  end if;

  if not exists (select 1 from public.orders where store_id = c.store_id and numero_pedido = c.numero_pedido) then
    raise exception 'pedido não consta no relatório da loja' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.orders
              where store_id = c.store_id and numero_pedido = c.numero_pedido
                and user_id is not null and user_id <> c.user_id) then
    raise exception 'pedido já vinculado a outro usuário' using errcode = '23505';
  end if;

  for oid in
    update public.orders set user_id = c.user_id, cashback_pct = c.cashback_pct
     where store_id = c.store_id and numero_pedido = c.numero_pedido and user_id is null
    returning id
  loop
    perform public._reconciliar_pedido(oid);
    n := n + 1;
  end loop;

  update public.claims set status = 'aprovado', motivo = left(p_motivo, 300), decidido_em = now() where id = c.id;
  perform public._log('comprovante_aprovado', c.user_id, c.store_id, jsonb_build_object('itens', n));
end;
$$;

-- ── Saque: alertas de volume ───────────────────────────────────────────
create or replace function public.solicitar_saque(p_valor numeric)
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
  v_qtd   int;
begin
  if v_uid is null then raise exception 'login necessário' using errcode = '42501'; end if;
  if p_valor is null or p_valor <> round(p_valor, 2) or p_valor < public._config_num('saque_minimo', 5) then
    raise exception 'valor inválido' using errcode = '22023';
  end if;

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

  if p_valor >= public._config_num('risco_saque_valor', 500) then
    perform public._sinalizar(v_uid, 'saque_alto', jsonb_build_object('valor', p_valor));
  end if;
  select count(*) into v_qtd from public.withdrawals where user_id = v_uid and created_at > now() - interval '30 days';
  if v_qtd > public._config_num('risco_saques_30d', 4) then
    perform public._sinalizar(v_uid, 'saques_frequentes', jsonb_build_object('saques_30d', v_qtd));
  end if;

  perform public._log('saque_solicitado', v_uid, null, jsonb_build_object('valor', p_valor));
  return v_id;
end;
$$;

-- Aprovar/pagar saque de usuário com alerta aberto exige p_revisado = true.
drop function public.admin_decidir_saque(uuid, text, text);
create function public.admin_decidir_saque(p_id uuid, p_acao text, p_motivo text default null, p_revisado boolean default false)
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
  if p_acao in ('aprovar', 'pagar') and not coalesce(p_revisado, false)
     and exists (select 1 from public.risk_flags where user_id = w.user_id and resolvido_em is null) then
    raise exception 'usuário com alerta de risco aberto: revise antes de aprovar' using errcode = 'P0001';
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

  perform public._log('saque_' || p_acao, w.user_id, null,
    jsonb_build_object('valor', w.valor, 'revisado', coalesce(p_revisado, false)));
end;
$$;
revoke execute on function public.admin_decidir_saque(uuid, text, text, boolean) from public, anon;
grant execute on function public.admin_decidir_saque(uuid, text, text, boolean) to authenticated;

-- ── Troca de Pix: chave única (erro genérico, não revela a outra conta) ──
create or replace function public.alterar_chave_pix(p_chave text)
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
       v_chave ~ '^\d{11}$'
    or v_chave ~ '^\d{14}$'
    or v_chave ~ '^\+55\d{10,11}$'
    or (v_chave ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(v_chave) <= 77)
    or v_chave ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  ) then
    raise exception 'chave Pix inválida' using errcode = '22023';
  end if;

  begin
    update public.profiles set chave_pix = v_chave, pix_alterada_em = now() where id = v_uid;
  exception when unique_violation then
    -- Sem exceção para o log persistir. NULL = chave indisponível (mensagem genérica no app).
    perform public._log('pix_duplicado', v_uid, null, '{}');
    return null;
  end;

  v_lib := now() + make_interval(hours => public._config_num('saque_atraso_troca_pix_horas', 24)::int);
  update public.withdrawals set chave_pix = v_chave, liberado_em = greatest(liberado_em, v_lib)
   where user_id = v_uid and status in ('solicitado', 'aprovado');
  perform public._log('pix_alterado', v_uid, null, '{}');
  return v_lib;
end;
$$;
