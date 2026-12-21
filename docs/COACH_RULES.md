# Coach Rules

## Propósito

Este documento describe las reglas vigentes del Coach en la aplicación cloud. Su foco es explicar qué sugerencias se generan, con qué datos se evalúan y qué acciones internas pueden ejecutar.

La fuente de verdad operacional es el código actual en `cloud/web/lib/coachRuleEngine.ts`, `cloud/web/lib/coachConfig.ts`, `cloud/web/lib/coachActions.ts` y el schema de Supabase. Este documento no define reglas futuras ni reemplaza el contrato de acciones internas.

## Modelo actual

El Coach funciona hoy como un sistema de reglas determinísticas. Revisa contactos e interacciones, genera sugerencias en `todos` y puede ejecutar acciones internas ya soportadas.

La evaluación principal vive en `reviewNetworkingStatusSuggestions`. Puede revisar todos los contactos del usuario o una lista específica de contactos. Aunque su nombre menciona estado de networking, también evalúa la regla de empresa headhunter detectada.

Las sugerencias se guardan como ToDos con:

- `todo_type`;
- `engine_type`;
- `status`;
- `object_type` y `object_id`;
- estado actual y estado sugerido;
- resumen, razón y evidencia;
- acciones estructuradas en `actions_json`;
- `dedup_key`;
- `source_fingerprint`.

## Reglas vigentes

### Cambio a Contactado

Propone pasar un contacto a `Contactado` cuando:

- el contacto está activo;
- el contacto está marcado como foco de networking;
- su estado actual está por debajo de `Contactado`;
- existe al menos una interacción de tipo `email` o `message` con dirección `outbound`.

Tipo de sugerencia: `NETWORKING_STATUS_CHANGE`.

Regla interna: `STATUS_CONTACTED_FROM_OUTBOUND_MESSAGE`.

Acción propuesta: `contact.update_networking_status`.

### Cambio a Agendado

Propone pasar un contacto a `Agendado` cuando:

- el contacto está activo;
- el contacto está marcado como foco de networking;
- su estado actual está por debajo de `Agendado`;
- existe una interacción de tipo `calendar` con fecha futura.

Tipo de sugerencia: `NETWORKING_STATUS_CHANGE`.

Regla interna: `STATUS_SCHEDULED_FROM_FUTURE_EVENT`.

Acción propuesta: `contact.update_networking_status`.

**Reconfirmar un café de mañana (opcional, no implementado).** En una cita con fecha y hora acordadas, se puede ofrecer una acción para reconfirmar asistencia o logística. El estado Agendado ya confirma el acuerdo; no es una confirmación pendiente. No genera una sugerencia urgente por defecto ni dispara un envío automático.

### Cambio a Cita concretada por cita pasada

Propone pasar un contacto a `Cita concretada` cuando:

- el contacto está activo;
- el contacto está marcado como foco de networking;
- su estado actual está por debajo de `Cita concretada`;
- existe una interacción de tipo `calendar` con fecha igual o anterior al momento de revisión.

Tipo de sugerencia: `NETWORKING_STATUS_CHANGE`.

Regla interna: `STATUS_MEETING_DONE_FROM_PAST_EVENT`.

Acción propuesta: `contact.update_networking_status`.

### Cambio a Cita concretada por minuta

Propone pasar un contacto a `Cita concretada` cuando:

- el contacto está activo;
- el contacto está marcado como foco de networking;
- su estado actual está por debajo de `Cita concretada`;
- existe una interacción de tipo `calendar` pasada con minuta registrada en `user_notes_raw`.

Tipo de sugerencia: `NETWORKING_STATUS_CHANGE`.

Regla interna: `STATUS_MEETING_DONE_FROM_MINUTE`.

Acción propuesta: `contact.update_networking_status`.

### Cambio a Agradecimiento enviado

Propone pasar un contacto a `Agradecimiento enviado` cuando:

- el contacto está activo;
- el contacto está marcado como foco de networking;
- su estado actual es al menos `Cita concretada` y está por debajo de `Agradecimiento enviado`;
- existe una cita pasada;
- existe un mensaje saliente posterior a esa cita.

Tipo de sugerencia: `NETWORKING_STATUS_CHANGE`.

