# Modelo de datos

## Propósito

Este documento describe el modelo persistente vigente de CRM Networking en la aplicación cloud.

Su objetivo es explicar entidades, identidad, ownership, relaciones, cardinalidades relevantes, estructuras de soporte e invariantes estructurales. No reemplaza el schema SQL ni documenta algoritmos de sincronización, reglas de Coach, diseño UI, contratos de acciones internas ni seguridad detallada.

Las fuentes usadas para este corte son el schema y migrations en `cloud/supabase`, más el código actual en `cloud/web` cuando fue necesario confirmar uso real.

## Convenciones e identidad

La base persistente es Supabase/Postgres.

Las entidades locales usan IDs internos `uuid`. El ID interno de un contacto, interacción, referido u objetivo pertenece a la app y no debe confundirse con IDs de proveedores externos.

Los IDs externos viven en tablas puente o de fuente externa. Esto permite que una ficha local conserve identidad propia aunque cambien, se agreguen o se revoquen conexiones externas.

El modelo usa soft delete o desactivación en varias entidades mediante campos como `is_active`, `is_deleted`, estados o marcas equivalentes. La semántica exacta depende de cada entidad.

Los campos JSON se usan para datos flexibles, diagnósticos o estructuras derivadas. Cuando un JSON define reglas funcionales, su contrato debe documentarse en el documento de la funcionalidad correspondiente.

## Ownership y categorías de datos

El modelo separa tres categorías principales.

Datos del usuario: tablas con `user_id`, aisladas por Row Level Security. Incluyen contactos, medios de contacto, objetivos, referidos, interacciones, cuentas conectadas, sugerencias, logs y configuraciones personales.

Datos globales: catálogos compartidos por la app, como conectores disponibles, roles, capacidades, planes y maestro de empresas headhunter.

Datos técnicos de soporte: estructuras para sincronización, diagnóstico, acciones, auditoría, métricas, límites y exportaciones. Algunas son centrales para operación interna, pero no necesariamente representan una funcionalidad visible completa.

Solicitudes de contacto: `contact_requests` conserva el nombre opcional, email, motivo, submotivo de privacidad opcional, mensaje, estados operativos y de verificación de identidad, y un `user_id` opcional validado server-side cuando existe sesión. No guarda IP ni User-Agent. La tabla no expone acceso directo a roles cliente; su captura y administración usan RPCs estrechas.

Aceptaciones legales: `legal_acceptances` conserva historial por `user_id` de la aceptación explícita de Términos y reconocimiento de lectura de Privacidad. Registra versiones, hashes SHA-256 del contenido canónico, método `explicit_web` y `accepted_at` server-side. La unicidad del contrato por usuario hace idempotentes los reintentos. No almacena IP, User-Agent ni fingerprint y no expone acceso directo desde roles cliente; consulta y registro ocurren mediante RPCs estrechas que derivan ownership desde `auth.uid()`.

## Usuarios y configuración

`profiles` representa el perfil interno asociado a un usuario de Supabase Auth. Su identidad principal es `id`, que referencia `auth.users(id)`. Conserva datos básicos como `email` y `full_name`. OBJ-02 R1 añade `professional_situation_code` nullable con catálogo cerrado; la nulabilidad preserva perfiles legacy y no funciona como default implícito.

`user_settings` guarda preferencias por usuario. Usa `user_id`, `setting_key`, `setting_value` y `value_json`. El código usa `setting_value` para lectura/escritura funcional; `value_json` permanece disponible. Existe unicidad por usuario y clave. `Fecha_Inicio_Networking` nace con la fecha UTC de registro de Auth en formato `YYYY-MM-DD`. Su contrato DB acepta fechas civiles válidas ISO y legacy `DD/MM/YYYY`, rechaza vacíos, formatos inválidos y fechas futuras sin afectar otras claves. En el candidato UX-DATE-01 se conserva como compatibilidad interna periódica, sin edición desde Cuenta/tutorial ni participación en nuevas importaciones históricas. No se sincroniza con el ciclo ni se reescriben sus valores existentes.

UX-DATE-01 local añade `networking_history_policy`: singleton global con `max_history_months` entero 1–12 (default 6), `revision`, `updated_at`, `updated_by` nullable por FK a perfil con SET NULL. No contiene excepciones personales. RLS y ausencia de grants directos obligan a usar RPCs estrechas; edición por `admin.manage_access`. `enforce_cycle_start_policy_v1` impide cambiar `started_at`, `started_on` o `timezone_name` una vez conocido el inicio. El límite móvil se calcula en DB; no requiere filas diarias, backfill ni timestamps históricos inventados. Instalar las dos migrations UX-DATE-01 y verificar antes de consumir el nuevo contrato; no se afirma instalación remota.

El perfil interno no reemplaza la autenticación. La autenticación vive en Supabase Auth; `profiles` y tablas relacionadas agregan datos propios de la aplicación.

## Contactos y medios de contacto

`contacts` representa la ficha local editable de una persona dentro del CRM.

