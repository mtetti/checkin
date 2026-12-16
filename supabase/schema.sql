-- =====================================================================
-- Check-in de eventos (BFLAB + Mtetti) · banco no Supabase
-- Cole tudo no SQL Editor do projeto e clique em Run.
-- Pode rodar de novo sem perder dados (IF NOT EXISTS / CREATE OR REPLACE).
-- Banco criado antes de dez/2026: rode também o sincronizacao.sql, o cidade-sorteio.sql e o desfazer.sql (nessa ordem).
--
-- Segurança: as tabelas ficam fechadas (RLS ligado e sem políticas).
-- Tudo passa por funções que conferem quem está chamando:
--   público    -> só lê o evento (sem PIN) e insere a própria inscrição
--   recepção   -> precisa do PIN do evento
--   admin      -> precisa estar logado e estar na tabela ck_admins
-- O primeiro usuário que criar conta no admin.html vira administrador.
-- =====================================================================

-- ---------- tabelas ----------
create table if not exists public.ck_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email   text,
  criado  bigint not null default (extract(epoch from now())*1000)::bigint
);

create table if not exists public.ck_eventos (
  id      uuid primary key default gen_random_uuid(),
  slug    text not null unique,
  nome    text not null,
  data    text not null default '',
  "local" text not null default '',
  campos  jsonb not null default '{"nome":{"ex":true,"ob":true,"et":true},"cpf":{"ex":true,"ob":true,"et":false},"email":{"ex":true,"ob":true,"et":false},"cargo":{"ex":true,"ob":false,"et":true},"empresa":{"ex":true,"ob":false,"et":true},"setor":{"ex":true,"ob":false,"et":false},"idade":{"ex":true,"ob":false,"et":false}}'::jsonb,
  modos   jsonb not null default '{"nome":true,"qr":true,"facial":true}'::jsonb,
  etq     text not null default '90x50',
  ret     int  not null default 30,
  pin     text not null,
  ci_seq  int  not null default 0,        -- último número de chegada usado
  num_etq boolean not null default true, -- número de chegada na etiqueta
  criado  bigint not null default (extract(epoch from now())*1000)::bigint
);

create table if not exists public.ck_participantes (
  id      uuid primary key default gen_random_uuid(),
  ev      uuid not null references public.ck_eventos(id) on delete cascade,
  cod     text not null unique,
  nome    text not null,
  cpf     text not null default '',
  email   text not null default '',
  cargo   text not null default '',
  empresa text not null default '',
  setor   text not null default '',
  cidade  text not null default '',
  uf      text not null default '',
  idade   text not null default '',
  origem  text not null default 'pre',
  em      bigint not null default (extract(epoch from now())*1000)::bigint,
  lgpd    jsonb,
  face    jsonb,           -- vetor de 128 números do rosto (nunca a foto)
  ci      jsonb            -- check-in: {ts, modo, por, n = número de chegada}
  -- origem: 'pre' (cadastro), 'balcao' (recepção) ou 'lista' (importada pelo admin)
);
create unique index if not exists ck_participantes_cpf on public.ck_participantes(ev, cpf) where cpf <> '';
create index if not exists ck_participantes_ev on public.ck_participantes(ev);

create table if not exists public.ck_logs (
  id    bigserial primary key,
  ts    bigint not null default (extract(epoch from now())*1000)::bigint,
  ev    uuid references public.ck_eventos(id) on delete cascade,
  quem  text,
  acao  text
);
create index if not exists ck_logs_ev on public.ck_logs(ev, ts desc);

alter table public.ck_admins        enable row level security;
alter table public.ck_eventos       enable row level security;
alter table public.ck_participantes enable row level security;
alter table public.ck_logs          enable row level security;
revoke all on public.ck_admins, public.ck_eventos, public.ck_participantes, public.ck_logs from anon, authenticated;

-- ---------- utilitários internos ----------
create or replace function public.ck_now_ms() returns bigint language sql volatile
as $$ select (extract(epoch from clock_timestamp())*1000)::bigint $$;

create or replace function public.ck_codigo() returns text language sql volatile
as $$ select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random()*32)::int, 1), '') from generate_series(1,8) $$;

