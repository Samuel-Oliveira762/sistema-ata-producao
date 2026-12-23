-- =====================================================================
-- Sistema de Atas de Produção — esquema do banco (Supabase / Postgres)
--
-- Como usar: Supabase > SQL Editor > New query > cole este arquivo > Run.
-- Pode ser executado de novo sem erro (usa "if not exists" / "or replace").
--
-- Segurança por padrão:
--   * ninguém sem login enxerga nada;
--   * quem se cadastra nasce INATIVO (exceto o primeiro usuário, que vira admin);
--   * papéis: admin (tudo), editor (importa, edita), leitor (só consulta).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Funções utilitárias
-- ---------------------------------------------------------------------

-- Data de hoje no fuso de São Paulo (evita o "dia errado" à noite com UTC).
create or replace function public.hoje_sp()
returns date
language sql
stable
as $$
  select (now() at time zone 'America/Sao_Paulo')::date
$$;

-- ---------------------------------------------------------------------
-- Usuários (perfis ligados ao login do Supabase)
-- ---------------------------------------------------------------------

create table if not exists public.perfis (
  id         uuid primary key references auth.users(id) on delete cascade,
  email      text,
  nome       text not null default '',
  papel      text not null default 'leitor' check (papel in ('admin', 'editor', 'leitor')),
  ativo      boolean not null default false,
  criado_em  timestamptz not null default now()
);

-- Funções de papel. SECURITY DEFINER para não entrar em recursão com a RLS de "perfis".
create or replace function public.papel_atual()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select papel from public.perfis where id = auth.uid() and ativo
$$;

create or replace function public.eh_usuario()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.perfis where id = auth.uid() and ativo)
$$;

create or replace function public.eh_editor()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.perfis where id = auth.uid() and ativo and papel in ('editor', 'admin'))
$$;

create or replace function public.eh_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.perfis where id = auth.uid() and ativo and papel = 'admin')
$$;

-- Ao criar um login: cria o perfil. O primeiro usuário do sistema vira admin ativo;
-- os demais nascem leitores INATIVOS até um admin ativá-los.
create or replace function public.criar_perfil_novo_usuario()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_primeiro boolean;
begin
  select not exists (select 1 from public.perfis) into v_primeiro;

  insert into public.perfis (id, email, nome, papel, ativo)
  values (
    new.id,
    new.email,
    coalesce(nullif(new.raw_user_meta_data ->> 'nome', ''), split_part(coalesce(new.email, ''), '@', 1)),
    case when v_primeiro then 'admin' else 'leitor' end,
    v_primeiro
  );
  return new;
end
$$;

drop trigger if exists trg_novo_usuario on auth.users;
create trigger trg_novo_usuario
  after insert on auth.users
  for each row execute function public.criar_perfil_novo_usuario();

-- ---------------------------------------------------------------------
-- Equipe (quem participa das reuniões; não precisa ter login)
-- ---------------------------------------------------------------------

create table if not exists public.participantes (
  id        uuid primary key default gen_random_uuid(),
  nome      text not null check (length(trim(nome)) > 0),
  cargo     text not null default '',
  ativo     boolean not null default true,
  criado_em timestamptz not null default now()
);
create unique index if not exists participantes_nome_unico on public.participantes (lower(trim(nome)));

-- ---------------------------------------------------------------------
-- Importações da planilha e ordens de produção (OP)
-- ---------------------------------------------------------------------

create table if not exists public.importacoes (
  id              uuid primary key default gen_random_uuid(),
  arquivo         text not null default '',
  total_registros integer not null default 0,
  importado_por   uuid default auth.uid() references public.perfis(id) on delete set null,
  importado_em    timestamptz not null default now()
);