Campos estructurales principales:

- `id`: identidad local del contacto.
- `user_id`: dueño del contacto.
- `display_name`: nombre visible.
- `company` y `role`: empresa y cargo locales.
- `networking_status`: estado de networking.
- `networking_focus`: marca de foco.
- `is_headhunter`: marca de contacto headhunter.
- `headhunter_domains`: dominios asociados guardados en la ficha.
- `is_active`: ciclo de vida del contacto.
- `sync_status`: estado técnico de sincronización cuando aplica.

Eliminar explícitamente un contacto desde su ficha o en lote cambia `contacts.is_active` a `false`. Conserva la ficha, medios de contacto, asignaciones, participantes, interacciones e historial; no modifica `external_contact_ids` ni crea un tombstone del proveedor. En la misma operación, quita sus vínculos de `opportunity_contacts` y limpia `referrals.linked_contact_id` cuando la ficha retirada es la persona referida, sin tocar `referred_by_contact_id`. Quita un vínculo de `opportunity_interactions` solo si ningún contacto que queda vinculado a la oportunidad participa en esa interacción. Conserva la minuta y sus participantes. No hay limpieza retroactiva ni cambio de política para fusiones o sincronización.

Los estados de networking persistidos son:

- `Pendiente`
- `Contactado`
- `Agendado`
- `Cita concretada`
- `Agradecimiento enviado`

`contact_emails` representa correos asociados a contactos. Su identidad es propia y se relaciona con `contacts` mediante `contact_id`. Guarda `email`, `normalized_email`, `domain`, `is_primary` y `source`.

`contact_phones` representa teléfonos asociados a contactos. Se relaciona con `contacts` mediante `contact_id`. Guarda `phone`, `normalized_phone`, `normalized_phone_last8`, `is_primary` y `source`.

La unicidad de correos y teléfonos está definida dentro de cada contacto, no globalmente entre contactos. Por eso dos contactos pueden compartir un mismo correo o teléfono y seguir existiendo como fichas separadas.

## Objetivos y asignaciones

`objectives` representa objetivos profesionales declarados por el usuario.

Campos estructurales principales:

- `id`: identidad local del objetivo.
- `user_id`: dueño.
- `objective_name`: nombre visible.
- `objective_name_normalized`: nombre para comparación.
- `objective_type`: tipo de objetivo.
- `priority_level`: prioridad.
- `objective_description`: descripción opcional.
- `is_active`: ciclo de vida del objetivo.

Tipos persistidos:

- `COMPANY`
- `INDUSTRY`
- `ROLE`
- `FUNCTION`

Prioridades persistidas:

- `HIGH`
- `MEDIUM`
- `LOW`

Desde R2-B, la unicidad activa se aplica por ciclo, tipo y nombre normalizado. Las Prioridades cerradas permanecen en su ciclo; el borrado operativo se transforma en archivo (`is_active = false`).

`contact_objective_assignments` representa la relación many-to-many entre contactos y objetivos. Usa `contact_id`, `objective_id`, `user_id`, `assigned_by_actor` y `assigned_at`.

Un contacto puede estar asociado a muchos objetivos. Un objetivo puede estar asociado a muchos contactos. La relación es por ID, no por texto libre.

El candidato OBJ-02 R2-A expande este contrato con `networking_cycles` y `objectives.cycle_id`. Cada ciclo pertenece a un usuario, conserva el tipo de plan de networking, estado, inicio opcional, cierre y snapshot de situación profesional. Un índice parcial impide más de un ciclo activo por usuario. El backfill asigna las Prioridades existentes a un ciclo `legacy` sin inventar fecha ni snapshot; un insert del runtime anterior crea ese mismo contexto conservador cuando aún no existe ciclo activo. Una vez asignada, la pertenencia de una Prioridad no se reasigna mediante el CRUD actual.

`professional_situation_transitions` registra únicamente cambios reales posteriores a R2-A, con antes/después, instante DB, actor autenticado cuando existe y ciclo activo opcional. `contact_networking_transitions` registra inicialización y cambios reales de `networking_status` y `networking_focus`, sin duplicar nombre, email, empresa, teléfono ni notas. Ambos ledgers son de escritura interna por trigger y lectura del dueño con acceso efectivo.

R2-B añade `cycle_name`, `started_at`, `timezone_name`, resultado y `closed_recorded_at` a `networking_cycles`. El inicio legacy desconocido permanece `NULL`; los `started_on` conocidos de R2-A se interpretan explícitamente en UTC. Los períodos son rangos de instantes `[started_at, closed_at)` sin solapamiento. `networking_cycle_closed_contacts` y `networking_cycle_closed_assignments` congelan observaciones al registrar el cierre; no reconstruyen la realidad de un fin retroactivo. Estado y foco actuales siguen en `contacts` y pueden resetearse independientemente solo al crear un ciclo siguiente. Las Prioridades y asociaciones se leen operativamente desde el ciclo activo; sin él, contactos, interacciones y referidos continúan globales.

