# Contratos persistentes de PROD

## Calendarios compartidos: contrato vigente en PROD (RED)

La instalación OFF descrita a continuación es una fase completada, no el estado operativo. Tras el corte, motor y gestor están activos por cohorte, el rol dedicado admite LOGIN y el RPC anterior de Calendar ya no es ejecutable por clientes. La parada del motor no reabre V2.

El paquete revisable está en `cloud/supabase/operations/prod/cal-shared`. Su manifiesto fija los bytes SQL; el generador comprueba nueve entradas históricas inmutables. Solo admite instalación nueva con Calendar V2/005 y REG-OPEN integrados, R2-B estándar abierto, y sin objetos parciales. No se aplican de nuevo las migraciones DEV. La instalación en una transacción conserva escritor V2 y finalize preexistentes, gates OFF y rol NOLOGIN. Separa el alta del rol de su aprovisionamiento posterior. CSV usa el contrato existente de `contact.create`: no requiere DDL.

El cohort privado no concede roles ni capabilities. El corte global drena V2, revoca y prueba el rechazo como cliente antiguo antes de admitir al primer propietario, todo en una transacción. Una admisión posterior reconcilia solo a ese propietario bajo lock y límite de tiempo; una procedencia fuerte que abarque historias distintas es STOP, no una fusión. Un calendario conectado o pausado ocupa el cupo; ICS queda fuera. El verificador de estado y la consulta de membresía permiten reconciliar respuestas perdidas sin repetir escrituras.

Requiere captura y restauración fresca verificadas, ensayo aislado sobre esa restauración y ventana tranquila. Tras un commit confirmado: detener el nuevo motor sin reotorgar V2, conservar historial, notas, claves y cohort; recuperación por corrección hacia adelante. No usar una restauración destructiva como rollback ordinario.

## REG-OPEN-01: admisión libre configurable (integrada en main; cierre PROD pendiente de acreditar)

`PROD CONTRACT CHANGE`, clasificación RED, integrado en main mediante PR #62. Añade una fuente de admisión libre persistente independiente de allowlist e invitaciones, con configuración OFF por defecto. No habilita altas al instalar ni transforma cuentas existentes. Conserva las firmas de bootstrap/acceso consumidas por el runtime, el gate R2-B y los contratos de ownership/capabilities/RLS. La admisión libre completada sobrevive a OFF; los bloqueos y revocaciones prevalecen. La lectura pública no es un permiso de alta.

La recuperación previa a COMMIT es transaccional. Después de COMMIT se preservan configuración, admisiones y auditoría; cerrar el interruptor detiene nuevas admisiones, no revoca las completadas. El runtime anterior conserva sus RPCs y puede operar con la expansión, aunque no ofrece el control ni el CTA abierto. No restaurar funciones SQL anteriores que ignoren las nuevas admisiones ni eliminar sus tablas como rollback. Ante drift o fallo de seguridad: mantener OFF, detener activación y aplicar forward-fix revisado.