create or replace function public.ck_is_admin() returns boolean language sql stable security definer set search_path = public
as $$ select exists(select 1 from ck_admins where user_id = auth.uid()) $$;

create or replace function public.ck_quem() returns text language sql stable security definer set search_path = public
as $$ select coalesce((select email from ck_admins where user_id = auth.uid()), 'Admin') $$;

create or replace function public.ck_adm_check() returns void language plpgsql stable security definer set search_path = public
as $$ begin if not ck_is_admin() then raise exception 'Acesso negado: entre como administrador'; end if; end $$;

create or replace function public.ck_modo_nome(m text) returns text language sql immutable
as $$ select case m when 'nome' then 'Nome/CPF' when 'qr' then 'QR code' when 'facial' then 'Rosto' else 'Balcão' end $$;

-- o primeiro usuário cadastrado vira administrador
create or replace function public.ck_primeiro_admin() returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if not exists (select 1 from public.ck_admins) then
    insert into public.ck_admins(user_id, email) values (new.id, new.email);
  end if;
  return new;
end $$;
drop trigger if exists ck_primeiro_admin on auth.users;
create trigger ck_primeiro_admin after insert on auth.users for each row execute function public.ck_primeiro_admin();

-- insere participante (usado pelo cadastro público e pelo balcão)
create or replace function public.ck_inserir(e public.ck_eventos, p jsonb, p_origem text, p_quem text)
returns public.ck_participantes language plpgsql security definer set search_path = public
as $$
declare
  r ck_participantes;
  k text;
  v_nome text := left(trim(coalesce(p->>'nome','')), 120);
  v_cpf  text := regexp_replace(coalesce(p->>'cpf',''), '\D', '', 'g');
  v_uf   text := upper(trim(coalesce(p->>'uf','')));
  v_face jsonb := null;
begin
  if v_nome = '' then raise exception 'Preencha o nome completo'; end if;
  if v_cpf <> '' and length(v_cpf) <> 11 then raise exception 'CPF inválido'; end if;
  if v_uf <> '' and v_uf not in ('AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO') then
    raise exception 'Estado inválido';
  end if;
  for k in select key from jsonb_each(e.campos) where coalesce((value->>'ex')::boolean,false) and coalesce((value->>'ob')::boolean,false) loop
    if trim(coalesce(p->>k,'')) = '' then raise exception 'Campo obrigatório não preenchido: %', k; end if;
  end loop;
  if coalesce((e.modos->>'facial')::boolean,false) and p_origem = 'pre'
     and jsonb_typeof(p->'face') = 'array' and jsonb_array_length(p->'face') = 128 then
    v_face := p->'face';
  end if;
  begin
    insert into ck_participantes(ev, cod, nome, cpf, email, cargo, empresa, setor, cidade, uf, idade, origem, lgpd, face)
    values (e.id, ck_codigo(), v_nome, v_cpf,
            left(trim(coalesce(p->>'email','')),160), left(trim(coalesce(p->>'cargo','')),80),
            left(trim(coalesce(p->>'empresa','')),120), left(trim(coalesce(p->>'setor','')),80),
            left(trim(coalesce(p->>'cidade','')),80), v_uf,
            left(trim(coalesce(p->>'idade','')),20), p_origem,
            jsonb_build_object('priv', ck_now_ms(), 'bio', case when v_face is not null then ck_now_ms() end), v_face)
    returning * into r;
  exception when unique_violation then
    raise exception 'Este CPF já está inscrito neste evento';
  end;
  insert into ck_logs(ev, quem, acao) values (e.id, p_quem,
    case when p_origem = 'balcao' then 'Cadastro na recepção: ' else 'Inscrição: ' end || r.nome ||
    case when v_face is not null then ' (com rosto)' else '' end);
  return r;
end $$;

-- confere PIN da recepção
create or replace function public.ck_rec_evento(p_slug text, p_pin text) returns public.ck_eventos
language plpgsql stable security definer set search_path = public
as $$
declare e ck_eventos;
begin
  select * into e from ck_eventos where slug = p_slug;
  if not found then raise exception 'Evento não encontrado'; end if;
  if e.pin is distinct from trim(coalesce(p_pin,'')) then raise exception 'PIN incorreto'; end if;
  return e;
end $$;