-- Código da OP: OP + mês (01-12) + ano (2 dígitos) + sequência do mês (3 dígitos).
-- Exemplo: OP1226049 = 49ª OP de dezembro de 2026.
create table if not exists public.ordens_producao (
  op                   text primary key
                       check (op ~ '^OP(0[1-9]|1[0-2])[0-9]{2}[0-9]{3}$'),
  mes                  smallint generated always as (substring(op from 3 for 2)::smallint) stored,
  ano                  smallint generated always as ((2000 + substring(op from 5 for 2)::int)::smallint) stored,
  sequencia            integer  generated always as (substring(op from 7 for 3)::int) stored,
  cliente              text not null default '',
  data_entrada         date,
  entrega              date,
  lead                 text not null default '',
  produto              text not null default '',
  descricao            text not null default '',
  planejado            numeric not null default 0,
  realizado            numeric not null default 0,
  saldo                numeric not null default 0,
  percentual           numeric not null default 0,
  setores              text not null default '',
  ultima_importacao_id uuid references public.importacoes(id) on delete set null,
  -- false = a OP não veio na última planilha (provavelmente concluída/entregue).
  -- Nunca apagamos: o histórico das atas continua consistente.
  na_ultima_importacao boolean not null default true,
  criado_em            timestamptz not null default now(),
  atualizado_em        timestamptz not null default now()
);
create index if not exists ordens_producao_ativas on public.ordens_producao (na_ultima_importacao, entrega);

-- Plano de ação por OP (a antiga "memória por OP").
create table if not exists public.acoes_op (
  op                      text primary key references public.ordens_producao(op) on delete cascade,
  plano_acao              text not null default '',
  responsavel_id          uuid references public.participantes(id) on delete set null,
  prazo                   date,
  status_acao             text not null default '' check (status_acao in ('', 'pendente', 'em_andamento', 'concluida')),
  observacoes             text not null default '',
  antecipacao_cliente     boolean not null default false,
  detalhes_antecipacao    text not null default '',
  data_solicitada_cliente date,
  replanejado_quantidade  numeric,
  prazo_replanejado       date,
  atualizado_em           timestamptz not null default now(),
  atualizado_por          uuid references public.perfis(id) on delete set null
);

-- ---------------------------------------------------------------------
-- Atas
-- ---------------------------------------------------------------------

create table if not exists public.atas (
  id             uuid primary key default gen_random_uuid(),
  assunto        text not null default '',
  data_reuniao   date not null,
  inicio         time,
  fim            time,
  responsavel_id uuid references public.participantes(id) on delete set null,
  observacoes    text,
  criado_por     uuid default auth.uid() references public.perfis(id) on delete set null,
  criado_em      timestamptz not null default now()
);
create index if not exists atas_por_data on public.atas (data_reuniao desc);

create table if not exists public.ata_presencas (
  ata_id          uuid not null references public.atas(id) on delete cascade,
  participante_id uuid not null references public.participantes(id) on delete restrict,
  presente        boolean not null default false,
  horario_chegada time,
  primary key (ata_id, participante_id)
);

-- Cópia (snapshot) do que estava na tela na hora da reunião: saldo, entrega,
-- plano etc. mudam depois, mas a ata precisa continuar mostrando o que foi decidido.
-- Cliente, produto e descrição vêm de ordens_producao (não mudam).
create table if not exists public.ata_itens (
  ata_id              uuid not null references public.atas(id) on delete cascade,
  op                  text not null references public.ordens_producao(op) on delete restrict,
  criticidade         text not null check (criticidade in ('critico', 'atencao', 'normal')),
  entrega             date,
  saldo               numeric not null default 0,
  plano_acao          text,
  responsavel_nome    text,
  prazo               date,
  status_acao         text,
  observacoes         text,
  antecipacao_cliente boolean not null default false,
  primary key (ata_id, op)
);

-- ---------------------------------------------------------------------
-- Pendências
-- ---------------------------------------------------------------------

create table if not exists public.pendencias (
  id               uuid primary key default gen_random_uuid(),
  ata_origem_id    uuid references public.atas(id) on delete set null,
  op               text references public.ordens_producao(op) on delete set null,
  causa_categoria  text not null default 'outro'
                   check (causa_categoria in ('material', 'maquina', 'mao_de_obra', 'planejamento', 'cliente', 'qualidade', 'fornecedor', 'outro')),
  causa            text not null default '',
  acao             text not null default '',
  responsavel_id   uuid references public.participantes(id) on delete set null,
  prioridade       text not null default 'media' check (prioridade in ('alta', 'media', 'baixa')),
  status           text not null default 'pendente' check (status in ('pendente', 'em_andamento', 'concluida')),
  prazo            date,
  prazo_original   date,
  aberta_em        date not null default public.hoje_sp(),
  concluida_em     date,
  concluida_por    uuid references public.perfis(id) on delete set null,
  arquivada        boolean not null default false,
  criado_por       uuid default auth.uid() references public.perfis(id) on delete set null,
  criado_em        timestamptz not null default now(),
  atualizado_em    timestamptz not null default now(),
  atualizado_por   uuid references public.perfis(id) on delete set null
);
create index if not exists pendencias_abertas on public.pendencias (status, arquivada, prazo);
create index if not exists pendencias_por_op on public.pendencias (op);