La evidencia del cierre OFF, la comprobación operativa pendiente y el alcance de smoke se mantienen en el [cierre OFF y activación pendiente de Registro libre](ACTIVE_PLAN.md#registro-libre-reg-open-01-cierre-off-y-activación-pendiente). No usarla como evidencia de alta pública.

Corrección incremental `202611200002`: cambio RED integrado en main. El switch único admite nuevas identidades públicas verificadas en `open` y `test_only`; esas admisiones conservan acceso tras OFF sin modificar miembros, setter ni permisos de R2-B. El owner confirma `paused` como parada global, incluida la admisión pública. No hay backfill, DDL nuevo ni transformación de cuentas existentes. La instalación exige OFF y drenaje de altas/cambios administrativos; no se reaplica `202611190001`, ya ejecutada en DEV. Recuperación: OFF y forward-fix preservando admisiones, nunca restaurar el filtro anterior que dejaría fuera a las nuevas cuentas. Los gates de aprobación SQL, backup recuperable PROD y smoke real siguen vigentes; pruebas PostgreSQL aisladas no sustituyen Auth/OAuth real.

Secuencia por ambiente: preflight read-only -> aprobación SQL independiente -> migration -> verifiers estructurales/de comportamiento -> runtime -> smoke autorizado con cuentas de prueba -> decisión explícita de activar. En PROD, antes de SQL se requiere gate de backup recuperable/restore y revisión de la ventana de instalación conforme al runbook; no reutilizar un respaldo antiguo como si cubriera escrituras posteriores. No se prescribe restauración masiva de datos ni se ejecutan backups como parte de este contrato documental. Drenar altas y cambios administrativos durante el reemplazo de funciones; revisar locks y drift antes de instalar.

Abrir registro exige revisar por ambiente verificación de email, Auth Hook configurado, CAPTCHA server-side, límites de OTP/OAuth, capacidad y monitoreo de abuso. La evidencia local no certifica configuración Supabase/Google/Cloudflare ni un signup E2E real. Legal y onboarding mantienen sus gates UI vigentes, no se convierten en fronteras RLS nuevas. No activar en PROD mientras los gates remotos y el riesgo residual no estén aprobados.

La primera admisión toma locks breves para serializar la decisión frente al cierre y a vetos administrativos, incluidas tablas de invitaciones/allowlist. No mantener transacciones administrativas abiertas durante altas. Un cruce con una asignación manual de rol puede terminar en deadlock con rollback completo de la transacción afectada, nunca en una admisión parcial. PostgreSQL puede abortar cualquiera de las dos operaciones: no se presume confirmado un cambio administrativo fallido, que debe releerse y reintentarse si corresponde. Este coste de contención requiere seguimiento en DEV antes de abrir el registro, sin ampliar aquí los escritores administrativos existentes.

## Calendar admin-only y frontera de escritura 005 (histórico)

El [contrato histórico 005](https://github.com/sahudson-prog/crm-networking-cloud/blob/d740cc8ab214a632bda252f18842c91cce875231/docs/PROD_CONTRACTS.md#calendar-admin-only-y-frontera-de-escritura-005-histórico) conserva la secuencia, archivos y verificadores del escritor anterior. No es una ruta habilitada: tras CAL-SHARED no reactivar el escritor Calendar V2 ni devolver permisos al wrapper o a los helpers. El retiro no autoriza cambiar login Google, Contacts o Gmail.

## Calendar independiente: contrato integrado en PROD

Este encabezado conserva el enlace del documento de ingestión. El [contrato histórico V2](https://github.com/sahudson-prog/crm-networking-cloud/blob/d740cc8ab214a632bda252f18842c91cce875231/docs/PROD_CONTRACTS.md#calendar-independiente-contrato-integrado-en-prod) documenta las migrations 001–005, cursores, recibos, locks y verificadores anteriores al corte. No describe permisos vigentes. Mantener datos y recibos; no reotorgar RPC antiguas ni dar por recuperada la sincronización por volver al runtime anterior. Para la operación actual, ver [CAL-SHARED](#calendarios-compartidos-contrato-vigente-en-prod-red).

## Propósito y alcance

Proteger el estado persistente de Coffeecito al promover versiones completas de software. Este documento define clasificación y revisión de cambios; no congela todo el schema ni reemplaza los documentos de datos, seguridad o arquitectura.

Los contratos se identificaron en código y SQL locales. Esto no certifica por sí solo la paridad continua con DEV remoto. La baseline y sus controles automáticos viven en `cloud/supabase`; fueron validados sobre bases vacías desechables y aplicados en PROD, donde los verificadores estructural, de acceso, Google y reset/merge pasaron.

## UX-DATE-01: integrado y validado en PROD

`PROD CONTRACT CHANGE` integrado y validado en PROD según el owner. `202611040001_networking_history_policy_v1.sql` agrega singleton global M (1–12, default 6), revisión, RPCs de lectura/administración y guarda DB de inicio inmutable. No transforma datos. Puede rechazar nuevos ciclos antiguos que el runtime anterior admitía; fechas legacy conocidas no se reescriben. Configuración legacy desconocida sigue permitiendo su inicio real una vez.

`202611040002_history_import_context_v1.sql` exige el cuerpo exacto de los writers ICS/Google antes del primer DDL. Añade wrappers históricos con contexto de ciclo/política y un wrapper periódico sin ventana; revoca EXECUTE cliente de las entradas antiguas. Reutiliza todo el writer ICS salvo su gate civil UTC antiguo y no reemplaza el núcleo Google. Conserva ownership, RLS, ACL internas, validación, scopes y search_path vacío. Sin excepciones legacy personales; la ventana móvil no altera cursores ni fechas persistidas. No garantiza que un cliente manipulado declare correctamente el modo Google: el owner aprobó regular las operaciones históricas y preservar incremental, sin ampliar a verificación de procedencia.

Orden obligatorio por ambiente: preflight `202611040001_preflight_networking_history_policy_v1.sql` -> autorización SQL/recuperación -> migration 001 -> verifier `202611040001_verify_networking_history_policy_v1.sql` -> preflight `202611040002_preflight_history_import_context_v1.sql` -> autorización -> migration 002 -> verifier `202611040002_verify_history_import_context_v1.sql` -> runtime nuevo -> smoke autorizado. Archivos en `cloud/supabase/preflight`, `migrations` y `verifiers`. Preflights no exponen PII; conflicto/objeto existente/drift = STOP, nunca reparar automáticamente.

Pausar mediante el gate R2-B existente, sin tester habilitado. Antes de autorizar SQL, detener nuevas solicitudes y comprobar que las transacciones admitidas previamente terminaron; la pausa no cancela una operación en curso. Preflight 002 exige paused y la migration vuelve a comprobar la única fila del gate bajo bloqueo de tabla hasta COMMIT: open/test_only producen STOP antes del DDL y una reapertura concurrente debe esperar. Mantener paused tras los verifiers; habilitar test_only únicamente con el runtime nuevo y pasar a open después del smoke aprobado. Verificar los permisos service_role administrados por ese gate, sin crear otro mecanismo ni finalizar sesiones automáticamente.

Tras 002, el runtime anterior falla al escribir Google/ICS: no es un rollback funcional. No habilitar operaciones entre SQL y runtime, ni reotorgar V1 para solucionar un fallo. Fallo antes de COMMIT revierte todo; después, preservar schema/datos, mantener paused y preparar forward-fix o runtime compatible. Google mantiene atomicidad por ítem y no avanza cursor ante fallo; ICS es atómica por lote. PROD conserva respaldo recuperable, mantenimiento y gates independientes; DEV sigue la [política de ambiente desechable](ENVIRONMENTS.md#dev). No asumir PITR.

La guarda de inicio rechaza fechas infinitas tanto en INSERT como en UPDATE, incluida configuración legacy. La migration 001 bloquea escritores de ciclos durante su comprobación de datos previos y la instalación de la guarda; ante incompatibilidad falla sin reparación. Los verifiers certifican estructura exacta del singleton, constraints/FK validados, owner, ACL (incluidas columnas y helpers privados), firmas, cuerpos y propiedades de seguridad. Un PASS no sustituye el drenaje operativo ni el smoke del runtime.

Los verificadores antiguos de EXECUTE V1 y límite ICS legacy quedan superados solo para esos contratos por los nuevos verifiers. No reejecutar migrations previas ni forzar verificadores obsoletos. Las pruebas locales aisladas no certificaban drift remoto ni Review/Apply real; el release Beta UX V1 y su smoke PROD fueron confirmados posteriormente por el owner.

## Qué se promueve y qué permanece

Seguimiento V1: `PROD CONTRACT CHANGE` aditivo `202610300002_tracking_snapshot_v1.sql` añade solamente `current_user_tracking_snapshot_v1()`, SECURITY INVOKER/STABLE, search_path vacío, EXECUTE exclusivo authenticated y RLS de fuentes existentes. No añade tablas, transforma filas ni modifica escritores. Requiere R2-B y Oportunidades 002/003/004 + cierre 202610300001; no repetir migrations instaladas. Según el owner, 002/verifier pasaron en DEV y PROD.

Orden para ambientes sin 002: preflight `202610300002_preflight_tracking_snapshot_v1.sql` -> recuperación aprobada -> migration -> `202610300002_verify_tracking_snapshot_v1.sql` -> 003/verifier antes del runtime nuevo -> smoke. El preflight exige ausencia de función y contratos de lectura disponibles; drift = STOP. Error de instalación revierte transaccionalmente. Tras COMMIT, conservar RPC/datos y volver al runtime anterior compatible o preparar forward-fix; no restaurar datos globales ni aplicar reparaciones DEV. PROD mantiene respaldo recuperable y autorización independiente. No hay ventana de transformación masiva ni backfill.

El contrato de Cafés/Total cafés usa el forward-fix `202610300003_tracking_coffees_v1.sql`, que sustituye únicamente el cuerpo de la misma RPC read-only e incorpora `contacts.networking_status` y `transitions.previous_status/id` al JSON. Conserva firma, owner postgres, SECURITY INVOKER/STABLE, search_path vacío, EXECUTE exclusivo authenticated y RLS de fuentes. Preflight `202610300003_preflight_tracking_coffees_v1.sql` certifica el cuerpo 002 exacto antes del primer DDL; verifier `202610300003_verify_tracking_coffees_v1.sql` certifica el cuerpo nuevo y contratos de seguridad. En ambiente sin Seguimiento, instalar/verificar 002 y después preflight/instalar/verificar 003 antes del runtime nuevo. El runtime anterior tolera campos JSON adicionales; la migration es transaccional y no transforma datos. Tras COMMIT, conservar schema y usar runtime anterior compatible o forward-fix; PROD requiere backup recuperable y autorización independientes. Según el owner, 003/verifier pasaron en DEV y PROD; no reejecutarlos por este cierre documental.

- Se promueve una revisión aprobada e identificable de código, dependencias y assets de `cloud/web`. DEV continúa evolucionando; nunca se convierte físicamente en PROD.
- PROD conserva su proyecto Supabase, usuarios Auth, IDs, datos personales, configuraciones de usuario, allowlist, asignaciones administrativas, conexiones y registros operativos. Nunca se reemplazan por un dump de DEV.
- Catálogos globales también persisten: sus actualizaciones deben ser explícitas y preservar referencias y ajustes productivos; no se restauran indiscriminadamente con cada release.
- Secrets, configuración Auth/OAuth, redirects y cualquier Storage existente pertenecen al ambiente. No se copian desde DEV ni se reinicializan al desplegar software.
- DEV y PROD comparten arquitectura lógica, con datos y configuración separados. Las variables públicas de Next.js se incorporan al build: promover una revisión no significa reutilizar un `.next` construido contra DEV.
- Los cambios de DB se aplican mediante evoluciones controladas sobre PROD existente. Antes de una release relevante debe existir backup recuperable y rollback definido. Una ventana nocturna puede bloquear temporalmente el uso si el cambio lo exige.

## Contratos identificados

### Identidad y acceso

`auth.users.id`, `profiles.id`, `auth.uid()` y las referencias `user_id` sostienen el ownership. No recrear identidades ni reasignar UUIDs al desplegar. La elegibilidad utiliza el email canónico de Auth, la allowlist normalizada y `user_access_profiles`, sin convertir el email en sustituto del ID interno.

Son sensibles los códigos de roles, planes y capabilities, su precedencia y asignaciones; `current_user_app_access_status()` devuelve `allowed`/`reason`, y `current_user_has_capability(p_capability_code)` decide permisos. El trigger `handle_new_auth_user_profile` y el hook `hook_enforce_app_access_allowlist` mantienen altas fail-closed. Crear la función SQL no equivale a habilitar el hook en Dashboard.

Evidencia: [acceso efectivo](../cloud/web/lib/appAccess.ts), [administración](../cloud/supabase/add_app_access_admin_v0_1.sql) y [seguridad](SECURITY_ACCESS.md).

### Datos consumidos y relaciones

Los nombres, tipos, nulabilidad, valores persistidos y unicidad usados por consultas y upserts son interfaces, no detalles internos intercambiables. Casos críticos:

- `contacts`: `id`, `user_id`, `display_name`, `company`, `role`, `networking_status`, `networking_focus`, `is_headhunter` y marcas de ciclo de vida; métodos en `contact_emails`/`contact_phones` enlazados por `contact_id`.
- `interactions` y `interaction_participants`: conservar identidad y asociaciones; `referrals` conserva contacto referente y contacto vinculado opcional.
- `objectives` y `contact_objective_assignments`: preservar IDs, relaciones y unicidad contacto/objetivo.
- `external_contact_ids`, `external_contact_snapshots`, `external_interaction_sources`, `sync_cursors` y `sync_change_suppressions`: sus claves y referencias sostienen deduplicación y continuidad de sincronización, no son datos descartables de despliegue.
- `user_settings`, `todos`, `object_review_state` y `action_invocations`: claves y payloads persistidos consumidos por la app requieren compatibilidad de lectura, no solo existencia de tabla.
- OBJ-02 R1 conserva `profiles.full_name` y `user_settings.Fecha_Inicio_Networking` como fuentes existentes, y expande `profiles` con una situación profesional nullable más RPCs estrechas. La columna, el constraint de catálogo exacto, el trigger estrecho de fecha, las ACL y la composición de verificadores son `PROD CONTRACT CHANGE`; el preflight debe detener el rollout ante fechas legacy incompatibles o un contrato homónimo distinto, y el runtime nuevo requiere instalar y verificar primero la migration del ambiente.
- Para el cutover DEV de OBJ-02 R1, la captura estructural read-only documenta los objetos afectados pero no sustituye un backup. Ante fallo de migration se depende del rollback transaccional; ante verifier o smoke fallido se conserva el runtime anterior compatible, se preservan schema/datos expandidos y se prepara un forward-fix. El DEV actual es desechable; aplicar la política vigente de [ENVIRONMENTS.md](ENVIRONMENTS.md#dev). PROD mantiene su gate independiente de backup recuperable.
- OBJ-02 R2-A es `PROD CONTRACT CHANGE`: añade ciclos, `objectives.cycle_id` y dos ledgers internos, amplía el reset nominal y crea triggers sobre Prioridades, perfil y contactos. Su preflight y migration admiten solo los cuerpos exactos del reset canónico y del script independiente sin `sync_change_suppressions`, ambos con firma, owner, `SECURITY DEFINER`, `search_path` vacío y ACL endurecida; la migration instala siempre el reset completo. Un cuerpo o permiso diferente bloquea el cutover. La migration es expand-compatible con el runtime anterior, no expone cierre/reinicio y debe ejecutarse solo después de preflight y recuperación aprobada; verifiers estructural, comportamental, compuesto y reset deben pasar antes de desplegar cualquier consumidor R2.
- OBJ-02 R2-B es `PROD CONTRACT CHANGE`: migration `202610270002` añade instantes/zona/resultado de ciclo, observaciones de cierre, unicidad de Prioridades por ciclo, RPCs de contexto versionado y revoca el merge anterior a clientes. El gate de acceso efectivo queda `paused` al instalarse; un operador puede pasar a `test_only` para un Auth user y después a `open`. Los dos RPCs de servidor con `service_role` se revocan durante la prueba y se reotorgan al abrir. El runtime R2-A deja de ser seguro para escribir al instalar la migration. El cutover requiere pausa efectiva, preflight `clean_install`, decisión de recuperación, migration, verifier, prueba controlada local contra DEV, smoke autenticado del SHA candidato en el runtime DEV local y solo después apertura; detalle en `docs/planning/OBJ-02-R2B-DEV-CUTOVER.md`. Una migration fallida revierte transaccionalmente. Después del commit conservar schema/datos y usar forward-fix o restauración coordinada validada. Para el DEV actual rige su política de ambiente desechable en [ENVIRONMENTS.md](ENVIRONMENTS.md#dev); PROD tiene su gate independiente de backup recuperable. Antes del merge PR #45, DEV tuvo ambas migrations y verifiers R2-B PASS según el operador; el estado remoto posterior no se verifica en esta tarea.
- El forward-fix `202610280001` también es `PROD CONTRACT CHANGE`: revoca `apply_google_contact_sync_change_v1(uuid,jsonb)` a clientes y concede solo `apply_google_contact_sync_change_r2b(uuid,jsonb,uuid,text)` a `authenticated`. La nueva RPC conserva ownership, capability y scopes del escritor Google existente, exige el token de ciclo incluso en ausencia de ciclo y toma el bloqueo de usuario antes de escribir. El runtime que aún llama la RPC V1 deja de sincronizar contactos al instalarla; mantener el gate `paused` hasta desplegar y comprobar el cliente nuevo. No transforma filas ni timestamps; un fallo de instalación revierte la transaction, y uno posterior exige mantener `paused` y forward-fix, no reabrir V1. Para DEV rige la política de ambiente desechable; PROD exige backup recuperable, ventana y gates independientes.
- `Avísame` es un `PROD CONTRACT CHANGE`: `202610290001` añade dos tablas y dos RPCs sin alterar lectores del runtime anterior ni el reset de datos propios. La solicitud sobrevive a ese reset y a cambios de ciclo; solo se purga por retirada, eliminación efectiva de Auth o cierre de la lista por modalidad. Preflight fail-closed y verifier deben pasar por ambiente antes de publicar el cliente. La migration es transaccional y no transforma filas existentes; fallo previo al commit revierte. Después del commit, conservar datos y aplicar forward-fix o rollback de runtime compatible; no borrar la tabla a ciegas porque puede contener solicitudes nuevas. PROD requiere backup recuperable y aprobación del gate SQL, sin asumir PITR. Según el owner, migration y verifier pasaron en PROD como parte de PR #47.
- Oportunidades V1 es un `PROD CONTRACT CHANGE`: `202610290002` añade tablas de oportunidad/vínculos/auditoría, RPCs estrechas y amplía el wrapper R2-B de fusión sin transformar datos existentes. El runtime anterior no las consume y permanece compatible con el schema expandido. Exige preflight, backup/recuperación aprobados, migration transaccional y verifier antes del runtime nuevo por ambiente. Un fallo antes de COMMIT revierte; después, volver al runtime anterior conserva schema/datos y permite un forward-fix, no un `DROP` de oportunidades que ya puedan contener datos. La fusión de contactos cambia su contrato persistente y debe probarse con roles efectivos y ciclos. Según el owner, migration y verifier pasaron en PROD como parte de PR #47.
- Su preflight y migration exigen el cuerpo canónico R2-B normalizado solo en saltos de línea, owner, firma, seguridad y ACL del wrapper que reemplazan; cualquier drift u objeto Oportunidades preexistente provoca STOP antes del DDL. No son scripts de reparación ni de reinstalación. Ejecutar también los verifiers vigentes R2-B y Avísame, sin reejecutar sus migrations ni alterar su gate. Ante un fallo posterior al commit conservar tablas, vínculos, auditoría y wrapper expandido; un rollback del runtime no autoriza restaurar aisladamente el wrapper viejo, que perdería la herencia de vínculos nuevos.
- `202610290003` es un `PROD CONTRACT CHANGE` forward-only posterior a `202610290002`, instalada en DEV y PROD según el owner. Añade guardas transaccionales para vínculos Interacción-Oportunidad basados en participantes; el runtime anterior sigue compatible pero altas antes admitidas pueden rechazarse. Preflight bloquea datos legacy incompatibles sin repararlos. La migration es transaccional; un fallo revierte sin cambios. Después del commit, preservar vínculos y datos y aplicar forward-fix ante regresión; no revertir `202610290002` ni eliminar tablas. PROD exige backup recuperable y aprobación independiente para ambas migrations en orden, verifiers y smoke antes del runtime nuevo.
- `202610290004` es un `PROD CONTRACT CHANGE` local posterior a 002/003, sin modificar esos archivos instalados. Reemplaza exclusivamente el cuerpo validado de `save_opportunity_v1` y añade lector/helper de elegibilidad para metadata y soft-delete opcional. No añade `is_deleted`, transforma datos ni modifica permisos de tablas; conserva la firma anterior de guardado. El runtime corregido requiere 004 antes de leer Interacciones. El runtime previo conserva sus RPCs, pero su lector con `is_deleted` no queda reparado solo por instalar SQL: el cutover requiere ambos componentes. Instalación conjunta futura: preflight 002 -> 002 -> preflight 003 -> 003 -> preflight 004 -> 004 -> verifiers 002/003/004, sin habilitar el runtime Oportunidades entre pasos. DEV con 002/003 instaladas ejecuta solo preflight 004, 004 y los tres verifiers. La cadena fue ensayada localmente sin `is_deleted`; el preflight remoto aún puede detectar otro drift y debe detenerse. Fallo dentro de migration revierte; fallo posterior exige preservar datos, detener el smoke y forward-fix, no volver a introducir el cuerpo incompatible de 002. PROD mantiene backup recuperable, revisión de recuperación y autorización propios; no asumir PITR ni certificar éxito remoto desde pruebas locales.
- `headhunter_companies`/`headhunter_company_domains` y catálogos de acceso: IDs, códigos y relaciones globales deben sobrevivir actualizaciones de semillas.

Esta lista identifica fronteras, no enumera todas las columnas. Para cada cambio, contrastar consultas afectadas con [SQL real](../cloud/supabase) y [modelo de datos](DATA_MODEL.md), incluidas FKs, cascadas y claves usadas por `onConflict`.

### Cierre de Oportunidades: fase local 202610300001

`PROD CONTRACT CHANGE` autorizado localmente: separar cuatro etapas de la situación activa/finalizada/anulada. Requiere 002/003/004; no modifica sus archivos. Añade `situation` generada, constraint exacto de resultados por etapa, causa opcional para cualquier resultado y `save_opportunity_v2`. La RPC V1 conserva firma/ACL pero rechaza escrituras con `opportunity_runtime_upgrade_required`: no se permite que el cliente viejo de cinco columnas modifique el contrato nuevo. El runtime anterior a Oportunidades no consume estos objetos; el candidato de cinco columnas no es un rollback funcional de Oportunidades después de esta migration.

Preflight read-only: `cloud/supabase/preflight/202610300001_preflight_opportunity_closure_v1.sql`. Certifica el contrato instalado, informa solo recuentos stage/result y tamaño; cualquier fila legacy `finished` (incluida anulada) exige STOP y resolución explícita por el owner. No se infieren etapas desde resultados ni auditoría, ni se reescriben eventos. Pausar escritores de Oportunidades y cerrar sesiones del candidato viejo durante el cutover. La columna generada almacenada requiere bloqueo/rewrite de la tabla: revisar tamaño y ventana antes de autorizar.

Orden conjunto futuro: preflights y migrations 002 -> 003 -> 004; verifiers 002/003/004 en esa fase; preflight 202610300001 -> migration 202610300001 -> verifier compuesto `cloud/supabase/verifiers/202610300001_verify_opportunity_closure_v1.sql` -> runtime de cuatro columnas -> smoke. DEV con 002/003/004 ya instaladas según el owner aplica solo la fase nueva tras su gate. El verifier compuesto sustituye los checks de etapa/cuerpo de 002/004 y conserva los de tablas, RLS, ACL, ownership, vínculos, idempotencia y participantes; no ejecutar verificadores de contratos superados como si fueran el contrato actual.

Recuperación: preflight fallido no cambia datos; migration fallida revierte íntegramente, incluidas funciones/ACL. Después de COMMIT preservar schema, filas, causas y auditoría; detener escrituras, diagnosticar y aplicar forward-fix. No volver al SQL viejo ni borrar situación/causas. PROD requiere captura/backup recuperable aprobado y ventana independiente; no asumir PITR. DEV requiere decidir respaldo adicional si hay datos irremplazables. Las pruebas locales no certifican filas ni instalación remotas.

### RPC y permisos efectivos

Conservar nombre, parámetros, tipos, respuesta, errores esperados y autorización de las RPC consumidas. Además de acceso efectivo, son críticas:

- `admin_list_app_access_allowlist`, `admin_authorize_app_access_email`, `admin_revoke_app_access_email` y `admin_get_app_access_diagnostic`: administración estrecha, `admin.manage_access`, auditoría y guard de auto-revocación. No sustituirlas por CRUD cliente de allowlist.
- `merge_contacts_deep` y `reset_current_user_app_data_v0_1`: alcance sobre datos existentes, confirmación y ownership. Cambiar sus tablas afectadas requiere revisión explícita de efectos destructivos.
- `validate_contact_sync_storage_v0_1`: respuesta de diagnóstico consumida por importación.

RLS habilitado, policies, grants de tabla/función, rol invocador, `SECURITY DEFINER`/`INVOKER` y `search_path` constituyen un contrato conjunto. Una policy existente con RLS deshabilitado no protege; una función invoker puede fallar si otra migration retira grants que necesita. Validar permisos efectivos con roles reales, no solo texto SQL.

Evidencia: [acciones administrativas](../cloud/web/lib/betaAccessAdminActions.ts), [merge](../cloud/web/lib/contactMergeActions.ts), [reset](../cloud/supabase/reset_current_user_app_data_v0_1.sql) y [acciones](ACTIONS.md).

### Google Connected Account

Login de identidad y autorización Google de datos son flujos separados. La cuenta actual debe coincidir con el email canónico normalizado de la sesión; los scopes efectivos requieren verificación, no intención declarada por el cliente.

`connected_accounts` conserva SELECT de `authenticated` sujeto a RLS, sin INSERT/UPDATE/DELETE directos del cliente. `finalize_google_connected_account_verified(uuid,text,text[])` es ejecutable por `service_role`, no por roles cliente; `disconnect_current_user_google_connected_account(uuid)` permite la operación propia autenticada, validando acceso y ownership.

La ruta `/api/google/connected-account/finalize` verifica sesión, app access y evidencia Google antes de persistir. Sus respuestas, la unicidad canónica y las FKs hacia la cuenta son contratos. Un deploy no revoca conexiones ni reinicia permisos; no reejecutar scripts históricos que deduplican o invalidan autorizaciones como si fueran inicialización inocua.

Evidencia: [migration canónica](../cloud/supabase/canonical_google_connected_account_v0_1.sql), [ruta server-side](../cloud/web/app/api/google/connected-account/finalize/route.ts) y [conector](connectors/GOOGLE.md).

### Configuración de ambiente y Storage

Las variables, proyectos, redirects, proveedores Auth/OAuth, CAPTCHA y hosting pertenecen al ambiente. Su inventario y separación DEV/PROD viven en [ENVIRONMENTS.md](ENVIRONMENTS.md). Al promover una revisión, URL, claves, audience Google y configuración externa deben seguir correspondiendo al mismo ambiente; no se copian valores DEV hacia PROD.

No se identificó uso funcional de buckets/objetos Storage en el runtime inspeccionado; aparece una previsión de cuota. No afirmar que Storage remoto esté vacío: inventariarlo antes de un cambio de infraestructura y preservar cualquier objeto/policy existente.

## Clasificación del cambio

- **GREEN: cambio normal.** No afecta contratos persistentes: copy, layout o refactor interno que conserva interfaces y comportamiento de acceso/datos. Validación proporcional, sin exigir migration.
- **YELLOW: evolución compatible.** Añade estructura sin romper lectores/escritores actuales: columna opcional, índice o nueva RPC sin retirar la anterior. Requiere migration y verificación de compatibilidad; revisar defaults, locks y coste de ejecución. Una adición no es automáticamente inocua.
- **RED: PROD CONTRACT CHANGE.** Altera identidad, datos existentes, permisos o compatibilidad: renombrar/eliminar campos consumidos, cambiar tipos/valores/IDs, firmas RPC, RLS/grants, almacenamiento, canonización de cuentas u OAuth persistente. También un cambio solo en código puede ser RED.

El nivel depende del efecto, no únicamente de la carpeta modificada. El schema puede evolucionar: preferir expandir primero y retirar después de migrar consumidores y datos.

## Regla para agentes y aprobación

La instrucción permanente mínima vive en [AGENTS.md](../AGENTS.md); este documento conserva el detalle para no cargar cada tarea con un manual de release.

Se puede redactar un archivo de migración en la rama de una tarea autorizada; redactar no autoriza aplicarlo. **Antes de aplicarlo en cualquier base**, incluso local, de prueba, desechable, DEV o PROD, obtener el OK explícito del dueño para el archivo o SHA exacto y el ambiente identificados. Si cambia el SQL, el ambiente o el impacto material, volver a revisión. Correr un test que aplica la migración también es aplicarla.

Una autorización explícita cubre solo el paso aprobado y no se pide de nuevo. Si aparece un riesgo material nuevo, informarlo y detener ese paso hasta que el dueño decida. Los OK de SQL, respaldo, push, PR, merge y despliegue se mantienen separados; no inferir uno de otro.

La revisión debe incluir:

- Explicación en simple: qué problema resuelve y cómo funciona el cambio.
- Por tabla: qué se agrega, modifica o elimina; si cambia datos existentes, índices, constraints o relaciones; y si existe backfill o pérdida de información. Si no cambia tablas, indicarlo.
- Efectos fuera de tablas: funciones, permisos, RLS, acceso y dependencias que cambian.
- Compatibilidad, verificación, riesgos, recuperación y ventana necesaria. Para RED, identificarlo como `PROD CONTRACT CHANGE` antes de implementar; no incorporarlo silenciosamente a una tarea normal. El respaldo y la aprobación de PROD siguen el [runbook](RELEASE_RUNBOOK.md#backup-lógico-y-ensayo-de-recuperación-prod) y no quedan autorizados por aprobar el diff.

Rollback de software no deshace una migration ni recupera datos. Debe seguir funcionando la versión anterior con la DB resultante, o existir recuperación ensayada con ventana y pérdida potencial de datos explicitadas. Nunca sustituir PROD por DEV como rollback.

## Controles propuestos, todavía no instalados

- **Warning por diff sensible:** comparar revisión candidata con la revisión productiva aprobada e identificada; señalar SQL, Auth, ruta Google, permisos y configuración. En revisión local incluir archivos nuevos. No bloquear por nombre de carpeta ni inferir RED solo por coincidencia de texto.
- **Warning de contrato:** solicitar clasificación y evidencia de impacto cuando cambia una interfaz o configuración sensible; derivar al owner correspondiente sin auditar toda la documentación.
- **Fallo por integridad:** una vez desplegada la baseline y disponible el registro de migrations aplicadas, comparar hashes y rechazar la edición de una migration ya desplegada. Evoluciones nuevas se añaden, no reescriben historia aplicada.
- **Fallo por incompatibilidad demostrada:** en Supabase desechable ejecutar bootstrap y evolución con fixtures sintéticas, verificar firmas/respuestas consumidas, integridad y aislamiento; probar usuario permitido, revocado, otro propietario, anon y privilegios administrativos. Comprobar también permisos de RPC internas y operaciones `SECURITY DEFINER` estrechas como reset y merge. El runner debe devolver error si cualquier assertion falla, aunque SQL haya terminado sin excepción.
- **Fallo por exposición confirmada:** revisar diffs/artefactos para claves secretas, service role cliente, `.env.local` versionado o seeds con datos personales; detectar nombres `NEXT_PUBLIC_*` sensibles. Los valores ambiguos generan revisión, no se imprimen. No marcar una publishable/site key pública como secreto por su nombre.
- **Gate de release propuesto:** RED sin aprobación/plan de recuperación impide promover a PROD, no editar DEV. Builds y ensayos no ejecutan operaciones remotas ni despliegues automáticos.

## Documentación y siguiente paso

Mantener [ARCHITECTURE.md](ARCHITECTURE.md) como arquitectura lógica compartida y [ENVIRONMENTS.md](ENVIRONMENTS.md) como owner doc de configuración por ambiente sin valores sensibles. El [runbook](RELEASE_RUNBOOK.md) contiene promoción, mantenimiento, respaldo y recuperación.

Antes de automatizar, acordar revisión base de comparación, registro de migrations desplegadas y criterios de recuperación. El repo por sí solo no demuestra paridad continua con DEV remoto. Las futuras evoluciones deben ensayarse con fixtures sintéticas y verificadores antes de aplicarse en PROD.

## CAL-SHARED-03 a 06: antecedentes de los paquetes DEV

Los [antecedentes de los incrementos DEV 03–06](https://github.com/sahudson-prog/crm-networking-cloud/blob/d740cc8ab214a632bda252f18842c91cce875231/docs/PROD_CONTRACTS.md#cal-shared-03-a-06-antecedentes-de-los-paquetes-dev) conservan el orden, los cambios y los verificadores de los paquetes originales. No aplicar ni repetir dichos incrementos DEV en PROD: rigen el paquete consolidado, su manifiesto y el procedimiento vigente del runbook.