`interactions` no incorpora `cycle_id`. La atribución usa `occurred_at` y los límites instantáneos conocidos `[started_at, closed_at)`; eventos sin fecha o sin una única coincidencia no se atribuyen. `created_at` de importación no sustituye la fecha de ocurrencia. Esta atribución no constituye un KPI histórico en R2-B.

El candidato local Oportunidades V1 añade `opportunities` por usuario/ciclo, tres tablas de vínculos explícitos con contactos, Prioridades del mismo ciclo e interacciones existentes, y `opportunity_events` como auditoría. Las anuladas conservan fila e historial pero salen del tablero y de los conteos. La situación `active/finalized/voided` es independiente de las cuatro etapas. El forward-fix local 202610300001 añade `situation` generada desde `voided_at` y `result`, con validación DB del catálogo por etapa y causa opcional en `result_note`. Ofertas = etapa vigente `offer_received` no anulada; exitosas = `finalized` con `offer_accepted`. Historial y causa previa se conservan al reabrir en la misma etapa; no son fuente de conteos. Cerrar un ciclo conserva sus Oportunidades históricas sin copiarlas al siguiente. El reset global existente las elimina por cascada al borrar el ciclo; el cierre/reinicio normal no las elimina. Este schema no está declarado instalado por esta descripción.

La creación usa `creation_request_id` único por usuario: repetir la misma solicitud devuelve la identidad ya creada; cambiar su contenido con la misma clave se rechaza. La fusión y el retiro explícito invalidan la versión de las Oportunidades cuyos vínculos cambian, incluso en ciclos históricos. Editar conserva las relaciones inactivas o archivadas que sigan registradas, pero no permite añadir relaciones inactivas ni reponer vínculos retirados. No se duplica la lógica canónica de fusión de Prioridades.

El forward-fix candidato `202610290003` exige que cada vínculo Oportunidad-Interacción tenga al menos un participante cuyo contacto esté vinculado a la misma Oportunidad. La comprobación diferida permite reemplazos atómicos y merge en una transacción; no añade `cycle_id` ni filtro de fecha a interacciones globales. Un preflight bloquea la instalación si hay vínculos previos incompatibles, sin borrarlos ni repararlos automáticamente.

El forward-fix local `202610290004` comparte elegibilidad entre lectura y guardado: conserva la semántica existente de `Boolean(metadata.deleted || metadata.dismissed)` y excluye también `is_deleted=true` cuando esa columna opcional existe. Usa la representación JSON de la fila, sin referencia estática ni backfill de la columna ausente en DEV según el owner. La lectura estrecha solo devuelve identidad, asunto, tipo y fecha de interacciones propias activas. Un vínculo histórico ya persistido puede conservarse al editar, aunque luego se descarte su interacción; no permite nuevas asociaciones descartadas. El guardado bloquea las filas seleccionadas en orden antes de validar para serializar descartes concurrentes, conservando las guardas de participantes de 003. No promete cancelación global hasta COMMIT.

La migration `Avísame` `202610290001` añade `networking_plan_notice_modes` con las dos modalidades futuras y su estado de lista, y `networking_plan_interest` con clave primaria `(user_id, objective_type)`, correo normalizado obtenido de Auth al solicitar y `requested_at` generado por DB. Su estado de instalación por ambiente requiere verificación separada. No guarda historial de retiradas ni `cycle_id`. La FK a `auth.users` elimina la fila si se borra realmente esa identidad. El reset de datos propios conserva Auth y no elimina la solicitud; el cierre/reinicio de ciclos tampoco.

## Referidos

`referrals` representa una persona recomendada por un contacto dentro del proceso de networking.

Campos estructurales principales:

- `id`: identidad local del referido.
- `user_id`: dueño.
- `referred_by_contact_id`: contacto que refiere.
- `linked_contact_id`: contacto local vinculado, opcional.
- datos descriptivos del referido: `referred_name`, `referred_company`, `referred_role`, `referred_email`, `referred_phone`.
- `notes`: notas del referido.
- `status`: ciclo de vida del referido.

Estados persistidos:

- `active`
- `dismissed`
- `converted`

El referido puede existir sin ficha local vinculada. Si posteriormente se crea o identifica un contacto, `linked_contact_id` permite relacionarlos.

## Interacciones y participantes

`interactions` representa una interacción local registrada en la app.

Campos estructurales principales:

- `id`: identidad local.
- `user_id`: dueño.
- `interaction_type`: tipo de interacción.
- `direction`: dirección, si aplica.
- `occurred_at`: fecha de ocurrencia.
- `subject`: asunto o título.
- `source_detail`: detalle de origen.
- `user_notes_raw`: notas del usuario.
- `is_deleted`: eliminación lógica.
- `deleted_at`, `deleted_by`, `delete_reason`: datos de eliminación lógica.
- `prevent_reimport`: marca para evitar recreación automática desde una fuente externa.

Tipos persistidos:

- `email`
- `calendar`
- `call`
- `message`
- `manual`

Direcciones persistidas:

- `inbound`
- `outbound`
- `internal`
- `unknown`

La tabla conserva actualmente campos específicos de proveedor, como `provider`, `provider_event_id` y `provider_thread_id`. La relación normalizada con objetos externos vive en `external_interaction_sources`. La eventual consolidación de esos campos es una ambigüedad vigente, no una decisión tomada por este documento.

`interaction_participants` relaciona interacciones con contactos o identidades de participantes. Usa `interaction_id`, `contact_id`, `email_identity` y `role`.

Una interacción puede tener múltiples participantes. Un participante puede estar vinculado a un contacto local o existir solo como identidad de correo.

## Cuentas conectadas e identidades externas

`service_connectors` es un catálogo global de conectores disponibles. Sus campos estructurales incluyen `provider`, `service_type`, `capabilities`, `auth_type`, `enabled` y `config_schema_json`.

`connected_accounts` representa una cuenta externa conectada por un usuario.

Campos estructurales principales:

- `id`: identidad local de la conexión.
- `user_id`: dueño.
- `provider`: proveedor.
- `account_email`: cuenta externa visible.
- `scopes` y `capabilities`: permisos efectivos verificados y capacidades derivadas cuando el flujo lo confirma.
- `status`: estado de la conexión.
- `connected_at` y `revoked_at`: ciclo de vida de la conexión.
- `effective_scopes_verified_at` y `effective_scopes_verification_method`: evidencia temporal y método de verificación de scopes efectivos cuando aplica.

Para Google, la semántica vigente es que `scopes` contiene últimos scopes de datos efectivos verificados, no scopes meramente solicitados. `capabilities` se deriva de esos scopes efectivos.

Para Google existe unicidad canónica de una cuenta no revocada por usuario, proveedor y email normalizado. Las filas revocadas pueden permanecer como historia, pero no representan una conexión activa.

La tabla puede almacenar material sensible necesario para mantener la conexión. Los detalles de OAuth, tokens, scopes y protección pertenecen a documentación de conectores y seguridad.

`external_contact_ids` vincula una ficha local con una identidad de contacto en un proveedor. Usa `contact_id`, `connected_account_id`, `provider`, `external_id`, `is_active` y `last_seen_at`.

Existe unicidad por usuario, proveedor e ID externo.

`external_contact_snapshots` guarda la última foto conocida de un contacto externo. Incluye `provider`, `external_id`, `display_name`, `company`, `role`, `emails`, `phones`, `birthdays`, `content_hash`, `is_deleted` y `last_seen_at`.

El snapshot permite comparar lo recibido desde el proveedor contra la última versión conocida del proveedor, sin confundirlo con normalizaciones o ediciones de la ficha local.

`external_interaction_sources` vincula una interacción local con un objeto externo. Usa `interaction_id`, `connected_account_id`, `provider`, `source_service`, `external_object_type`, `external_id`, `external_thread_id`, `external_url`, `source_subject`, `source_detail`, `content_hash`, `sync_status`, `prevent_reimport`, `is_active`, `last_seen_at` y `last_synced_at`.

Estados persistidos de fuente externa:

- `imported`
- `synced`
- `deleted_at_source`
- `error`
- `ignored`

Existe unicidad activa por usuario, proveedor, servicio e ID externo.

## Estructuras de sync e importación

Estas tablas soportan procesos de lectura, importación, diagnóstico y control. No definen por sí solas la experiencia completa de sincronización.

`sync_cursors` guarda cursores o marcas de avance por usuario, cuenta conectada, proveedor, recurso y etiqueta de cursor. Sus campos estructurales incluyen `provider`, `resource_type`, `cursor_label`, `cursor_value`, `last_synced_at` y `status`.

`sync_run_logs` guarda una bitácora técnica por pasos de una ejecución. Usa `run_id`, `provider`, `resource_type`, `operation`, `scope_label`, `step_order`, `step`, `status` y `detail`.

`external_interaction_read_diagnostics` guarda lecturas externas para diagnóstico, incluyendo `provider`, `source_service`, `external_id`, `occurred_at`, `subject`, `participant_emails`, `matched_emails`, `mapped_contact_ids`, `candidate_status`, `exclusion_reason` y `read_context`.

`sync_change_suppressions` existe como estructura para registrar cambios de sync suprimidos por usuario, proveedor, recurso, objeto, campo y hash de valor. Su semántica funcional activa debe documentarse en sincronización, no en este modelo.

`import_batches` registra lotes de importación mediante `source_type`, `source_filename`, `manifest_json`, `validation_report_json`, `status` e `imported_at`.

## Coach, acciones y auditoría

`todos` representa sugerencias o tareas generadas para el usuario.

Campos estructurales principales:

- `id`: identidad local.
- `user_id`: dueño.
- `todo_type`: tipo de sugerencia.
- `engine_type`: origen lógico.
- `status`: ciclo de vida.
- `priority`: prioridad.
- `object_type` y `object_id`: objeto afectado.
- `current_state` y `suggested_state`: cambio propuesto, cuando aplica.
- `summary`, `reason` y `evidence`: explicación persistida.
- `actions_json`: acciones estructuradas asociadas.
- `dedup_key`: clave para evitar duplicados.
- `source_fingerprint`: huella de origen.
- `supersedes_todo_id`: relación con sugerencia anterior reemplazada.

