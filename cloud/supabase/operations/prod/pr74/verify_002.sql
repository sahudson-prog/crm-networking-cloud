-- PR #74. Verificador de catálogo de solo lectura para 002.
with target as (
  select to_regclass('public.interaction_participants') as t,
         to_regclass('public.interaction_participants_one_coffee_date_idx') as idx,
         to_regprocedure('public.select_contact_coffee_date_v1(uuid,uuid,boolean)') as f,
         to_regprocedure('public.merge_contacts_deep(uuid,uuid[],jsonb,text)') as m
), checks as (
  select
    exists(select 1 from pg_attribute a join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
      where a.attrelid=t and a.attname='is_coffee_date' and a.attnum>0 and not a.attisdropped
        and a.atttypid='boolean'::regtype and a.attnotnull and pg_get_expr(d.adbin,d.adrelid)='false') as marca,
    exists(select 1 from pg_index i
      where i.indexrelid=idx and i.indrelid=t and i.indisunique and i.indisvalid and i.indisready and i.indnkeyatts=2
        and pg_get_indexdef(i.indexrelid,1,true)='user_id' and pg_get_indexdef(i.indexrelid,2,true)='contact_id'
        and regexp_replace(lower(pg_get_expr(i.indpred,i.indrelid)),'[[:space:]()]','','g')='is_coffee_dateandcontact_idisnotnull') as indice,
    exists(select 1 from pg_proc p where p.oid=f and p.prosecdef and pg_get_userbyid(p.proowner)='postgres'
      and 'search_path=public, pg_temp'=any(p.proconfig)
      and md5(replace(p.prosrc,chr(13),''))='c46c9b0108c58f4489c40d81edd3aae4') as selector_002,
    exists(select 1 from pg_proc p where p.oid=m and p.prosecdef and pg_get_userbyid(p.proowner)='postgres'
      and md5(replace(p.prosrc,chr(13),''))='0cce7706213144cfff3038eabe28bf18') as fusion_002,
    coalesce(has_function_privilege('authenticated'::name,f::oid,'EXECUTE')
      and not has_function_privilege('anon'::name,f::oid,'EXECUTE')
      and not has_function_privilege('service_role'::name,f::oid,'EXECUTE')
      and not has_function_privilege('supabase_auth_admin'::name,f::oid,'EXECUTE'),false) as ejecucion,
    coalesce(not has_any_column_privilege('authenticated'::name,t::oid,'UPDATE')
      and (select not has_column_privilege('authenticated'::name,t::oid,a.attnum,'INSERT')
            and not has_column_privilege('anon'::name,t::oid,a.attnum,'INSERT,UPDATE')
           from pg_attribute a where a.attrelid=t and a.attname='is_coffee_date' and a.attnum>0 and not a.attisdropped),false) as marca_protegida,
    not exists(select 1 from (values ('id'), ('user_id'), ('interaction_id'), ('contact_id'),
                      ('email_identity'), ('role'), ('created_at')) required(nombre)
      where not exists(select 1 from pg_attribute a
        where a.attrelid=t and a.attname=required.nombre and a.attnum>0 and not a.attisdropped
          and has_column_privilege('authenticated'::name,t::oid,a.attnum,'INSERT'))) as insercion_legacy
  from target
)
select jsonb_build_object('resultado',case when marca and indice and selector_002 and fusion_002 and ejecucion
    and marca_protegida and insercion_legacy then 'PASS_002' else 'STOP_VERIFICACION_002' end) || to_jsonb(checks) as estado_pr74_002
from checks;