Regla interna: `STATUS_THANK_YOU_FROM_POST_MEETING_MESSAGE`.

Acción propuesta: `contact.update_networking_status`.

### Empresa headhunter detectada

Propone completar la empresa de un contacto headhunter cuando:

- el contacto está activo;
- el contacto está marcado como headhunter;
- el campo empresa está vacío;
- algún dominio de correo del contacto coincide con una única empresa del maestro de empresas headhunter.

Tipo de sugerencia: `HEADHUNTER_COMPANY_DETECTED`.

Regla interna: `HEADHUNTER_COMPANY_DETECTED`.

Acción propuesta: `contact.update_company`.

Esta regla no reemplaza una empresa existente. Si el contacto ya tiene empresa, no genera sugerencia.

## Prelación

Para reglas de estado de networking, el revisor elige una sola sugerencia por contacto. Si más de una condición se cumple, se usa esta prioridad interna:

1. `STATUS_THANK_YOU_FROM_POST_MEETING_MESSAGE`;
2. `STATUS_MEETING_DONE_FROM_MINUTE`;
3. `STATUS_MEETING_DONE_FROM_PAST_EVENT`;
4. `STATUS_SCHEDULED_FROM_FUTURE_EVENT`;
5. `STATUS_CONTACTED_FROM_OUTBOUND_MESSAGE`.

La regla de empresa headhunter se evalúa aparte. Por eso un contacto puede tener simultáneamente una sugerencia de cambio de estado y una sugerencia para completar empresa.

No existe hoy un motor común de prelación entre familias de reglas. La prelación confirmada aplica dentro de las reglas de estado.

## Configuración vigente

La configuración por usuario vive en `todo_configs`. Si faltan configuraciones base, la app las crea con:

- `engine_type`: `RULE`;
- `action_scope`: `in_app`;
- `enabled`: `true`;
- `user_mode`: `confirm_always`.

Los modos disponibles son:

- `confirm_always`: mostrar sugerencia y pedir confirmación antes de ejecutar;
- `execute_without_asking`: ejecutar automáticamente cuando la regla lo permite y la acción es interna;
- `do_not_suggest`: desactivar la sugerencia para ese usuario.

El schema permite `HYBRID`, `AI` y `external_action`, pero no hay reglas vigentes de esos tipos en el motor actual. La configuración visible filtra las reglas aprobadas en código.

## Ciclo de vida de sugerencias

El Coach crea o actualiza ToDos activos. Cada sugerencia tiene un `dedup_key` para evitar duplicados del mismo caso.

Cuando una sugerencia equivalente ya existe como activa, la app actualiza su contenido en lugar de crear otra fila nueva.

Cuando una sugerencia activa ya no corresponde, el revisor la cierra como:

- `auto_resolved`, si el contacto ya cumple el estado o dato sugerido;
- `expired`, si la condición dejó de aplicar y no está resuelta.

Cuando una sugerencia con el mismo `dedup_key` ya fue marcada como `done` o `dismissed`, el revisor no la vuelve a abrir.

Los contactos inactivos no participan en sugerencias activas. Al retirar un contacto de la red activa, la acción de aplicación cierra como `auto_resolved` sus ToDos activos; el historial permanece visible, pero deja de ofrecer navegación operativa hacia esa ficha.

La tabla `object_review_state` registra el resultado de revisiones por objeto y procesador. En el código actual sirve como registro de revisión; no se observa que sea usada para saltarse evaluaciones futuras.

## Gatilladores confirmados

La revisión de reglas se puede ejecutar desde:

- el panel del Coach, al pedir revisión manual;
- cambios masivos de contactos en la tabla;
- cambios de estado desde el tablero de contactos;
- acciones de contacto guardadas desde la app;
- acciones de interacción que afectan contactos;
- aplicación de previews de sincronización que devuelven contactos afectados;
- orquestación de sincronización de actividad cuando identifica contactos afectados.

Estos gatilladores son llamadas de aplicación. No se observa un trigger de base de datos que ejecute el Coach automáticamente ante cualquier cambio.

## Acciones ejecutables

El Coach puede ejecutar hoy solo acciones internas implementadas en `coachActions`:

- `contact.update_networking_status`, para cambiar el estado de networking de un contacto;
- `contact.update_company`, para completar empresa cuando la sugerencia corresponde;
- `todo.dismiss`, para descartar sugerencias seleccionadas.