`engine_type` admite `RULE`, `HYBRID` y `AI`.

`status` admite `active`, `done`, `dismissed`, `expired` y `auto_resolved`.

`todo_configs` configura sugerencias por usuario y `todo_type`. Incluye `engine_type`, `action_scope`, `user_mode`, `enabled`, `display_name`, `description` y `rule_json`.

`object_review_state` guarda el estado de revisión de un objeto por procesador. Usa `processor_id`, `processor_type`, `object_type`, `object_id`, `object_updated_at`, `last_reviewed_at`, `last_fingerprint` y `result_json`.

`action_invocations` registra acciones internas solicitadas o ejecutadas. Usa `action_name`, `actor_type`, `status`, `source_todo_id`, `object_type`, `object_id`, `input_json`, `output_json`, `error_message`, `requires_confirmation`, `confirmed_at` y `executed_at`.

`audit_log` registra eventos auditables de negocio mediante `actor`, `action`, `object_type`, `object_id`, `before_json` y `after_json`.

## Acceso y configuración comercial

### REG-OPEN-01 (contrato de admisión persistente)

`app_public_registration_settings` añade un singleton OFF por defecto con revisión para control de concurrencia. `app_public_registration_admissions` registra evidencia privada por identidad Auth: fingerprint de email, revisión de captura y fechas de captura/admisión/revocación. No hay backfill de cuentas pendientes anteriores. El trigger de alta captura candidaturas mientras ON sin sustituir la inicialización vigente de perfiles; el bootstrap autenticado completa la admisión de forma transaccional e idempotente, con `free/user` y sin reparar roles restringidos.

Estas tablas no admiten DML cliente. `public_registration_status_v1()` expone únicamente `{enabled}`. `admin_public_registration_state_v1()` y `admin_set_public_registration_v1(boolean,bigint)` exigen administración de acceso; la escritura compara revisión y registra auditoría. Los registros de admisión sobreviven al reset de datos de aplicación y al cierre del interruptor, sin duplicar ni reemplazar la allowlist o el lifecycle de invitaciones.

Un alta pública elegible no depende de los controles ni cupos de invitaciones. Una invitación pendiente que no se convierte mantiene su lifecycle y vencimiento originales. Si el registro libre se cierra antes de completar la admisión, una invitación válida conserva su vía de alta bajo sus controles originales. Un fingerprint que ya no coincide con el email verificado no se religa automáticamente: requiere revisión administrativa. Estas reglas no afirman instalación remota ni habilitación del programa.

El modelo de acceso existe como estructura persistente, pero su resolución detallada pertenece a `SECURITY_ACCESS.md`.

Familias principales:

- allowlist de beta cerrada: `app_access_allowlist`.
- programa de invitaciones: `app_invitation_program_settings`, `app_invitations` y `app_invitation_events`.
- catálogos globales de capacidades, roles y planes: `app_capabilities`, `app_roles`, `subscription_plans`.
- relaciones globales entre roles, planes y capacidades: `app_role_capabilities`, `subscription_plan_capabilities`.
- perfil de acceso por usuario: `user_access_profiles`.
- asignaciones y excepciones por usuario: `user_role_assignments`, `user_capability_overrides`.
- organizaciones y membresías: `organizations`, `organization_memberships`, `user_plan_sponsorships`.

`app_access_allowlist` representa emails normalizados autorizados para la beta cerrada. Es una entidad previa al signup y no reemplaza `auth.users`, `profiles`, roles, planes ni capabilities. Su semántica activa es: un email está autorizado si existe en la tabla y `revoked_at` es `NULL`.

Campos estructurales principales:

- `email_normalized`: email en minúsculas y sin espacios externos; es la clave primaria.
- `authorized_at`: fecha de autorización.
- `authorized_by_user_id`: admin que autorizó, nullable.
- `revoked_at`: fecha de revocación, nullable.
- `revoked_by_user_id`: admin que revocó, nullable.
- `note`: nota administrativa opcional.

La función SQL real para consultar capacidades es `current_user_has_capability(p_capability_code text)`. En la beta cerrada, esa función queda subordinada al acceso efectivo calculado por `current_user_has_app_access()`.

La administración operativa de la allowlist se expone mediante RPCs específicas: `admin_list_app_access_allowlist`, `admin_authorize_app_access_email`, `admin_revoke_app_access_email` y `admin_get_app_access_diagnostic`. Estas funciones no agregan una entidad nueva; son contrato administrativo sobre `app_access_allowlist`, `auth.users`, `user_access_profiles`, roles, capabilities y `audit_log`.

Las mutaciones administrativas de allowlist registran auditoría en `audit_log` con actor `admin` y acciones como `app_access_authorize`, `app_access_reauthorize` y `app_access_revoke`.

