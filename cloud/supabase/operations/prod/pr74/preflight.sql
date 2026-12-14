-- PR #74, solo lectura. Comparar con la migración 202612120001 del SHA a8f3441.
-- Primero confirmar visualmente el proyecto coffeecito-prod en Supabase.
with deps(object_name, relation_oid) as (
  values
    ('contacts', to_regclass('public.contacts')),
    ('interactions', to_regclass('public.interactions')),
    ('interaction_participants', to_regclass('public.interaction_participants')),
    ('external_interaction_sources', to_regclass('public.external_interaction_sources'))
), participants as (
  select relation_oid from deps where object_name = 'interaction_participants'
), ins as (
  select required.column_name
  from participants
  cross join (values ('id'), ('user_id'), ('interaction_id'), ('contact_id'),
                     ('email_identity'), ('role'), ('created_at')) as required(column_name)
  where not exists (
    select 1 from pg_attribute a
    where a.attrelid = participants.relation_oid
      and a.attname = required.column_name
      and a.attnum > 0 and not a.attisdropped
      and has_column_privilege('authenticated'::name, participants.relation_oid::oid, a.attnum, 'INSERT')
  )
), deletion as (
  select format_type(a.atttypid, a.atttypmod) as tipo, a.attnotnull as no_nula
  from pg_attribute a join deps d on d.relation_oid = a.attrelid and d.object_name = 'interactions'
  where a.attname = 'is_deleted' and a.attnum > 0 and not a.attisdropped
), merger as (
  select pg_get_userbyid(proowner) as propietario, prosecdef as security_definer,
         md5(replace(prosrc, chr(13), '')) as md5_cuerpo
  from pg_proc where oid = to_regprocedure('public.merge_contacts_deep(uuid,uuid[],jsonb,text)')
), state as (
  select
    exists (select 1 from pg_attribute a
      where a.attrelid = participants.relation_oid
        and a.attname = 'is_coffee_date' and a.attnum > 0 and not a.attisdropped) as marca,
    to_regclass('public.interaction_participants_one_coffee_date_idx') is not null as indice,
    to_regprocedure('public.select_contact_coffee_date_v1(uuid,uuid,boolean)') is not null as selector,
    coalesce((select propietario = 'postgres' and security_definer
      and md5_cuerpo = 'cba5522ff8886e6acf534e95592d05a5' from merger), false) as fusion_correcta,
    to_regprocedure('public.current_user_has_app_access()') is not null as control_acceso,
    has_any_column_privilege('authenticated'::name, participants.relation_oid::oid, 'UPDATE') as update_directo
  from participants
)
select jsonb_build_object(
  'resultado', case
    when state.marca or state.indice or state.selector then 'STOP_INSTALACION_EXISTENTE_O_PARCIAL'
    when exists (select 1 from deps where relation_oid is null) or not state.control_acceso then 'STOP_DEPENDENCIAS'
    when not state.fusion_correcta then 'STOP_FUSION_DISTINTA'
    when not exists (select 1 from deletion where tipo = 'boolean' and no_nula) then 'STOP_COLUMNA_HISTORICA'
    when state.update_directo is distinct from false or exists (select 1 from ins) then 'STOP_PERMISOS'
    else 'PASS_CATALOGO'
  end,
  'columna_is_deleted', (select to_jsonb(deletion) from deletion),
  'marca_cafe', state.marca,
  'indice_cafe', state.indice,
  'selector_cafe', state.selector,
  'fusion', (select to_jsonb(merger) from merger),
  'control_acceso', state.control_acceso,
  'authenticated_update_participantes', state.update_directo,
  'insert_legacy_faltantes', coalesce((select jsonb_agg(column_name order by column_name) from ins), '[]'::jsonb),
  'tablas_faltantes', coalesce((select jsonb_agg(object_name order by object_name) from deps where relation_oid is null), '[]'::jsonb)
) as preflight_pr74 from state;
