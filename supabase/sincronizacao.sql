-- =====================================================================
-- Tô na Lista · sincronização por mudanças (dez/2026)
-- A recepção e o admin deixam de baixar a lista inteira a cada 5 s:
-- baixam tudo uma vez e depois só o que mudou. Os rostos vão só para
-- quem abrir o modo Rosto, uma vez por pessoa.
--
-- Banco que já existe: cole este arquivo no SQL Editor e clique em Run.
-- Pode rodar de novo sem problema. Instalação nova: o schema.sql já inclui isto.
-- Só acrescenta coisas: a versão antiga das páginas continua funcionando.
-- =====================================================================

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
                                'empresa', p.empresa, 'setor', p.setor, 'ci', p.ci, 'f', p.face is not null) $$;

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

-- respostas mais leves nas funções que já existiam (mesmos campos que as telas usam)
create or replace function public.ck_rec_checkin(p_slug text, p_pin text, p_id uuid, p_modo text, p_por text) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare e ck_eventos; r ck_participantes; v_por text := left(coalesce(nullif(trim(p_por),''),'Recepção'),60);
begin
  e := ck_rec_evento(p_slug, p_pin);
  if p_modo not in ('nome','qr','facial','balcao') then raise exception 'Modo de check-in inválido'; end if;
  update ck_participantes set ci = jsonb_build_object('ts', ck_now_ms(), 'modo', p_modo, 'por', v_por)
   where id = p_id and ev = e.id and ci is null returning * into r;
  if found then
    insert into ck_logs(ev, quem, acao) values (e.id, v_por, 'Check-in de ' || r.nome || ' (' || ck_modo_nome(p_modo) || ')');
    return jsonb_build_object('p', ck_enxuto(r), 'ja', false);
  end if;
  select * into r from ck_participantes where id = p_id and ev = e.id;
  if not found then raise exception 'Participante não encontrado'; end if;
  return jsonb_build_object('p', ck_enxuto(r), 'ja', true);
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

create or replace function public.ck_adm_participantes(p_ev uuid) returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  perform ck_adm_check();
  return coalesce((select jsonb_agg(ck_linha_adm(p) order by p.nome) from ck_participantes p where p.ev = p_ev), '[]'::jsonb);
end $$;

-- funções internas não ficam expostas na API
revoke execute on function public.ck_sync(uuid, bigint, boolean) from public, anon, authenticated;
revoke execute on function public.ck_enxuto(public.ck_participantes) from public, anon, authenticated;
revoke execute on function public.ck_linha_adm(public.ck_participantes) from public, anon, authenticated;
revoke execute on function public.ck_marcar_mud() from public, anon, authenticated;
revoke execute on function public.ck_marcar_removido() from public, anon, authenticated;