`app_invitation_program_settings` es un singleton con capacidad global y controles independientes para nuevas autorizaciones y nuevos registros. Ambos controles nacen en `false` y la capacidad inicial es 500.

`app_invitations` conserva el lifecycle autoritativo `pending`, `registered`, `expired` o `cancelled`. Cada fila vincula al invitador, el email normalizado y su fingerprint, `authorized_at`, `expires_at`, conversión a usuario y evidencia de cancelación o bloqueo. `expires_at` es una columna generada por la base mediante `invitation_expires_at_v1(authorized_at)`, cuyo contrato fijo es sumar exactamente 120 horas; inserción y validación no pueden divergir. Los índices parciales impiden más de una invitación activa por email y más de una conversión por usuario registrado.

Los cupos no se guardan como contadores: se calculan desde invitaciones `pending` aún vigentes más invitaciones `registered`. El límite personal V1 se resuelve en una única función server-side y vale 5; esa frontera permite una evolución posterior por plan o perfil sin duplicar consulta y enforcement. El reset de datos propios no borra estas filas ni altera la capacidad. `app_invitation_events` registra transiciones sin guardar columnas de email; no reemplaza el resto de la auditoría administrativa.

La expiración se materializa de forma idempotente al consultar o mutar el estado. Una RPC admin puede eliminar email y texto libre prescindible de invitaciones vencidas o canceladas después de 90 días; conserva el fingerprint solo mientras exista un bloqueo de reinvitación activo. No existe cron: ejecutar esa depuración dentro del plazo sigue siendo un gate operacional del rollout.

## Maestros globales

`headhunter_companies` representa empresas headhunter oficiales compartidas por la app. Sus campos estructurales incluyen `display_name`, `normalized_name`, `notes` e `is_active`.

`headhunter_company_domains` representa dominios asociados a empresas headhunter. Se relaciona con `headhunter_companies` mediante `company_id` y usa `domain`, `normalized_domain`, `is_primary` e `is_active`.

Los dominios normalizados tienen formato `@dominio`.

El contacto local también conserva `is_headhunter` y `headhunter_domains`. La relación exacta entre ese campo local y el maestro global queda como ambigüedad vigente mientras el código siga usando ambas fuentes.

## Soporte operacional

Estas tablas existen en el schema, pero no son el centro del modelo de dominio.

`usage_limits` y `usage_events` soportan medición y control de uso por usuario.

`metric_snapshots` permite persistir cortes de métricas por usuario, métrica y período.

`data_exports` registra exportaciones mediante tipo, manifiesto y hash de archivo.

Estas estructuras deben documentarse en detalle solo cuando se cierre su contrato funcional o comercial.

## Unicidad y consistencia

El modelo usa índices y constraints para proteger identidades y relaciones importantes.

`service_connectors` es único por `provider` y `service_type`.

`external_contact_ids` y `external_contact_snapshots` son únicos por usuario, proveedor e ID externo.

`contact_emails` y `contact_phones` son únicos por usuario, contacto y valor normalizado. Esa regla evita duplicados dentro de la misma ficha, pero no impide coincidencias entre fichas distintas.

`external_interaction_sources` es único por usuario, proveedor, servicio e ID externo mientras la fuente está activa.

`contact_objective_assignments` es único por contacto y objetivo.

`object_review_state` es único por usuario, procesador, tipo de objeto y objeto.

`sync_cursors` es único por usuario, proveedor, recurso y etiqueta de cursor.

`todos` puede deduplicarse por `dedup_key` cuando esa clave existe.

Para Google Connected Account existe además un índice único parcial sobre `connected_accounts(user_id, provider, lower(btrim(account_email)))`, limitado a provider `google`, filas no revocadas y emails no vacíos.

## Relaciones principales

Un usuario autenticado tiene un perfil en `profiles`.

Un usuario puede tener muchas configuraciones, cuentas conectadas, contactos, objetivos, referidos, interacciones, sugerencias, logs y métricas.

Un contacto puede tener muchos correos y muchos teléfonos.

Un contacto puede tener muchas identidades externas.

Un proveedor externo puede tener snapshots de contactos vinculados o no vinculados a fichas locales.

Un contacto puede tener muchos objetivos y un objetivo puede tener muchos contactos mediante `contact_objective_assignments`.

Un referido tiene un contacto referente obligatorio y puede tener un contacto vinculado opcional.

Una interacción puede tener múltiples participantes.

Un participante puede apuntar a un contacto local o quedar solo como identidad externa.

Una interacción puede estar vinculada a objetos externos mediante `external_interaction_sources`.

Una sugerencia Coach puede apuntar a un objeto de dominio y puede originar acciones internas.

Los catálogos globales se comparten entre usuarios; las asignaciones y datos operativos se guardan por usuario.

## Invariantes estructurales

La identidad local del producto no depende de IDs externos.

Los IDs externos de contactos se separan en `external_contact_ids`.

Los snapshots externos de contactos se separan de la ficha local en `external_contact_snapshots`.