-- ---------- colunas acrescentadas depois (bancos antigos) ----------
alter table public.ck_participantes add column if not exists cidade text not null default '';
alter table public.ck_participantes add column if not exists uf     text not null default '';
alter table public.ck_eventos add column if not exists ci_seq  int     not null default 0;    -- último número de chegada usado
alter table public.ck_eventos add column if not exists num_etq boolean not null default true; -- número de chegada na etiqueta

-- ---------- sincronização por mudanças (recepção e admin) ----------
-- cada linha guarda quando mudou pela última vez (ms)
alter table public.ck_participantes add column if not exists mud bigint not null default 0;
create index if not exists ck_participantes_mud on public.ck_participantes(ev, mud);

create or replace function public.ck_marcar_mud() returns trigger language plpgsql
as $$ begin new.mud := (extract(epoch from clock_timestamp())*1000)::bigint; return new; end $$;
drop trigger if exists ck_marcar_mud on public.ck_participantes;
create trigger ck_marcar_mud before insert or update on public.ck_participantes
  for each row execute function public.ck_marcar_mud();

-- quem foi excluído, para as telas abertas tirarem da lista
create table if not exists public.ck_removidos (
  id  uuid primary key,
  ev  uuid not null references public.ck_eventos(id) on delete cascade,
  mud bigint not null
);
create index if not exists ck_removidos_ev on public.ck_removidos(ev, mud);
alter table public.ck_removidos enable row level security;
revoke all on public.ck_removidos from anon, authenticated;

create or replace function public.ck_marcar_removido() returns trigger language plpgsql security definer set search_path = public
as $$
begin
  -- se o evento inteiro foi apagado, não precisa avisar ninguém
  if exists (select 1 from ck_eventos where id = old.ev) then
    insert into ck_removidos(id, ev, mud) values (old.id, old.ev, (extract(epoch from clock_timestamp())*1000)::bigint)
    on conflict (id) do update set mud = excluded.mud;
  end if;
  return old;
end $$;
drop trigger if exists ck_marcar_removido on public.ck_participantes;
create trigger ck_marcar_removido after delete on public.ck_participantes
  for each row execute function public.ck_marcar_removido();

-- linha enxuta para a recepção: sem e-mail, idade, LGPD nem o vetor do rosto
create or replace function public.ck_enxuto(p public.ck_participantes) returns jsonb language sql immutable
as $$ select jsonb_build_object('id', p.id, 'cod', p.cod, 'nome', p.nome, 'cpf', p.cpf, 'cargo', p.cargo,
                                'empresa', p.empresa, 'setor', p.setor, 'cidade', p.cidade, 'uf', p.uf,
                                'ci', p.ci, 'f', p.face is not null) $$;

-- linha do admin: tudo, mas o rosto vira só sim/não
create or replace function public.ck_linha_adm(p public.ck_participantes) returns jsonb language sql immutable
as $$ select to_jsonb(p) - 'face' - 'mud' || jsonb_build_object('face', p.face is not null) $$;

-- núcleo da sincronização
--   p_desde = 0  -> manda a lista toda (tudo = true)
--   p_desde > 0  -> manda o que mudou desde p_desde, com 10 s de folga
--                   (cobre gravações que ainda estavam terminando na consulta anterior)
-- n = total de inscritos; se a tela contar diferente, ela pede tudo de novo
create or replace function public.ck_sync(p_ev uuid, p_desde bigint, p_adm boolean) returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_agora bigint := (extract(epoch from clock_timestamp())*1000)::bigint;
  v_de    bigint := case when coalesce(p_desde, 0) > 0 then p_desde - 10000 end;
begin
  return jsonb_build_object(
    'v', v_agora,
    'tudo', v_de is null,
    'n', (select count(*) from ck_participantes where ev = p_ev),
    'p', coalesce((select jsonb_agg(case when p_adm then ck_linha_adm(p) else ck_enxuto(p) end)
                     from ck_participantes p where p.ev = p_ev and (v_de is null or p.mud > v_de)), '[]'::jsonb),
    'rm', case when v_de is null then '[]'::jsonb
               else coalesce((select jsonb_agg(r.id) from ck_removidos r where r.ev = p_ev and r.mud > v_de), '[]'::jsonb) end);
