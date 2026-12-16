-- Tô na Lista · desfazer check-in na recepção (16/12/2026)
-- Rode uma vez no SQL Editor do Supabase (bancos criados antes desta data).
-- A pessoa volta para "aguardando". O número de chegada dela não é reaproveitado
-- (quem já recebeu número continua com o mesmo); um novo check-in gera número novo.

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