Las ejecuciones registran `action_invocations` y `audit_log`. Si una sugerencia no corresponde a un tipo soportado, la ejecución queda como no soportada.

La definición completa de acciones, permisos, confirmaciones y auditoría pertenece a `ACTIONS.md`.

## Límites actuales

El Coach no genera texto libre con IA en el modelo vigente observado.

El Coach no escribe en proveedores externos.

El Coach no crea contactos, no fusiona contactos y no importa datos desde proveedores.

El Coach no reemplaza manualmente la revisión humana salvo que el usuario configure una regla permitida como `execute_without_asking`.

El Coach no contiene hoy un sistema general de expiración temporal, score probabilístico, familias dinámicas ni resolución avanzada de conflictos entre reglas.

## Deuda factual

El nombre `reviewNetworkingStatusSuggestions` es más estrecho que su responsabilidad actual, porque también revisa empresa headhunter.

El schema ya contempla motores `HYBRID` y `AI`, pero el motor vigente confirmado es de reglas determinísticas.

`object_review_state` se escribe durante las revisiones, pero no se observa utilizado para omitir reevaluaciones futuras.

Algunas familias y agrupaciones existen en UI/configuración, pero la lógica de decisión sigue codificada de forma concreta en el revisor actual.


## Texto de «A quién contactar» (comportamiento legado; para Seguimiento ver matriz más abajo)

El encabezado mantiene nombre, cargo y empresa. En R04, el prefijo en negrita es `Hoy`, `Ayer` o `Hace {N} días`: diferencia de fechas civiles en la zona del ciclo (`networking_cycles.timezone_name`; respaldo America/Santiago). No indica horas restantes, vencimiento ni otra fecha de seguimiento. La clasificación usa horas reales, no el prefijo civil. No cambian la elegibilidad, el orden ni los cupos (3 Hoy, 4 Esta semana).

| Regla y mensaje literal | Dato, ventana y señal |
| --- | --- |
| R04 `{Prefijo} tuviste un café; agradécele y menciona algo que te sirvió.` | `interactions.occurred_at` de la fecha elegida del café confirmado (`interaction_participants.is_coffee_date`). Menos de 24 h: Hoy, neutro. |
| R04 `{Prefijo} tuviste un café; agradécele pronto y menciona algo que te sirvió.` | Desde 24 h y antes de 36 h: Hoy, fondo amarillo de aviso. |
| R04 `{Prefijo} tuviste un café; agradécele hoy y menciona algo que te sirvió.` | De 36 a 48 h, inclusivas: Hoy, fondo rosado. Se acerca el fin de la ventana de agradecimiento oportuno, no un vencimiento real. |
| R04 `{Prefijo} tuviste un café; agradécele y retoma algo de lo que conversaron.` | Pasadas 48 h y hasta 7 días: Esta semana, neutro. Luego sale. |
| R05 `Te falta el dato de contacto de un referido de {Nombre}` | Primer nombre de quien refiere (ficha del contacto). Esta semana hasta 14 días desde `referrals.created_at`, sin fecha visible ni alerta de urgencia. |

El color no sube la tarjeta dentro de la lista: siguen mandando la oportunidad activa y su etapa, la prioridad asignada y luego la recencia, con desempate estable. El texto «pronto» o «hoy» comunica cada nivel sin depender del color.