end $$;

-- recepção (PIN)
create or replace function public.ck_rec_sync(p_slug text, p_pin text, p_desde bigint) returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare e ck_eventos;
begin
  e := ck_rec_evento(p_slug, p_pin);
  return ck_sync(e.id, p_desde, false);
end $$;

-- rostos sob demanda: só quem abre o modo Rosto pede, e só de quem ainda não tem
create or replace function public.ck_rec_rostos(p_slug text, p_pin text, p_ids uuid[]) returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare e ck_eventos;
begin
  e := ck_rec_evento(p_slug, p_pin);
  if coalesce(array_length(p_ids, 1), 0) > 500 then raise exception 'Peça no máximo 500 rostos por vez'; end if;
  return coalesce((select jsonb_object_agg(p.id, p.face) from ck_participantes p
                    where p.ev = e.id and p.id = any(p_ids) and p.face is not null), '{}'::jsonb);
end $$;

-- admin (login)
create or replace function public.ck_adm_sync(p_ev uuid, p_desde bigint) returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  perform ck_adm_check();
  return ck_sync(p_ev, p_desde, true);
end $$;

-- ---------- público (cadastro) ----------
create or replace function public.ck_evento_publico(p_slug text) returns jsonb
language sql stable security definer set search_path = public
as $$ select to_jsonb(e) - 'pin' from ck_eventos e where e.slug = p_slug $$;

create or replace function public.ck_inscrever(p_slug text, p_dados jsonb) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare e ck_eventos; r ck_participantes;
begin
  select * into e from ck_eventos where slug = p_slug;
  if not found then raise exception 'Evento não encontrado'; end if;
  r := ck_inserir(e, p_dados, 'pre', 'Participante');
  return jsonb_build_object('id', r.id, 'cod', r.cod, 'nome', r.nome, 'face', r.face is not null);
end $$;

-- ---------- recepção (PIN) ----------
create or replace function public.ck_rec_entrar(p_slug text, p_pin text, p_quem text) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare e ck_eventos;
begin
  e := ck_rec_evento(p_slug, p_pin);
  insert into ck_logs(ev, quem, acao) values (e.id, left(coalesce(nullif(trim(p_quem),''),'Recepção'),60), 'Entrou na recepção');
  return to_jsonb(e) - 'pin';
end $$;

create or replace function public.ck_rec_participantes(p_slug text, p_pin text) returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare e ck_eventos;
begin
  e := ck_rec_evento(p_slug, p_pin);
  return coalesce((select jsonb_agg(to_jsonb(p) order by p.nome) from ck_participantes p where p.ev = e.id), '[]'::jsonb);
end $$;

create or replace function public.ck_rec_checkin(p_slug text, p_pin text, p_id uuid, p_modo text, p_por text) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare e ck_eventos; r ck_participantes; v_n int; v_por text := left(coalesce(nullif(trim(p_por),''),'Recepção'),60);
begin
  e := ck_rec_evento(p_slug, p_pin);
  if p_modo not in ('nome','qr','facial','balcao') then raise exception 'Modo de check-in inválido'; end if;
  update ck_participantes set ci = jsonb_build_object('ts', ck_now_ms(), 'modo', p_modo, 'por', v_por)
   where id = p_id and ev = e.id and ci is null returning * into r;
  if found then
    -- a linha do evento fica travada até o fim da transação: um número por vez
    update ck_eventos set ci_seq = ci_seq + 1 where id = e.id returning ci_seq into v_n;
    update ck_participantes set ci = ci || jsonb_build_object('n', v_n) where id = r.id returning * into r;
    insert into ck_logs(ev, quem, acao) values (e.id, v_por, 'Check-in de ' || r.nome || ' (' || ck_modo_nome(p_modo) || ') · nº ' || v_n);
    return jsonb_build_object('p', ck_enxuto(r), 'ja', false);
  end if;
  select * into r from ck_participantes where id = p_id and ev = e.id;
  if not found then raise exception 'Participante não encontrado'; end if;
  return jsonb_build_object('p', ck_enxuto(r), 'ja', true);
end $$;