-- Cada mudança de prazo, com motivo.
create table if not exists public.pendencia_prazos (
  id             uuid primary key default gen_random_uuid(),
  pendencia_id   uuid not null references public.pendencias(id) on delete cascade,
  prazo_anterior date,
  prazo_novo     date,
  motivo         text not null default '',
  alterado_por   uuid default auth.uid() references public.perfis(id) on delete set null,
  alterado_em    timestamptz not null default now()
);
create index if not exists pendencia_prazos_idx on public.pendencia_prazos (pendencia_id, alterado_em);

-- Linha do tempo: uma entrada por atualização, em vez de reescrever o texto.
create table if not exists public.pendencia_atualizacoes (
  id           uuid primary key default gen_random_uuid(),
  pendencia_id uuid not null references public.pendencias(id) on delete cascade,
  texto        text not null check (length(trim(texto)) > 0),
  criado_por   uuid default auth.uid() references public.perfis(id) on delete set null,
  criado_em    timestamptz not null default now()
);
create index if not exists pendencia_atualizacoes_idx on public.pendencia_atualizacoes (pendencia_id, criado_em);

-- Revisão das pendências abertas feita durante a ata.
create table if not exists public.pendencia_revisoes (
  ata_id       uuid not null references public.atas(id) on delete cascade,
  pendencia_id uuid not null references public.pendencias(id) on delete cascade,
  resultado    text not null check (resultado in ('revisada', 'atualizada', 'concluida')),
  primary key (ata_id, pendencia_id)
);

-- ---------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------

create or replace function public.tg_auditar()
returns trigger
language plpgsql
as $$
begin
  new.atualizado_em := now();
  new.atualizado_por := auth.uid();
  return new;
end
$$;

drop trigger if exists trg_auditar_acoes on public.acoes_op;
create trigger trg_auditar_acoes
  before insert or update on public.acoes_op
  for each row execute function public.tg_auditar();

drop trigger if exists trg_auditar_pendencias on public.pendencias;
create trigger trg_auditar_pendencias
  before insert or update on public.pendencias
  for each row execute function public.tg_auditar();

-- Regras próprias da pendência: data/autor da conclusão e prazo original.
create or replace function public.tg_pendencia_regras()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    new.prazo_original := new.prazo;
    if new.status = 'concluida' then
      new.concluida_em := public.hoje_sp();
      new.concluida_por := auth.uid();
    end if;
    return new;
  end if;

  -- UPDATE
  if new.status = 'concluida' and old.status is distinct from 'concluida' then
    new.concluida_em := public.hoje_sp();
    new.concluida_por := auth.uid();
  elsif new.status <> 'concluida' then
    new.concluida_em := null;
    new.concluida_por := null;
  end if;

  if new.prazo_original is null and new.prazo is not null then
    new.prazo_original := new.prazo;
  end if;
  return new;
end
$$;

drop trigger if exists trg_pendencia_regras on public.pendencias;
create trigger trg_pendencia_regras
  before insert or update on public.pendencias
  for each row execute function public.tg_pendencia_regras();

-- ---------------------------------------------------------------------
-- View de leitura das pendências (já com situação do prazo calculada no banco)
-- ---------------------------------------------------------------------

create or replace view public.pendencias_v
with (security_invoker = true) as
select
  p.*,
  pa.nome as responsavel_nome,
  (select count(*) from public.pendencia_prazos x
     where x.pendencia_id = p.id and x.prazo_anterior is not null)::int as replanejamentos,
  case
    when p.status = 'concluida' then 'concluida'
    when p.prazo is null then 'sem_prazo'
    when p.prazo < public.hoje_sp() then 'vencida'
    when p.prazo = public.hoje_sp() then 'hoje'
    else 'proxima'
  end as situacao_prazo,
  (coalesce(p.concluida_em, public.hoje_sp()) - p.aberta_em)::int as dias_em_aberto
from public.pendencias p
left join public.participantes pa on pa.id = p.responsavel_id;

-- ---------------------------------------------------------------------
-- Funções de negócio (rodam com as permissões de quem chama; a RLS vale)
-- ---------------------------------------------------------------------