Los medios de contacto pertenecen a una ficha local específica.

Correos y teléfonos no son únicos globalmente entre contactos.

Los objetivos son entidades persistentes propias del usuario.

La relación contacto-objetivo es many-to-many.

El referido conserva siempre un contacto referente y puede vincularse opcionalmente a una ficha local.

La interacción local se separa de sus fuentes externas normalizadas.

Las interacciones soportan eliminación lógica.

Las fuentes externas de interacción tienen estado propio y pueden desactivarse sin borrar la interacción local.

Las tablas user-owned usan `user_id` donde aplica.

Los maestros globales no pertenecen a un usuario específico.

Una Google Connected Account activa no basta para asumir permiso actual de lectura: la autorización operativa depende también del token de sesión actual y de una verificación server-side reciente del flujo de datos.

## Lifecycle y borrado lógico

El modelo usa varias formas de lifecycle persistente.

`is_active` aparece en entidades que pueden desactivarse sin eliminación física, como contactos, objetivos, identidades externas, fuentes externas y maestros.

`is_deleted` aparece en interacciones y snapshots externos para representar eliminación lógica o estado eliminado en origen.

`prevent_reimport` aparece en interacciones y fuentes externas para conservar la intención de no recrear automáticamente ciertos objetos desde proveedores externos.

Existe una operación RPC real llamada `reset_current_user_app_data_v0_1` para reiniciar datos user-owned de una cuenta conservando identidad y catálogos globales. Su procedimiento operativo no pertenece a este documento.

Existe una operación RPC real llamada `merge_contacts_deep` que soporta reasignar relaciones durante una fusión transaccional de contactos, manteniendo integridad referencial. Su contrato de acción no pertenece a este documento.

## Ambigüedades vigentes

Retiro de Función y niveles de Prioridad: se preservan `objectives.objective_type = 'FUNCTION'`, `priority_level` y todas sus asociaciones históricas sin reescritura masiva. `replace_visible_contact_objectives_r2b` modifica solo asociaciones del ciclo actual para industria, empresa y cargo; el cliente nuevo no debe recurrir al RPC de reemplazo general si este falta. Las oportunidades conservan los IDs no visibles al editar o mover. Las lecturas de producto excluyen Función y no ordenan por nivel.

La lectura Seguimiento V1 está preparada localmente: `current_user_tracking_snapshot_v1()` entrega un JSON bajo el snapshot MVCC de la consulta con ciclo activo (started_at/zona IANA), contactos activos/estado actual/foco/HH, dominios sin emails completos, transiciones de estado del ciclo con estado anterior, citas/llamadas desde el inicio, participantes, lifecycle mínimo de fuentes, Prioridades/asignaciones, Oportunidades/vínculos y maestro HH. El forward-fix local `202610300003` añade estado actual/anterior al JSON de la función `202610300002` ya aplicada en DEV según el owner; no transforma tablas ni filas. No expone asuntos, notas, cuerpos, identidades Auth ni URLs externas. No reconstruye historia sin ciclo/inicio conocido.

No hay persistencia analítica nueva. Cafés y su columna por Prioridad usan el estado actual Cita concretada/Agradecimiento enviado. GAM-01 unifica la atribución en `selectFirstCoffee`: primera cita Calendar válida y pasada global; sin ella, primera transición histórica registrada a Cita concretada, sin reinicio por salida/reentrada. Una inicialización de contacto en ese estado no prueba una transición. Una cita posterior puede cambiar retroactivamente la fecha, sin sumar otro café. `readTrackingSnapshot` complementa el RPC existente con lecturas completas de historial global bajo RLS, sin cambiar su firma ni SQL; estas consultas HTTP no son un único snapshot MVCC. Los filtros de Foco/HH/Prioridad y período se aplican después de la atribución; una primera cita anterior al ciclo no se sustituye por una posterior. Verde conserva la cita futura válida más próxima de un contacto no elegible dentro del horizonte. Una persona elegible sin fecha permanece en la pirámide y queda no atribuible para cálculos temporales. GAM utiliza una fecha por contacto y cobertura de la población retenida desde creación del perfil, extendida por evidencia anterior; no reconstruye reuniones repetidas ni historia eliminada. Oportunidades conserva etapa/resultado actuales. Los lectores paginados verifican conteos y claves estables; fallos de lectura no se convierten en ceros.

Calendar se interpreta según su estado local: ausencia de status/procedencia externa no invalida la cita. Metadata.deleted/dismissed, soft-delete opcional y cancelaciones/eliminaciones explícitas persistidas sí la excluyen; el cálculo no verifica Google ni reconstruye cancelaciones ausentes. Las comparaciones de límites preservan microsegundos de PostgreSQL; los períodos visuales se agrupan por fecha civil IANA.