-- desfazer check-in (recepção errou de pessoa)
create or replace function public.ck_rec_desfazer(p_slug text, p_pin text, p_id uuid, p_por text) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare e ck_eventos; r ck_participantes; v_antes jsonb; v_por text := left(coalesce(nullif(trim(p_por),''),'Recepção'),60);
begin
  e := ck_rec_evento(p_slug, p_pin);
  select ci into v_antes from ck_participantes where id = p_id and ev = e.id for update;
  if not found then raise exception 'Participante não encontrado'; end if;
  if v_antes is null then
    select * into r from ck_participantes where id = p_id;
    return ck_enxuto(r);
  end if;
  update ck_participantes set ci = null where id = p_id and ev = e.id returning * into r;
  insert into ck_logs(ev, quem, acao)
  values (e.id, v_por, 'Check-in desfeito: ' || r.nome || coalesce(' · nº ' || (v_antes->>'n'), ''));
  return ck_enxuto(r);
end $$;

create or replace function public.ck_rec_inscrever(p_slug text, p_pin text, p_dados jsonb, p_por text) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare e ck_eventos; r ck_participantes;
begin
  e := ck_rec_evento(p_slug, p_pin);
  r := ck_inserir(e, p_dados, 'balcao', left(coalesce(nullif(trim(p_por),''),'Recepção'),60));
  return ck_enxuto(r);
end $$;

create or replace function public.ck_rec_registrar(p_slug text, p_pin text, p_quem text, p_acao text) returns void
language plpgsql security definer set search_path = public
as $$
declare e ck_eventos;
begin
  e := ck_rec_evento(p_slug, p_pin);
  insert into ck_logs(ev, quem, acao) values (e.id, left(coalesce(nullif(trim(p_quem),''),'Recepção'),60), left(coalesce(p_acao,''),200));
end $$;

-- ---------- administração (login) ----------
create or replace function public.ck_adm_eu() returns jsonb
language sql stable security definer set search_path = public
as $$ select jsonb_build_object('admin', ck_is_admin(), 'email', ck_quem()) $$;

create or replace function public.ck_adm_eventos() returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  perform ck_adm_check();
  return coalesce((select jsonb_agg(to_jsonb(e) order by e.criado desc) from ck_eventos e), '[]'::jsonb);
end $$;

create or replace function public.ck_adm_salvar_evento(p_ev jsonb) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  e ck_eventos;
  v_id uuid := case when coalesce(p_ev->>'id','') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (p_ev->>'id')::uuid end;
  v_nome text := left(trim(coalesce(p_ev->>'nome','')), 120);
  v_pin  text := trim(coalesce(p_ev->>'pin',''));
  v_slug text := coalesce(p_ev->>'slug','');
  v_etq  text := coalesce(p_ev->>'etq','90x50');
  v_ret  int  := coalesce((p_ev->>'ret')::int, 30);
  v_num  boolean := coalesce((p_ev->>'num_etq')::boolean, true);
begin
  perform ck_adm_check();
  if v_nome = '' then raise exception 'Dê um nome ao evento'; end if;
  if v_pin !~ '^\d{4,6}$' then raise exception 'O PIN precisa ter de 4 a 6 números'; end if;
  if v_etq not in ('90x50','100x60','62x29') then v_etq := '90x50'; end if;
  if v_ret not in (7,30,90) then v_ret := 30; end if;
  if not (coalesce((p_ev->'modos'->>'nome')::boolean,false) or coalesce((p_ev->'modos'->>'qr')::boolean,false) or coalesce((p_ev->'modos'->>'facial')::boolean,false)) then
    raise exception 'Ligue pelo menos um modo de check-in';
  end if;
  if v_id is not null and exists(select 1 from ck_eventos where id = v_id) then
    update ck_eventos set nome = v_nome, data = coalesce(p_ev->>'data',''), "local" = left(coalesce(p_ev->>'local',''),160),
           campos = coalesce(p_ev->'campos', campos), modos = coalesce(p_ev->'modos', modos), etq = v_etq, ret = v_ret, pin = v_pin, num_etq = v_num
     where id = v_id returning * into e;
    insert into ck_logs(ev, quem, acao) values (e.id, ck_quem(), 'Evento alterado');
  else
    if v_slug !~ '^[a-z0-9-]{3,60}$' then v_slug := 'evento-' || substr(md5(random()::text),1,6); end if;
    while exists(select 1 from ck_eventos where slug = v_slug) loop v_slug := v_slug || '-' || substr(md5(random()::text),1,3); end loop;
    insert into ck_eventos(slug, nome, data, "local", campos, modos, etq, ret, pin, num_etq)
    values (v_slug, v_nome, coalesce(p_ev->>'data',''), left(coalesce(p_ev->>'local',''),160),
            coalesce(p_ev->'campos', '{"nome":{"ex":true,"ob":true,"et":true}}'::jsonb), p_ev->'modos', v_etq, v_ret, v_pin, v_num)
    returning * into e;
    insert into ck_logs(ev, quem, acao) values (e.id, ck_quem(), 'Evento criado: ' || e.nome);
  end if;
  return to_jsonb(e);
