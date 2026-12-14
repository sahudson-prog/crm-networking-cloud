-- Candidate. Read-only successor for the expanded audience; no identities or feed URLs.
begin read only;
set local statement_timeout = '10s';
select g.manual_engine and g.manager_enabled and g.v2_retired as servicio_activo,
       not has_function_privilege('authenticated','public.calendar_manual_sync_v2(uuid,uuid,text,jsonb)','EXECUTE') as v2_sigue_cerrado,
       (select count(*) from auth.users u where shared_calendar_v1.owner_can_use_existing_calendar(u.id)) as cuentas_elegibles,
       (select count(*) from shared_calendar_v1.rollout_owner) as miembros_historicos_piloto,
       (select count(distinct owner_id) from shared_calendar_v1.source
        where kind='feed' and removed_at is null and disconnected_at is null) as cuentas_con_calendario_conectado
from shared_calendar_v1.gate g where singleton;
rollback;