- **R04, origen:** contacto activo y en Foco, en Cita concretada en el ciclo actual, con fecha elegida y válida. Una cita pasada sin confirmación no basta. Un correo, mensaje o llamada posterior, no interno ni descartado/eliminado, suprime la tarjeta sin asumir que esa interacción fue un agradecimiento.
- **R05, origen y cierre:** referido activo y con nombre, sin ficha enlazada ni correo o teléfono utilizables, registrado en el ciclo actual hace no más de 14 días. Referente activo y en Foco, en Cita concretada o Agradecimiento enviado. Sale si deja de cumplir los requisitos o termina la ventana.
- **R04, detalle de urgencia:** al pasar el cursor, enfocar por teclado o tocar el prefijo de la tarjeta en Hoy, se muestra «Pasa a urgente en {horas} h {minutos} min» hasta cumplir 36 horas reales desde el café (se omiten unidades en cero; por debajo de un minuto, «Pasa a urgente en menos de 1 min»). Entre 36 y 48 h: «Ya es urgente: conviene agradecer hoy». No es un vencimiento, no cambia el orden y no se ofrece en Esta semana ni para R05.
- **R04, acciones:** «Escribir» abre correo o WhatsApp disponibles, con borrador editable (selector si están ambos). «Registrar» abre el editor de interacción con «Agradecimiento por el café» prellenado. Abrir no envía, registra ni cambia estado. El café ya cuenta por su estado.
- **R05, acciones:** «Escribir» solo aparece si quien refiere tiene correo o WhatsApp utilizable y abre un borrador editable para pedir el dato. «Actualizar referido» abre solo los datos del referido existente; al guardar, se comprueba que sigue activo, no vinculado y sin cambios desde que se abrió. La tarjeta no crea, vincula ni muestra coincidencias. El estado del referente confirma el café, no que el referido naciera en esa cita.
- No hay tablas ni migraciones nuevas. Guardar un referido actualiza `referrals` y usa `action_invocations` y `audit_log` existentes. Abrir/cancelar no escribe nada; «Omitir» solo oculta el episodio en ese navegador.

### Radar de headhunters (R07-HH)

- Solo Esta semana y detrás de agradecimientos/referidos concretos, con el límite global de 4 y una tarjeta por contacto. Esta excepción no amplía R04/R05.
- Requiere headhunter explícito (`contacts.is_headhunter`), activo y en Foco, estado Contactado o posterior y un canal utilizable. El snapshot existente usa el ciclo de búsqueda activo (`networking_cycles.status = active`). No requiere una oportunidad ni agrupa por dominio.
- El ancla es el contacto verificable más reciente: correo, mensaje o llamada vinculados y fechados por `interactions.occurred_at`, entrantes o salientes y no internos, no futuros ni descartados/borrados; o café pasado elegido (`interaction_participants.is_coffee_date`) y respaldado por un estado confirmado. No se usa la fecha de importación o edición. Una comunicación posterior válida de dirección desconocida bloquea el ancla anterior sin probar otra; una cita futura vigente también pausa Radar.
- Se muestra desde 35 días de 24 h transcurridos, sin resaltado, tooltip ni ascenso a Hoy. No se inventa una novedad: «Hace {N} días fue tu último contacto registrado. Si tienes una novedad profesional, cuéntasela para seguir en su radar.»
- Escribir abre un borrador editable por un canal disponible, nunca envía. Omitir conserva en el navegador el descarte de ese episodio, ligado al mismo contacto y ancla. Un contacto nuevo registrado reinicia el plazo si se puede usar como ancla. Ignorar no crea otro episodio ni cambia su prioridad.
- No usa IA ni nuevas tablas, tareas en segundo plano o integraciones. Abrir el borrador no cambia historial ni estado.

### Seguimientos en Planificar: matriz del orden vigente

Se mantiene **Hoy** primero (hasta 3 filas), luego **Esta semana** (hasta 4). Las deudas de referido y las propuestas de retomar que ya no tienen cupo o pasaron su ventana de visibilidad siguen accesibles en **Siguen abiertos (N)**, cerrado por defecto y limitado al ciclo activo. «Esta semana» no es el rango elegido en Mi semana: 1 día equivale a 24 h transcurridas. El prefijo civil del café solo explica cuándo pasó, no cambia cómo se clasifica. Dentro de cada grupo: **referido sin datos → agradecimiento → retomar → radar**; en un mismo tipo, fecha del hecho más antigua primero, luego identificador estable. Ni el color ni la importancia por oportunidad/prioridad ordenan este panel. No se cambia el orden de otras superficies del Coach. El enlace «Omitidos» del panel lista exclusivamente las omisiones de Seguimientos de esta cuenta en este navegador: restituir una entrada no restituye las demás ni altera estado o historial, y solo reaparece si aún corresponde.