end $$;

create or replace function public.ck_adm_participantes(p_ev uuid) returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  perform ck_adm_check();
  return coalesce((select jsonb_agg(ck_linha_adm(p) order by p.nome) from ck_participantes p where p.ev = p_ev), '[]'::jsonb);
end $$;

create or replace function public.ck_adm_remover(p_id uuid) returns void
language plpgsql security definer set search_path = public
as $$
declare r ck_participantes;
begin
  perform ck_adm_check();
  delete from ck_participantes where id = p_id returning * into r;
  if found then insert into ck_logs(ev, quem, acao) values (r.ev, ck_quem(), 'Participante excluído: ' || r.nome); end if;
end $$;

create or replace function public.ck_adm_apagar_bio(p_ev uuid) returns int
language plpgsql security definer set search_path = public
as $$
declare n int;
begin
  perform ck_adm_check();
  update ck_participantes set face = null where ev = p_ev and face is not null;
  get diagnostics n = row_count;
  insert into ck_logs(ev, quem, acao) values (p_ev, ck_quem(), 'Biometrias apagadas (' || n || ')');
  return n;
end $$;

create or replace function public.ck_adm_anonimizar(p_ev uuid) returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform ck_adm_check();
  update ck_participantes p set nome = 'Participante ' || x.n, cpf = '', email = '', face = null
    from (select id, row_number() over (order by em, id) as n from ck_participantes where ev = p_ev) x
   where p.id = x.id;
  insert into ck_logs(ev, quem, acao) values (p_ev, ck_quem(), 'Participantes anonimizados');
end $$;

create or replace function public.ck_adm_registrar(p_ev uuid, p_acao text) returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform ck_adm_check();
  insert into ck_logs(ev, quem, acao) values (p_ev, ck_quem(), left(coalesce(p_acao,''),200));
end $$;

create or replace function public.ck_adm_logs(p_ev uuid) returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  perform ck_adm_check();
  return coalesce((select jsonb_agg(to_jsonb(l) order by l.ts desc) from (select * from ck_logs where ev = p_ev order by ts desc limit 200) l), '[]'::jsonb);
end $$;

-- funções internas não ficam expostas na API
-- ---------- importar lista de participantes (Excel/CSV/colar) ----------
-- chave para comparar nomes sem diferenciar maiúsculas, acentos e espaços
create or replace function public.ck_chave_nome(t text) returns text language sql immutable
as $$ select lower(translate(regexp_replace(trim(coalesce(t,'')), '\s+', ' ', 'g'),
          'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ', 'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN')) $$;

-- importa até 1000 pessoas por chamada; só o nome é obrigatório
-- CPF, e-mail, UF ou faixa inválidos não barram a pessoa: o campo fica vazio
-- p_pular: pula quem já está no evento (mesmo CPF; sem CPF, mesmo nome)
create or replace function public.ck_adm_importar(p_ev uuid, p_lista jsonb, p_pular boolean) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  e ck_eventos; x jsonb; i int := 0; v_ok int := 0; v_ign jsonb := '[]'::jsonb; v_nomes jsonb;
  v_nome text; v_chave text; v_cpf text; v_email text; v_uf text; v_idade text; v_l int;