-- Importa a planilha: atualiza OPs existentes (sem tocar nos planos de ação),
-- cria as novas e marca como "fora da última importação" as que sumiram.
create or replace function public.importar_ops(p_arquivo text, p_registros jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_imp uuid;
  v_novas int;
  v_atualizadas int;
  v_ausentes int;
begin
  if p_registros is null or jsonb_typeof(p_registros) <> 'array' or jsonb_array_length(p_registros) = 0 then
    raise exception 'A planilha não tem registros válidos para importar.';
  end if;

  insert into public.importacoes (arquivo, total_registros)
  values (coalesce(p_arquivo, ''), jsonb_array_length(p_registros))
  returning id into v_imp;

  with up as (
    insert into public.ordens_producao
      (op, cliente, data_entrada, entrega, lead, produto, descricao,
       planejado, realizado, saldo, percentual, setores, ultima_importacao_id, na_ultima_importacao)
    select
      r.op, coalesce(r.cliente, ''), nullif(r.data_entrada, '')::date, nullif(r.entrega, '')::date,
      coalesce(r.lead, ''), coalesce(r.produto, ''), coalesce(r.descricao, ''),
      coalesce(r.planejado, 0), coalesce(r.realizado, 0), coalesce(r.saldo, 0), coalesce(r.percentual, 0),
      coalesce(r.setores, ''), v_imp, true
    from jsonb_to_recordset(p_registros) as r(
      op text, cliente text, data_entrada text, entrega text, lead text, produto text, descricao text,
      planejado numeric, realizado numeric, saldo numeric, percentual numeric, setores text)
    on conflict (op) do update set
      cliente = excluded.cliente,
      data_entrada = excluded.data_entrada,
      entrega = excluded.entrega,
      lead = excluded.lead,
      produto = excluded.produto,
      descricao = excluded.descricao,
      planejado = excluded.planejado,
      realizado = excluded.realizado,
      saldo = excluded.saldo,
      percentual = excluded.percentual,
      setores = excluded.setores,
      ultima_importacao_id = v_imp,
      na_ultima_importacao = true,
      atualizado_em = now()
    returning (xmax = 0) as inserida
  )
  select count(*) filter (where inserida), count(*) filter (where not inserida)
    into v_novas, v_atualizadas
  from up;

  update public.ordens_producao
     set na_ultima_importacao = false
   where na_ultima_importacao
     and ultima_importacao_id is distinct from v_imp;
  get diagnostics v_ausentes = row_count;

  return jsonb_build_object(
    'importacao_id', v_imp,
    'novas', v_novas,
    'atualizadas', v_atualizadas,
    'ausentes', v_ausentes
  );
end
$$;

-- Salva a ata inteira de uma vez (tudo ou nada).
create or replace function public.salvar_ata(
  p_ata jsonb,
  p_presencas jsonb,
  p_itens jsonb,
  p_revisoes jsonb,
  p_pendencias_novas uuid[]
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_id uuid;
begin
  insert into public.atas (assunto, data_reuniao, inicio, fim, responsavel_id, observacoes)
  values (
    coalesce(p_ata ->> 'assunto', ''),
    (p_ata ->> 'data_reuniao')::date,
    nullif(p_ata ->> 'inicio', '')::time,
    nullif(p_ata ->> 'fim', '')::time,
    nullif(p_ata ->> 'responsavel_id', '')::uuid,
    nullif(p_ata ->> 'observacoes', '')
  )
  returning id into v_id;

  insert into public.ata_presencas (ata_id, participante_id, presente, horario_chegada)
  select v_id, r.participante_id, coalesce(r.presente, false), nullif(r.horario_chegada, '')::time
  from jsonb_to_recordset(coalesce(p_presencas, '[]'::jsonb))
       as r(participante_id uuid, presente boolean, horario_chegada text);

  insert into public.ata_itens
    (ata_id, op, criticidade, entrega, saldo, plano_acao, responsavel_nome, prazo, status_acao, observacoes, antecipacao_cliente)
  select
    v_id, r.op, r.criticidade, nullif(r.entrega, '')::date, coalesce(r.saldo, 0),
    nullif(r.plano_acao, ''), nullif(r.responsavel_nome, ''), nullif(r.prazo, '')::date,
    nullif(r.status_acao, ''), nullif(r.observacoes, ''), coalesce(r.antecipacao_cliente, false)
  from jsonb_to_recordset(coalesce(p_itens, '[]'::jsonb))
       as r(op text, criticidade text, entrega text, saldo numeric, plano_acao text, responsavel_nome text,
            prazo text, status_acao text, observacoes text, antecipacao_cliente boolean);

  insert into public.pendencia_revisoes (ata_id, pendencia_id, resultado)
  select v_id, r.pendencia_id, r.resultado
  from jsonb_to_recordset(coalesce(p_revisoes, '[]'::jsonb))
       as r(pendencia_id uuid, resultado text);

  if p_pendencias_novas is not null and array_length(p_pendencias_novas, 1) > 0 then
    update public.pendencias
       set ata_origem_id = v_id
     where id = any (p_pendencias_novas) and ata_origem_id is null;
  end if;

  return v_id;
end
$$;

-- Muda o prazo de uma pendência registrando o motivo (obrigatório se já havia prazo).
create or replace function public.alterar_prazo_pendencia(p_id uuid, p_novo_prazo date, p_motivo text)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_antigo date;
begin
  select prazo into v_antigo from public.pendencias where id = p_id for update;
  if not found then
    raise exception 'Pendência não encontrada.';
  end if;

  if v_antigo is not distinct from p_novo_prazo then
    return;
  end if;

  if v_antigo is not null and length(trim(coalesce(p_motivo, ''))) = 0 then
    raise exception 'Informe o motivo da mudança de prazo.';
  end if;

  insert into public.pendencia_prazos (pendencia_id, prazo_anterior, prazo_novo, motivo)
  values (p_id, v_antigo, p_novo_prazo, trim(coalesce(p_motivo, '')));

  update public.pendencias set prazo = p_novo_prazo where id = p_id;
end
$$;

-- ---------------------------------------------------------------------
-- Segurança de linha (RLS)
-- ---------------------------------------------------------------------

-- Perfis: todo usuário ativo vê a equipe; cada um vê o próprio perfil (para saber se
-- está ativo); só admin altera.
alter table public.perfis enable row level security;
drop policy if exists perfis_leitura on public.perfis;
create policy perfis_leitura on public.perfis for select to authenticated
  using (public.eh_usuario() or id = auth.uid());
drop policy if exists perfis_atualizacao on public.perfis;
create policy perfis_atualizacao on public.perfis for update to authenticated
  using (public.eh_admin()) with check (public.eh_admin());

-- Demais tabelas: leitura para usuários ativos, escrita para editor/admin,
-- exclusão só para admin.
do $$
declare
  t text;
begin
  foreach t in array array[
    'participantes', 'importacoes', 'ordens_producao', 'acoes_op', 'atas', 'ata_presencas',
    'ata_itens', 'pendencias', 'pendencia_prazos', 'pendencia_atualizacoes', 'pendencia_revisoes'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);

    execute format('drop policy if exists %I on public.%I', t || '_leitura', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.eh_usuario())', t || '_leitura', t);

    execute format('drop policy if exists %I on public.%I', t || '_insercao', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.eh_editor())', t || '_insercao', t);

    execute format('drop policy if exists %I on public.%I', t || '_atualizacao', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.eh_editor()) with check (public.eh_editor())', t || '_atualizacao', t);

    execute format('drop policy if exists %I on public.%I', t || '_exclusao', t);
    execute format('create policy %I on public.%I for delete to authenticated using (public.eh_admin())', t || '_exclusao', t);
  end loop;
end
$$;

-- ---------------------------------------------------------------------
-- Permissões: visitante anônimo não acessa nada.
-- ---------------------------------------------------------------------

revoke all on all tables in schema public from anon;
revoke all on all functions in schema public from anon;
revoke execute on function
  public.hoje_sp(), public.papel_atual(), public.eh_usuario(), public.eh_editor(), public.eh_admin(),
  public.importar_ops(text, jsonb), public.salvar_ata(jsonb, jsonb, jsonb, jsonb, uuid[]),
  public.alterar_prazo_pendencia(uuid, date, text)
  from public;
grant execute on function
  public.hoje_sp(), public.papel_atual(), public.eh_usuario(), public.eh_editor(), public.eh_admin(),
  public.importar_ops(text, jsonb), public.salvar_ata(jsonb, jsonb, jsonb, jsonb, uuid[]),
  public.alterar_prazo_pendencia(uuid, date, text)
  to authenticated;
grant select on public.pendencias_v to authenticated;

-- Permissões básicas do usuário logado (as regras de acesso acima continuam valendo).
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