INT-01 aplica un universo compartido de contactos activos con Foco explícito (`networkingScope`) a GAM, embudo, gráfico y métricas/detalles de networking en Producir/Planificar. Una interacción válida aporta una vez si tiene al menos un participante de ese universo. En Seguimiento, procesos/ofertas requieren un vínculo real `opportunity_contacts` a Foco, sin inferirlo por empresa o prioridad; se mantiene el ciclo activo y sus filtros. En Inicio, «Procesos laborales» cuenta las oportunidades propias no anuladas en En proceso u Oferta recibida, activas o finalizadas, de todos los ciclos y sin exigir vínculos. El hito «Crea tu primera oportunidad laboral» se completa con cualquier oportunidad propia no anulada, en cualquier etapa. El lector de Inicio conserva el alcance del propietario bajo RLS. La existencia de un objetivo sigue siendo un hito administrativo. Los listados operativos de Contactos/Oportunidades y referidos no se recortan por esta regla de métricas. Guardar cambios de Foco invalida los lectores derivados mediante el mecanismo local existente, sin persistencia analítica adicional.

`interactions` conserva campos específicos de proveedor mientras `external_interaction_sources` implementa la relación normalizada con objetos externos. El repo no declara todavía una consolidación definitiva.

`contacts.headhunter_domains` sigue existiendo y es leído por código actual junto con el maestro global de empresas headhunter. No queda cerrada en este documento la fuente canónica final para todos los casos.

`sync_change_suppressions` existe como tabla, pero su comportamiento de producto activo debe confirmarse en la documentación de sincronización.

Algunas tablas operacionales existen antes de que su experiencia final esté cerrada. Deben tratarse como infraestructura persistente disponible, no como promesa de funcionalidad visible completa.

## Calendarios compartidos: modelo persistente vigente

CAL-SHARED-04: projection enlaza una cita canónica a un único ID de interactions; managed_participant identifica únicamente la participación que creó el gestor. Ambas son privadas, sin acceso directo del cliente ni del rol dedicado. No son un segundo historial. La decisión conserva su versión y el estado anterior para deshacer con comparación de versión/evidencia. La eliminación manual de una interacción deja una referencia nula, no una orden de recrearla. El correctivo 202612030001 añade procedencia privada `history_origin` para reutilizar interacciones ICS/V2 ya almacenadas. No adopta como propias las participaciones que ya existían. La evidencia (incluido el propio usuario) se conserva; la vista gestionable excluye direcciones confirmadas por Auth o por verificación Google y separa las decisiones de la evidencia. Las resoluciones históricas se conservan sin generar otras nuevas. El traslape se calcula en lectura, no se persiste.

El esquema privado shared_calendar_v1 separa source/secret, event, observation (UID por fuente), guest y guest_evidence. Las decisiones son por propietario–cita–invitado; omitida conserva el contacto previo. La identidad de importación del invitado es inmutable entre lecturas, incluso cuando deja de figurar. Una fuente retirada no borra la cita ni la procedencia histórica. Un conflicto recordado se refiere al par y al invitado, no al título. La primera fase no migra, proyecta, ni reescribe interactions, participantes, fichas, indicadores ni V2. El lector SQL de candidatos no es matching y no decide fusiones.

La fila `gate` separa la retirada global de V2 de la habilitación del motor y del gestor. En PROD, `rollout_owner` delimita la cohorte; no concede acceso ni capabilities.

CAL-SHARED-05: una decisión manual y su omisión pertenecen a (propietario, cita, invitado). Las coincidencias exactas vigentes se derivan de evidencia estructurada y de contact_emails de contactos activos; no hay una segunda tabla de decisiones automáticas. Una línea admite varias fichas, una cita mantiene un ID de interacción y la proyección reúne contactos distintos de todas sus líneas no omitidas. Quitar el respaldo no borra una decisión manual ni un participante independiente. La cola privada de cambios se vacía dentro de la misma transacción; no es un scheduler. En una fusión explícita la decisión sigue al contacto resultante, sin adoptar participaciones independientes.

**CAL-SHARED-06.** El Apply v3 usa v2 para validar exactamente la selección y la ventana histórica; confirma el archivo, su recibo y sus procedencias en la misma transacción. Una importación acredita pertenencia, no propiedad exclusiva de un registro preexistente. Los testigos privados de creación y participación permiten distinguir aportes de origen de datos independientes. Se conserva el ID de una interacción protegida; una identidad incompatible requiere revisión, nunca una fusión por fecha o título. Al retirar la última importación con aportes independientes se elimina su fuente externa pública: la interacción queda local. Una referencia privada por propietario y hash del UID permite reusar el mismo ID al reimportar, sin recrear sus participaciones. La huella HMAC sin enlace permite recuperar la identidad de fuente tras reconectar. Generación, revisión y lease cercan las respuestas tardías.

El índice único parcial `shared_calendar_v1.one_connected_feed_per_owner` (incremental `202612040001`) protege `source.owner_id` solo para fuentes `kind = 'feed'` con `disconnected_at IS NULL` y `removed_at IS NULL`. La pausa no cambia la pertenencia al índice. No se deriva el cupo de citas, secretos ni archivos y no se modifica ninguna procedencia existente.