begin
  perform ck_adm_check();
  select * into e from ck_eventos where id = p_ev;
  if not found then raise exception 'Evento não encontrado'; end if;
  if jsonb_typeof(p_lista) is distinct from 'array' then raise exception 'Lista inválida'; end if;
  if jsonb_array_length(p_lista) > 1000 then raise exception 'Envie no máximo 1000 pessoas por vez'; end if;
  select coalesce(jsonb_object_agg(k, true), '{}'::jsonb) into v_nomes
    from (select distinct ck_chave_nome(nome) k from ck_participantes where ev = e.id) s;
  for x in select value from jsonb_array_elements(p_lista) loop
    i := i + 1; v_l := coalesce(nullif(x->>'l','')::int, i);
    v_nome := left(regexp_replace(trim(coalesce(x->>'nome','')), '\s+', ' ', 'g'), 120);
    if v_nome = '' then v_ign := v_ign || jsonb_build_object('l', v_l, 'm', 'sem nome'); continue; end if;
    v_chave := ck_chave_nome(v_nome);
    v_cpf := regexp_replace(coalesce(x->>'cpf',''), '\D', '', 'g'); if length(v_cpf) <> 11 then v_cpf := ''; end if;
    v_email := left(trim(coalesce(x->>'email','')), 160); if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then v_email := ''; end if;
    v_uf := upper(trim(coalesce(x->>'uf','')));
    if v_uf not in ('AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO') then v_uf := ''; end if;
    v_idade := trim(coalesce(x->>'idade',''));
    if v_idade not in ('18 a 24','25 a 34','35 a 44','45 a 54','55 a 64','65 ou mais') then v_idade := ''; end if;
    if p_pular and ((v_cpf <> '' and exists(select 1 from ck_participantes where ev = e.id and cpf = v_cpf))
                    or (v_cpf = '' and v_nomes ? v_chave)) then
      v_ign := v_ign || jsonb_build_object('l', v_l, 'm', 'já estava na lista'); continue;
    end if;
    begin
      insert into ck_participantes(ev, cod, nome, cpf, email, cargo, empresa, setor, cidade, uf, idade, origem, lgpd)
      values (e.id, ck_codigo(), v_nome, v_cpf, v_email, left(trim(coalesce(x->>'cargo','')),80), left(trim(coalesce(x->>'empresa','')),120),
              left(trim(coalesce(x->>'setor','')),80), left(trim(coalesce(x->>'cidade','')),80), v_uf, v_idade, 'lista',
              jsonb_build_object('lista', ck_now_ms()));
      v_ok := v_ok + 1; v_nomes := v_nomes || jsonb_build_object(v_chave, true);
    exception when unique_violation then
      v_ign := v_ign || jsonb_build_object('l', v_l, 'm', 'CPF repetido');
    end;
  end loop;
  insert into ck_logs(ev, quem, acao) values (e.id, ck_quem(), 'Lista importada: ' || v_ok || ' pessoa(s)' ||
    case when jsonb_array_length(v_ign) > 0 then ', ' || jsonb_array_length(v_ign) || ' linha(s) pulada(s)' else '' end);
  return jsonb_build_object('ok', v_ok, 'ign', v_ign);
end $$;


revoke execute on function public.ck_inserir(public.ck_eventos, jsonb, text, text) from public, anon, authenticated;
revoke execute on function public.ck_chave_nome(text) from public, anon, authenticated;
revoke execute on function public.ck_rec_evento(text, text) from public, anon, authenticated;
revoke execute on function public.ck_primeiro_admin() from public, anon, authenticated;
revoke execute on function public.ck_now_ms() from public, anon, authenticated;
revoke execute on function public.ck_codigo() from public, anon, authenticated;
revoke execute on function public.ck_sync(uuid, bigint, boolean) from public, anon, authenticated;
revoke execute on function public.ck_enxuto(public.ck_participantes) from public, anon, authenticated;
revoke execute on function public.ck_linha_adm(public.ck_participantes) from public, anon, authenticated;
revoke execute on function public.ck_marcar_mud() from public, anon, authenticated;
revoke execute on function public.ck_marcar_removido() from public, anon, authenticated;