| Tipo activo | Grupo y ventana | Reloj usado dentro del tipo | Cierre / acción |
|---|---|---|---|
| R05 · Referido sin datos | Esta semana, de 0 a 336 horas inclusive desde que se registró, sin alerta de urgencia. Después de esa edad o si queda fuera del cupo, «Siguen abiertos». | Fecha de registro (referrals.created_at), no oferta ni presentación. La pastilla neutra «Registrado hace N días» usa días civiles de la zona del ciclo (o «Registrado hoy» / «Registrado ayer»); no cambia la urgencia. | Escribir a quien refiere o Actualizar referido. Sale si obtiene canal, vínculo, deja de ser activo o sale del ciclo. |
| R04 · Agradecer un café | Hoy, 0 < edad ≤48 h: neutro hasta antes de 24 h, amarillo de 24 a <36 h, rosado de 36 a 48 h inclusive. | Hora del café elegido y confirmado (interactions.occurred_at), no fecha de agendamiento. | Escribir o Registrar agradecimiento para ese episodio. A las 48 h exactas sigue Hoy; pasada esa edad cambia de objetivo sin marcar el agradecimiento como hecho. |
| R04, segunda etapa · Retoma con [nombre] | Esta semana neutra si 48 h < edad ≤168 h, después o si queda fuera del cupo pasa a «Siguen abiertos». No desaparece por antigüedad dentro del ciclo. | El mismo café; la pastilla neutra «Café hace N días» usa fechas civiles del ciclo desde el café confirmado. No hay nuevo café, fecha inventada ni escalamiento por antigüedad. | «Cuéntale qué te sirvió de lo que conversaron en el café.» Escribir abre un borrador; Registrar contacto guarda una interacción normal. Resuelve un contacto fechado, verificable y vinculado de correo, mensaje o llamada (entrante o saliente), posterior al límite de 48 h. No altera el estado ni registra un agradecimiento retroactivo. |
| R07-HH · Radar | Esta semana si edad ≥ 840 horas (35 días exactos), sin color ni ascenso a Hoy. | Último contacto verificable o fecha del café elegido y confirmado, no fecha de creación/edición. | Escribir si hay novedad profesional. Sale o reinicia con nueva evidencia, o se pausa si hay una cita futura válida. |

Una sola sugerencia por persona. Si R04 está en Hoy y R05 en Esta semana para la misma persona, gana Hoy sin promover R05. Al resolver una acción puede aparecer la otra si aún es elegible. Una deuda de referido en su ventana visible precede a Retoma; un referido de más de 14 días no oculta una acción que corresponde a Esta semana. La consulta existente de referidos lee los activos sin ficha vinculada del usuario, desde el inicio del ciclo. Fuera de ese ciclo, de la elegibilidad o si se omite explícitamente, no se crea un pendiente. Las reglas activas necesitan fechas válidas: un dato de fecha desconocido no crea una sugerencia. El comparador lo deja al final de su tipo si recibe uno, nunca lo interpreta como el más antiguo.

Para cerrar R04, el usuario puede confirmar «Agradecimiento enviado» en la ficha o pulsar Registrar y guardar con «Registrar agradecimiento». Guardar usa el editor existente: solo crea una interacción manual saliente (correo, mensaje o llamada) con fecha posterior al café y no futura. En `interactions.metadata.coach_thank_you_episode` guarda la identificación exacta del contacto, la cita y la transición que activó la tarjeta; se exige que la interacción siga activa y vinculada al mismo contacto en `interaction_participants`. Cambiar el título no invalida el registro; editarlo a un tipo, sentido o fecha inválidos, o descartarlo, deja de aportar prueba. Abrir el editor, cancelar, escribir por un canal o recibir un mensaje genérico no cierra la tarjeta. Omitir oculta ese episodio en el navegador sin confirmarlo como hecho. No hay nuevo estado, tabla, consulta ni migración: Guardar añade el marcador a la fila de `interactions`, mantiene el vínculo existente en `interaction_participants` y los registros de operación/historial ya usados por el editor. El registro no cambia el estado del contacto.

En el panel autónomo, las filas conservan el nombre y las acciones aplicables; no duplican cargo/empresa ni avatar. R05 dice «Te falta el dato de contacto del referido.» con la antigüedad del registro en una pastilla neutra. R04 de 36 a 48 h conserva en rosado el texto «agradécele hoy» y el detalle «Ya es urgente: conviene agradecer hoy.» por cursor, toque o teclado, y Radar sigue mostrando solo hechos registrados.
