-- =====================================================================
-- Tô na Lista · cidade/estado, número de chegada e importar lista (dez/2026)
-- - campos Cidade e Estado (UF) no cadastro, nos filtros e no resumo
-- - cada check-in ganha um número por evento (1, 2, 3...) na ordem de chegada,
--   usado no sorteio e impresso na etiqueta
-- - importar a lista de participantes de uma planilha (origem 'lista')
--
-- Banco que já existe: cole este arquivo no SQL Editor e clique em Run
-- (depois do sincronizacao.sql). Pode rodar de novo sem problema.
-- Instalação nova: o schema.sql já inclui isto.
-- =====================================================================

alter table public.ck_participantes add column if not exists cidade text not null default '';
alter table public.ck_participantes add column if not exists uf     text not null default '';
alter table public.ck_eventos add column if not exists ci_seq  int     not null default 0;    -- último número de chegada usado
alter table public.ck_eventos add column if not exists num_etq boolean not null default true; -- número de chegada na etiqueta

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

-- inscrição: grava cidade e UF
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

-- linha enxuta da recepção: + cidade e UF (podem ir na etiqueta)
create or replace function public.ck_enxuto(p public.ck_participantes) returns jsonb language sql immutable
as $$ select jsonb_build_object('id', p.id, 'cod', p.cod, 'nome', p.nome, 'cpf', p.cpf, 'cargo', p.cargo,
                                'empresa', p.empresa, 'setor', p.setor, 'cidade', p.cidade, 'uf', p.uf,
                                'ci', p.ci, 'f', p.face is not null) $$;

-- check-in: número de chegada por evento, sem repetir nem pular mesmo com várias mesas ao mesmo tempo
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

-- salvar evento: + número na etiqueta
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

revoke execute on function public.ck_inserir(public.ck_eventos, jsonb, text, text) from public, anon, authenticated;
revoke execute on function public.ck_enxuto(public.ck_participantes) from public, anon, authenticated;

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
revoke execute on function public.ck_chave_nome(text) from public, anon, authenticated;