-- ---------- dados de exemplo (só na primeira vez) ----------
do $$
declare
  e_id uuid;
  nomes  text[] := array['Ana','Bruno','Carla','Danilo','Eduarda','Fábio','Gabriela','Henrique','Isabela','João','Karina','Lucas','Mariana','Nicolas','Olívia','Paulo','Rafaela','Sérgio','Tatiane','Vinícius','Yasmin','Rodrigo','Letícia','Marcos','Fernanda','Gustavo','Juliana','André','Camila','Otávio'];
  sobren text[] := array['Almeida','Barbosa','Cardoso','Duarte','Esteves','Ferraz','Gomes','Lima','Moreira','Nogueira','Oliveira','Pereira','Queiroz','Ribeiro','Santos','Teixeira','Vasconcelos','Zanetti'];
  emps   text[] := array['Metalúrgica Alvorada','Logística Horizonte','Tecnova Sistemas','Agro Campos Verdes','Grupo Ventura','Construtora Pilar'];
  sets   text[] := array['Comercial','Financeiro','Operações','RH','TI','Marketing','Diretoria'];
  cars   text[] := array['Analista','Assistente','Coordenador(a)','Supervisor(a)','Gerente','Especialista','Diretor(a)'];
  faixas text[] := array['18 a 24','25 a 34','35 a 44','45 a 54','55 a 64'];
  i int; j int; s int; d int[]; cpf text; sn text; orig text; ci jsonb;
begin
  if exists (select 1 from public.ck_eventos where slug = 'encontro-fornecedores') then return; end if;
  insert into public.ck_eventos(slug, nome, data, "local", pin)
  values ('encontro-fornecedores', 'Encontro Regional de Fornecedores', to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD'), 'Centro de Convenções (exemplo)', '1234')
  returning id into e_id;
  for i in 1..array_length(nomes,1) loop
    d := array[]::int[];
    for j in 1..9 loop d := d || floor(random()*10)::int; end loop;
    s := 0; for j in 1..9 loop s := s + d[j]*(11-j); end loop; d := d || ((s*10) % 11 % 10);
    s := 0; for j in 1..10 loop s := s + d[j]*(12-j); end loop; d := d || ((s*10) % 11 % 10);
    cpf := array_to_string(d, '');
    sn := sobren[1 + floor(random()*array_length(sobren,1))::int];
    orig := case when i > 27 then 'balcao' else 'pre' end;
    ci := case when i <= 18 or orig = 'balcao' then jsonb_build_object(
            'ts', public.ck_now_ms() - (5 + floor(random()*150))::bigint*60000,
            'modo', case when orig = 'balcao' then 'balcao' when random() < .6 then 'qr' else 'nome' end,
            'por', case when random() < .5 then 'Recepção 1' else 'Recepção 2' end) end;
    insert into public.ck_participantes(ev, cod, nome, cpf, email, cargo, empresa, setor, idade, origem, em, lgpd, ci)
    values (e_id, public.ck_codigo(), nomes[i] || ' ' || sn, cpf,
            lower(translate(nomes[i] || '.' || sn, 'áéíóúâêôãõçÁÉÍÓÚ', 'aeiouaeoaocAEIOU')) || '@exemplo.com',
            cars[1 + floor(random()*7)::int], emps[1 + floor(random()*6)::int], sets[1 + floor(random()*7)::int], faixas[1 + floor(random()*5)::int],
            orig, public.ck_now_ms() - (3 + i % 5)*86400000::bigint, jsonb_build_object('priv', public.ck_now_ms() - 3*86400000::bigint, 'bio', null), ci);
  end loop;
  insert into public.ck_logs(ev, quem, acao) values (e_id, 'Sistema', 'Dados de exemplo criados');
end $$;

-- check-ins que já existiam ganham número pela ordem em que aconteceram
with base as (
  select ev, max((ci->>'n')::int) m from public.ck_participantes where ci ? 'n' group by ev
), falta as (
  select p.id, p.ev, row_number() over (partition by p.ev order by (p.ci->>'ts')::bigint, p.id) rn
    from public.ck_participantes p where p.ci is not null and not (p.ci ? 'n')
)
update public.ck_participantes p set ci = p.ci || jsonb_build_object('n', f.rn + coalesce(b.m, 0))
  from falta f left join base b on b.ev = f.ev
 where p.id = f.id;
update public.ck_eventos e
   set ci_seq = greatest(e.ci_seq, coalesce((select max((ci->>'n')::int) from public.ck_participantes where ev = e.id), 0));
