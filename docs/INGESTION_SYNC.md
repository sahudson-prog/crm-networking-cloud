# Ingestión y sincronización

**Candidato DEV, sin cambio de persistencia.** Rige [Visibilidad de importaciones](PRODUCT.md#visibilidad-de-importaciones) para todos los perfiles. La selección desde el celular usa la revisión de archivos y conserva el origen `contact_picker`. Las referencias a conectores de datos OAuth describen el comportamiento previo, no una vía activa del candidato.

**Contrato vigente en PROD.** CAL-SHARED reemplazó al escritor Calendar V2 para todos los roles y clientes antiguos. Para operar el motor y el gestor, el propietario necesita admisión en la cohorte privada, acceso efectivo y capability; la admisión no otorga permisos ni lee un feed. Las citas se incorporan desde ICS o un calendario compartido (Google, Outlook o iCloud); no hay scheduler. Login Google, Gmail y Contacts conservan sus controles. Véanse los [contratos PROD](PROD_CONTRACTS.md).

## Calendar V2 independiente: histórico retirado

El detalle que sigue describe el escritor anterior y sus verificadores históricos, no una ruta habilitada ni instrucciones para reactivarla.

Calendar V2 independiente, migrations 001-005 y sus verificaciones fueron integrados, desplegados y validados en PROD según confirmación del owner; el smoke post-005 y admin-only ya habían pasado en DEV. Calendar requiere `system_admin` vigente y capabilities efectivas; no modifica el login Google ni habilita Gmail/Contacts. Un clic en Actualizar completa automaticamente paginas y lotes: no divide el trabajo en tandas que exijan nuevos clics. Reconectar, recargar y navegar no ejecutan sync.

005, instalado y verificado en DEV y PROD según el owner, cierra las escrituras Calendar por rutas legacy periodic/history. Su wrapper solo admite Gmail/email y comprueba la identidad persistida bajo locks antes de modificar datos. Calendar v2 usa el nucleo privado mediante discovery/reconciliacion, sin un flag de bypass. El frontend elimina el reconciliador v1 y su continuacion manual; los helpers SQL de 002 usados por v2 se conservan privados. Fuentes compartidas/aliases ambiguos producen STOP, sin inferir procedencia ni reparar datos. Cadena funcional instalada 001-005; SQL multi-tester y herramientas QA son DEV-only y quedan fuera.

Se combinan cambios incrementales con una lectura de descubrimiento acotada -7/+30 por ejecucion. Solo nuevas citas exigen contactos activos en Foco y el limite legacy valido; no se amplia Historico. Una fuente vinculada puede actualizarse fuera de ventana o Foco. La lectura de ventana detecta cambios de elegibilidad locales y avance temporal aunque Google no haya modificado el evento. No se almacenan interacciones ajenas a ese alcance.

Se unifican identidades/versiones antes de guardar. El servidor compara contenido y huellas locales: no reescribe citas sin cambios ni ignora nuevas asociaciones. Preserva notas y procedencia de vinculos, con los controles de 002. Las consultas por ID son excepcionales (adopcion, token invalido, evidencia ambigua), no barridos rutinarios. Ausencia/403/404 nunca equivalen a cancelacion. La cancelacion explicita conserva el lifecycle vigente y no cambia metricas.

El estado v2 se aísla por usuario/cuenta/calendario y version. Leases renovables y caducables coordinan dispositivos; cada escritura/finalizacion comprueba que la ejecucion no haya sido desplazada. Recibos de lote y confirmacion final son idempotentes. Solo la finalizacion completa confirma juntos cursor, timestamp del servidor y conteos reales. Un fallo conserva cambios confirmados y ultimo exito anterior; cerrar la pestaña exige recuperacion en una futura accion manual, no crea un scheduler. El resultado duradero permite recuperar una respuesta final perdida sin repetir inserciones.

Las tablas nuevas no almacenan cuerpos de citas ni tokens OAuth. Los registros contienen hashes, IDs operacionales, cursor, conteos y tiempos, con acceso por RPC y cascadas de cuenta/fuente. Google transitorio puede devolver cambios fuera de ventana: se descartan si no corresponden a fuentes vinculadas o nuevas citas elegibles.

Google Historico conserva Review/Apply. El contrato detallado de parametros, errores, permisos, compatibilidad y cutover vive en [Google](connectors/GOOGLE.md#calendar-v2-independiente-histórico-retirado) y [PROD](PROD_CONTRACTS.md#calendar-independiente-contrato-integrado-en-prod).

## Propósito

Este documento describe cómo CRM Networking lee datos externos, los convierte en estructuras internas o propuestas de cambio, y mantiene continuidad entre proveedor, cuenta conectada, identidad externa, snapshot externo y objeto local.

Los conectores de APIs Google y los calendarios compartidos por iCalendar son vías distintas de ingestión. Los conceptos de este documento son agnósticos cuando el código lo permite, pero se distinguen los comportamientos que hoy pertenecen al conector implementado y no deben elevarse automáticamente a contrato universal.

No documenta scopes, endpoints, parámetros concretos de APIs, diseño visual, permisos comerciales, contratos completos de acciones ni reglas del Coach. Esos temas pertenecen a documentos especializados.

## Conceptos y responsabilidades

Proveedor es el sistema externo desde el que se leen datos.

Cuenta conectada representa una conexión de un usuario con una cuenta de un proveedor. Permite acceder a datos externos dentro del alcance autorizado, pero no reemplaza la cuenta de acceso a la app.

Identidad externa es la referencia persistente a un objeto del proveedor. En contactos vive en `external_contact_ids`. En interacciones vive en `external_interaction_sources`.

Snapshot externo es una representación conocida de un objeto externo. Hoy existe snapshot explícito para contactos en `external_contact_snapshots`.

Objeto local es el objeto propio de CRM Networking, como contacto o interacción. Su identidad principal es un UUID interno de la app, no el ID del proveedor.

Propuesta de cambio es el resultado de comparar lectura externa, vínculos conocidos, snapshots y datos locales antes de aplicar cambios. Una propuesta no modifica por sí sola los datos locales.

## Patrón general observado

El patrón general observado es:

    Lectura externa
      ↓
    Adaptación y normalización
      ↓
    Comparación contra vínculos, snapshots o datos locales
      ↓
    Preview cuando el flujo requiere confirmación
      ↓
    Aplicación de selección confirmada
      ↓
    Persistencia de objeto local, vínculos, snapshots, logs y cursores

Este patrón no significa que exista un pipeline único universal. Contactos e interacciones comparten ideas, pero usan implementaciones distintas.

Contactos tienen una separación explícita entre cálculo de preview y aplicación. Interacciones también pueden usar preview, pero su continuidad principal se apoya en fuentes externas vinculadas a interacciones locales.

## Ventana histórica UX-DATE-01 (integrada y validada en PROD)

Las nuevas operaciones históricas de Gmail/Calendar/ICS toman `current_user_history_window_v1()`: máximo entre inicio del ciclo activo y comienzo del día local de hoy menos M meses calendario, en zona IANA del ciclo (M global 1–12, default 6). Sin ciclo o inicio conocido se bloquean; no se restringen contactos. No se conserva un límite individual legacy más restrictivo ni se importa automáticamente.

Review conserva contexto de ciclo, revisión de política y límite efectivo. Apply revalida en cliente y en SQL bajo bloqueo de ciclo y política. Cambios de ciclo, política o día efectivo exigen nueva revisión. ICS usa `apply_ics_import_v2` atómica por lote y compara instantes, no fechas UTC truncadas. Google usa `apply_google_history_v1` por ítem; un fallo posterior no revierte ítems anteriores pero impide avanzar cursor y permite revisión/reintento idempotente.

`apply_google_periodic_v1` conserva el writer común, permisos, ownership y comportamiento periódico/incremental. No impone M ni exige ciclo. La clave legacy y las ventanas de recuperación siguen internas; no se alteran cursores. El contrato aprobado limita operaciones históricas, no certifica procedencia del lote frente a un cliente que invoque la operación periódica. Las RPC antiguas dejan de ser entradas cliente; requirió cutover coordinado según PROD_CONTRACTS, completado en PROD según el owner.

## Sincronización de contactos

El flujo de contactos lee objetos externos, contactos locales activos, vínculos externos existentes, snapshots conocidos y cursores cuando corresponde.

Un contacto externo se considera conocido si su identidad externa aparece vinculada a una ficha local mediante `external_contact_ids`. Un conector también puede aportar identificadores o aliases anteriores para reconocer continuidad externa cuando el proveedor lo soporta. Ese mecanismo es específico del conector y no forma parte del contrato genérico.

Si el contacto externo no tiene vínculo persistente, el flujo actual lo clasifica como nuevo. Una coincidencia de correo o teléfono puede ser evidencia para revisión posterior, pero no convierte la importación en una fusión automática.

`external_contact_snapshots` representa el estado conocido del proveedor. Ayuda a distinguir cambios reales del proveedor frente a normalizaciones locales o ediciones del usuario. En el código observado se usa especialmente para recordar correos y teléfonos conocidos del proveedor.

El preview de contactos puede generar propuestas de nuevos, modificaciones, eliminaciones o sin cambios. El tipo técnico soporta otras categorías históricas o auxiliares, pero la importación actual de contactos no usa coincidencias de segundo orden como merge automático.

La aplicación procesa solo cambios seleccionados y accionables. Un nuevo externo crea contacto local, medios de contacto, identidad externa y snapshot. Un externo conocido modificado actualiza operaciones aplicables y luego refresca identidad externa y snapshot.

En R2-B, cada cambio Google usa la RPC de contacto con el contexto de ciclo esperado por la pestaña, aun si no existe ciclo activo. Los cambios de estado/foco y las consolidaciones se serializan con inicio/cierre; una pestaña obsoleta falla antes de escribir ese cambio. La operación sigue siendo atómica por cambio seleccionado, y el cursor no avanza si hay fallos en el lote.

Después de aplicar cambios de creación o modificación, se registran vínculos externos y snapshots, se audita el cambio y se gatilla revisión acotada del Coach para contactos afectados.

El cursor de contactos se guarda solo si la aplicación termina sin errores, existe cursor nuevo y no quedan cambios pendientes del preview. Si quedan cambios sin aplicar, el cursor no avanza.

## Eliminación de contactos externos

En lectura completa o histórica, si una ficha local tiene identidad externa vinculada y esa identidad no aparece en la lectura externa, el flujo genera una propuesta de eliminación/desactivación.

En lectura incremental, la ausencia dentro del lote no elimina el contacto. Para generar propuesta de eliminación en incremental, el objeto externo debe llegar con una señal explícita de eliminado desde el conector.

La eliminación detectada requiere preview y selección/confirmación igual que otros cambios accionables. No se aplica silenciosamente al calcular diferencias.

Al aplicar una propuesta de eliminación, el código observado actualiza `contacts.is_active = false` y `contacts.sync_status = "missing_from_source"` para el contacto local afectado.

No se observó que esa rama de aplicación desactive o modifique `external_contact_ids`. Tampoco se observó que actualice `external_contact_snapshots` al aplicar la eliminación. La rama solo desactiva el contacto local y audita el cambio.

Si la ficha local tiene datos editados manualmente, la eliminación sigue desactivando la ficha completa si el usuario confirma esa propuesta. No se observó una protección especial para preservar activo un contacto por tener edición manual.

Si una ficha tiene más de una identidad externa, el flujo de preview evalúa vínculos por identidad externa y proveedor. No se observó una regla explícita que impida desactivar el contacto cuando falta una identidad externa pero existe otra identidad externa activa asociada al mismo contacto.

No contemplado explícitamente en el flujo observado: política de eliminación cuando el contacto local tiene múltiples identidades externas activas y solo una desaparece del proveedor.

## Matching, dedupe y merge

External identity matching es reconocer continuidad mediante un vínculo persistido de proveedor. En contactos usa `external_contact_ids`; en interacciones usa `external_interaction_sources`.

Contact matching es detectar señales de posible equivalencia, como correo o teléfono. En el flujo actual de contactos, esa señal no basta para fusionar ni para tratar el objeto externo como conocido.

Duplicate detection es la revisión de coincidencias entre fichas locales. Vive fuera del pipeline principal de importación.

Merge es una acción explícita que combina fichas locales. Sync puede convivir con herramientas de merge, pero matching no implica merge automático.

## Precedencia y propuestas de cambio

Durante sync de contactos, la regla observada preserva datos locales no vacíos.

Para nombre, empresa y cargo, el proveedor puede completar campos vacíos. Si el contacto local ya tiene un valor distinto, el cambio puede mostrarse como diferencia, pero queda no aplicado por defecto.

Los valores vacíos se limpian antes de comparar. Nulos, textos equivalentes a ausencia de dato y valores sin contenido se tratan como vacío funcional.

Para correos y teléfonos, el proveedor puede agregar valores que no existan en la ficha local. La comparación usa normalización para evitar falsos cambios por formato.

La eliminación de correos o teléfonos previamente conocidos desde el proveedor puede mostrarse como propuesta no aplicada. El flujo no borra por defecto datos locales solo porque ya no aparecen en la lectura externa.

Cumpleaños de contactos externos se conservan actualmente como dato externo/snapshot. No se observó reflejo automático en un campo local editable.

En interacciones, la fuente externa puede actualizar datos técnicos de la interacción vinculada, como fecha, asunto, tipo, dirección o detalle de origen. Las notas del usuario no son espejo del proveedor. En el código observado, la actualización desde fuente externa no reemplaza `user_notes_raw`.

## Sincronización de interacciones

Las interacciones se procesan como objetos externos adaptados a una estructura interna antes de compararse o persistirse.

Las fuentes actuales de interacción incluyen correo y calendario del proveedor implementado. Sus estrategias de lectura son distintas, pero ambas terminan en el patrón de interacción externa hacia interacción local.

El alcance puede ser general, acotado a contactos en foco o acotado a un contacto específico, según el entry point actual. El flujo usa correos de contactos locales para mapear participantes y determinar relevancia.

El preview compara cada objeto externo contra fuentes externas ya persistidas. Si no existe fuente activa, se propone como nuevo. Si existe fuente activa y hay diferencias reales, se propone como modificado. Si la fuente está bloqueada para reimportación, se omite.

Al aplicar, se persisten solo los objetos externos seleccionados. Si existe una fuente externa activa, se actualiza la interacción local asociada. Si no existe, se crea o encuentra una interacción local y se registra la fuente externa.

Los participantes se agregan por contacto local o identidad de correo. El flujo agrega participantes faltantes, pero no elimina participantes previos solo porque una nueva lectura venga con menos datos.

`external_interaction_sources` mantiene identidad externa, vínculo local, estado de sync, huella de contenido y flags de lifecycle/reimportación.

No se observó una política universal cerrada para propagar eliminaciones en origen sobre interacciones locales.

## Identidad externa e idempotencia

La idempotencia busca que reintentar una lectura conocida no cree duplicados.

En contactos, el mecanismo principal es `external_contact_ids`. El snapshot complementa la comparación y ayuda a distinguir cambios externos reales frente a normalización local.

En interacciones, el mecanismo principal es `external_interaction_sources`. Si la fuente externa activa ya existe, el flujo actualiza la interacción asociada en vez de crear una nueva.

Los medios de contacto tienen unicidad dentro de cada contacto por valor normalizado. Esa regla evita duplicados dentro de una ficha, pero no impide que dos fichas compartan correo o teléfono.

Los hashes de contenido ayudan a registrar estado de fuente externa, pero no reemplazan la identidad externa persistida.

Idempotencia no es dedupe. Idempotencia evita repetir el mismo objeto externo; dedupe detecta posibles duplicados locales.

## Cursores e incrementalidad

`sync_cursors` guarda marcas de avance por usuario, proveedor, recurso y etiqueta de cursor.

La unicidad vigente es por `user_id`, `provider`, `resource_type` y `cursor_label`. Aunque existe `connected_account_id`, esa columna no participa en la clave única actual.

Los cursores permiten pedir o procesar cambios incrementales cuando el conector lo soporta. Si no hay cursor válido, el flujo puede caer a lectura completa según recurso y conector.

En contactos, el cursor no se guarda al preparar preview. Solo puede guardarse después de aplicar exitosamente y cuando no quedan pendientes.

En interacciones, algunos entry points usan incrementalidad y persisten cursor; otros fuerzan lectura completa y no avanzan cursor. Esa diferencia existe hoy y debe mantenerse explícita hasta que se formalice un contrato común.

El cursor no debe avanzar durante una revisión sin aplicación ni cuando quedan cambios pendientes o fallidos.

## Eliminación y reimportación

Contactos usan desactivación local para representar ausencia o eliminación confirmada desde proveedor. No se observó borrado físico como comportamiento normal de sync.

Interacciones usan soft delete local y pueden marcarse para evitar reimportación.

`prevent_reimport` existe en interacciones y fuentes externas. Cuando una fuente externa está bloqueada para reimportación, el flujo de interacción la omite.

No existe una política única aplicable a todos los recursos. Contactos e interacciones tienen lifecycle distinto.

Si un objeto eliminado puede reaparecer depende del recurso y de si conserva identidad externa activa, snapshot, fuente externa o bloqueo de reimportación. No se observó una regla universal.

## Logs y diagnósticos

`sync_run_logs` registra pasos técnicos de una ejecución. Ayuda a responder qué se intentó, con qué recurso, en qué alcance y dónde falló.

`external_interaction_read_diagnostics` guarda evidencia diagnóstica de lecturas externas que pueden o no transformarse en interacciones. Ayuda a explicar por qué un objeto leído no llegó al preview o quedó filtrado.

`audit_log` registra auditoría de negocio sobre cambios aplicados a objetos. No reemplaza al log técnico de sync.

`action_invocations` registra trazabilidad de acciones internas ejecutadas o fallidas, incluidas aplicaciones de sync.

Existe sanitización de logs técnicos. Los detalles sensibles del mecanismo de sanitización pertenecen a seguridad y privacidad.

## Preview y confirmación

Contactos usan preview antes de modificar datos locales. La aplicación solo procesa selección confirmada.

Interacciones también pueden producir preview para actividad externa. La aplicación usa la selección para persistir únicamente objetos elegidos.

El preview puede incluir nuevos, modificados, omitidos o sin cambios según recurso. La UI puede ocultar categorías no accionables, pero la lógica puede conservarlas para conteo o diagnóstico.

Calcular una propuesta no debe equivaler a aplicar cambios. Esta frontera es central para flujos que afectan datos del usuario.

## Suppressions

`sync_change_suppressions` existe como tabla persistente.

No se encontró escritura persistente activa hacia esa tabla en los flujos revisados.

No se encontró lectura persistente activa desde esa tabla en los flujos revisados.

`contactSyncPreview` acepta `suppressedChangeKeys` en memoria y puede omitir ciertos cambios si el caller los entrega.

No debe presentarse “no volver a sugerir” como funcionalidad vigente hasta que exista flujo cerrado de lectura, escritura y experiencia de usuario.

## Errores y recuperación

Los flujos observados capturan errores de lectura, errores parciales, cambios fallidos y cambios pendientes.

Cuando hay fallos o pendientes relevantes, los cursores no avanzan en los casos donde avanzar cursor podría ocultar trabajo no confirmado.

La aplicación puede devolver resultados parciales: algunos objetos aplicados, otros fallidos y otros pendientes.

No se observó una cola background, backoff automático ni retry genérico programado. La recuperación actual es principalmente un reintento explícito desde un entry point de la app, apoyado por logs y diagnósticos.

Los detalles de autenticación, tokens, permisos y reconexión del proveedor implementado pertenecen al documento del conector.

## Imports no conectados

`import_batches` existe como estructura persistente para registrar lotes de importación.

La importación de contactos por archivo (`.vcf` o `.csv`) es un flujo one-shot local: el browser valida y parsea el archivo, muestra un preview seleccionable y crea mediante el contrato normal de contactos solo los registros confirmados. El archivo original no se persiste y el flujo no usa `import_batches`.

vCard admite nombre, correos, teléfonos, empresa y cargo cuando esas propiedades tienen equivalente en el modelo. Otras propiedades se ignoran. No actualiza, elimina, fusiona ni sincroniza contactos.

El preview puede advertir posibles duplicados al coincidir correo o teléfono normalizado con contactos activos ya guardados. La advertencia no bloquea la creación, no compara ni consolida registros dentro del propio archivo y no reemplaza la herramienta independiente de deduplicación.

CSV reconoce encabezados de contactos de Google, Outlook y planillas ES/EN, separados por coma, punto y coma o tabulación. Requiere un nombre completo o componentes de nombre; ignora columnas desconocidas y no infiere identidades desde notas. La revisión informa las filas inválidas omitidas. Ambos formatos admiten hasta 2 MiB y 1.000 contactos por archivo y registran `csv_import` o `vcard_import` en la acción normal de creación. Los libros Excel (`.xlsx`/`.xls`) no son archivos CSV.

## PoC locales de feeds iCalendar

Estas pruebas leyeron calendarios de prueba por URL, fuera de la aplicación y sin consultar Supabase. Los resultados describen los feeds y eventos observados, no garantías de los proveedores ni un contrato de sincronización. La PoC no habilita un conector ni cambia el importador puntual de archivos `.ics`.

| Proveedor | Lectura observada | Evidencia del invitado en iCalendar |
| --- | --- | --- |
| Google Calendar | Dirección secreta iCal, leída por HTTPS sin OAuth. | El correo de referencia coincidió exactamente en `ATTENDEE`, no en `ORGANIZER`. |
| Outlook.com personal | Enlace ICS publicado, leído por HTTPS sin OAuth. | No se observaron `ATTENDEE` ni `ORGANIZER`, incluso en la prueba con invitado. El correo de referencia se encontró en `DESCRIPTION`; ese texto libre no acredita participación estructurada. |
| Apple iCloud Calendar | Enlace publicado `webcal` convertido a HTTPS, leído sin OAuth. | La cita de prueba incluyó `ATTENDEE` y `ORGANIZER`. El correo de referencia coincidió exactamente en `ATTENDEE`, no en `ORGANIZER`. |

En los tres feeds se detectaron altas y modificaciones en lecturas sucesivas, con `UID` estable durante las ediciones observadas. En Outlook se probaron cambios de título, hora y fecha. En iCloud se detectó la modificación tras cambiar la fecha sin crear otro `UID`; no se comparó literalmente `DTSTART` antes y después.

Al cancelar o eliminar las citas de prueba, dejaron de aparecer en el feed. No se observó `STATUS:CANCELLED`. En Outlook, mover la cita fuera del calendario publicado también hizo que desapareciera: la ausencia por sí sola no distingue cancelación de retirada. No se acreditó estabilidad del `UID` al trasladar una cita entre calendarios y devolverla.

El sondeo registró cuándo se observaron los cambios, pero no acreditó la latencia exacta desde Guardar hasta su publicación. La coincidencia del correo en `ATTENDEE` acredita el valor en el evento de prueba, no que exista una única ficha local con ese correo; no se comprobó la unicidad de contactos.

**Privacidad y criterios para evaluar un futuro diseño.** Estas URL funcionan como credenciales de lectura: quien obtenga una URL vigente puede leer los datos que el calendario publique, incluidos asuntos, descripciones y correos si el feed los expone. HTTPS protege el tránsito, no una URL compartida por error. Usar calendarios de prueba dedicados con el mínimo de datos, no incluir URL completas, credenciales ni contenido de citas en Git, logs o reportes, y revocar la publicación o regenerar el enlace si se expone, según las opciones del proveedor. Para un eventual diseño, no inferir participación desde `DESCRIPTION`, no inferir equivalencia entre fichas por similitud ni tratar una ausencia como cancelación confirmada. Estas son cautelas de diseño, no funcionalidades implementadas.

### Calendarios compartidos: contrato vigente

Una sola lectura HTTPS de iCalendar para Google, Outlook y Apple; sin OAuth. El nombre es heredado, no editable (la UI puede usar un genérico si falta). Añadir una cita elegible al calendario dedicado es la decisión de importarla: no requiere contacto ni Foco. Las citas individuales futuras disponibles no tienen horizonte de negocio; los límites de tamaño, componentes, participantes y duración son operacionales y nunca justifican declarar éxito parcial de una instantánea truncada. Histórico: UX-DATE-01, contexto vigente y límite revalidado al guardar. Se excluyen días completos; una hora no fiable no acredita un instante ni puede proyectarse. No se descarta un futuro distante por su fecha.

El gestor permanente separa cita, procedencias, invitado y decisión. Los contactos elegibles son todos los activos del propietario. Sin ATTENDEE se permite vinculación manual, sin inventar un invitado. Pendientes/Vinculadas/Omitidas no dependen de la técnica de asociación. Las series (incluidas excepciones) se identifican sin expandir y solo corresponden a Omitidas, una línea por serie-persona, no reversible en la aplicación. No modificar automáticamente recurrencias V2 históricas. Evidencia acreditada de conversión en el origen permite tratar una cita como individual.

Identidad fuerte por fuente, o UID interoperable con organizador corroborado; la similitud no fusiona. No hay resolución manual de similitudes. Las resoluciones históricas no se borran ni se revierten. No modificar notas, vínculos ni historial anterior. La ausencia en una lectura completa es retirada de esa fuente, no cancelación. Una cita pasada no acredita un café. Al desvincular: conservar por defecto; retirada selectiva solo tras confirmación, protegiendo notas, aportes manuales, historial confirmado y cualquier otra procedencia.

CAL-SHARED-05 (aprobado funcional y visualmente en DEV): vincular por correo de invitado normalizado, exactamente, a **todos** los contactos activos del propietario, sin filtro Foco. No usar nombres, DESCRIPTION ni correos propios para matching. La cadena verde indica respaldo vigente: para retirarlo se modifica el correo en la ficha o se omite la línea. Un vínculo manual independiente se conserva aunque aparezcan coincidencias y se puede editar con el lápiz mientras no lo respalde el correo. La omisión es por invitado; no afecta a otros invitados ni se pierde al cambiar sus correos. La cápsula +N junto al nombre abre las fichas adicionales. El correctivo 202612030003 usa el mismo snapshot de invitados ICS que la lectura histórica (incluido el de la interacción) y la identidad del participante invitado en Calendar V2, nunca el rol inferido MATCH. El correctivo 202612030004 (DEV PASS) extiende esa misma evidencia al organizador identificable: Calendar V2 guarda TO para invitados y FROM para el organizador; al deduplicar por ficha/correo puede quedar solo FROM si desempeñaba ambos roles. MATCH es inferido y no acredita identidad. En ICS prevalecen ORGANIZER y la colección ATTENDEE del snapshot del archivo; se admite el snapshot de la interacción si pertenece inequívocamente a esa fuente. Una colección explícitamente vacía no se rellena con participantes antiguos. Sin snapshot del campo, se admiten las filas ORGANIZER, ATTENDEE, REQ-PARTICIPANT, OPT-PARTICIPANT, CHAIR, NON-PARTICIPANT y el TO compatible; un rol de extensión requiere evidencia en ATTENDEE. Esto identifica personas, no asistencia ni cafés concretados. Las filas sin origen inequívoco no acreditan un vínculo: se exige fuente de calendario e interacción calendar más procedencia V2 verificable o fuente única compatible. Un FROM de Gmail, una descripción, una ficha sin correo o una procedencia contradictoria no bastan. La edición se autoriza sobre la ficha principal efectivamente devuelta; la ficha manual activa aparece primero y los demás contactos por ID estable.

Al vincular, se ofrecen correos de la cita no registrados en la ficha elegida; no se preselecciona ninguno. Si ya tiene el del invitado se vincula directamente. Los correos de DESCRIPTION son solo opciones explícitas, rotuladas como descripción; en los feeds nuevos solo se conservan hasta 32 direcciones extraídas, no el texto. No se reconstruye una descripción no guardada de una lectura anterior. La elección añade, sin reemplazar medios, y comparte transacción con la decisión. Tras cambios de ficha, Apply ICS o sincronización compartida se reconcilia la proyección sin cambiar estado de networking ni inventar cafés. El archivo ICS conserva Review/Apply, límites y selección explícita: su futuro adaptador canónico no autoriza una importación automática de archivos.

No hay scheduler. La lectura inicial, la actualización al ingresar o recargar (una hora desde el último éxito por calendario para la lectura al ingreso) y la actualización manual usan el mismo motor. Navegación SPA, foco y temporizadores no inician lecturas. Pausa y reemplazo invalidan generaciones anteriores. Solo se reemplaza un enlace si se acredita el mismo calendario; para usar otro hay que quitar primero la conexión anterior. Ver DATA_MODEL, SECURITY_ACCESS y PROD_CONTRACTS para sus respectivas fronteras.

### Runtime manual DEV y secuencia de operación

**Gestor y proyección, incremento 04 local:** el canario Google está cerrado. La UI de Cuenta/Sync consulta la disponibilidad del gestor para la sesión del tester. Tras habilitar su gate, las páginas de cita-persona utilizan el mismo ejecutor privado y distinguen evidencia vigente de decisiones persistidas. Vincular/cambiar contacto y omitir/restaurar se confirman por revisión; deshacer exige la misma evidencia. La creación de ficha es explícita e independiente: si se creó la ficha y falla el vínculo, reutilizarla, no crear otra. Ante respuesta incierta, releer antes de decidir. Una serie no tiene acción de restauración. El correctivo local 202612030001 excluye correos propios acreditados y conserva una línea sin invitado si no queda ninguno externo. El contador usa la misma lectura que las pestañas. Un traslape entre citas activas distintas es informativo y simétrico: con fin fiable se comparan intervalos abiertos por la derecha; si falta un fin se exige el mismo inicio. No se comparan nombres ni se bloquean decisiones. Una serie obligatoriamente omitida no participa. ICS y V2 se consultan desde su procedencia local, sin releer proveedores; un histórico sin fin acreditado no adquiere duración por defecto. No hay matching de contactos ni enriquecimiento. La proyección crea una interacción existente de tipo calendar por cita, no una por invitado. Reutiliza su ID, preserva notas y ediciones manuales y solo reconcilia participaciones que administra. Ausencia/cancelación/inexactitud temporal no autorizan proyectar una cita; no hay eliminación física de interacciones ni cambios de estado de networking. No hay backfill al instalar o habilitar el gate.

Las instalaciones 001 y 002 están cerradas en DEV según el owner (ver ACTIVE_PLAN). No volver a ejecutar sus controles. Las operaciones siguientes se refieren solo a DEV `wwlbxrdnrojqkhdxkzdx`; corte y activación requieren autorizaciones independientes.

#### Preparación DEV antes del corte

El transporte server-only usa `pg` JavaScript (sin pg-native), no psql ni un passfile. Pool compartido por proceso (máx. 2, inactividad 10 s); adquisición 5 s, timeout del cliente 15 s por consulta, statement 12 s y lock 3 s locales a la transacción. Comprueba el rol efectivo antes de enviar argumentos. Una llamada parametrizada sin nombre a `shared_calendar_v1.manual_request` por operación; libera la conexión antes de la descarga HTTPS. Ante fallo descarta el cliente, no reproduce escrituras: la recuperación continúa dependiendo de huella, run, revisión y recibo. Una respuesta perdida de COMMIT no prueba rollback.

**Custodia y arranque en Windows DEV.** Usar [CalendarDevVault.ps1](../cloud/web/scripts/CalendarDevVault.ps1) con PowerShell 7.4+ y el Node del candidato. Es una sola bóveda lógica: copia de trabajo DPAPI CurrentUser en `%LOCALAPPDATA%\Coffeecito\calendar-shared-dev-v1\runtime.dpapi` y copia de recuperación portátil autenticada con AES-256-GCM. Ninguna contiene secretos en claro. No requiere gestor de contraseñas ni guardar secretos en `.env.local`. Los comandos siguientes se refieren al script desde la raíz del candidato.

1. **Ensayo sin conexión.** `pwsh -NoProfile -File cloud/web/scripts/CalendarDevVault.ps1 -Action SelfTest` usa solo material ficticio temporal. Comprueba pérdida de la copia local, restauración, rechazo de clave incorrecta/copia alterada y carga en un proceso Node. No inicia la aplicación.
2. **Preparación real, separada del ensayo.** Elegir un USB extraíble o un recurso de red privado independiente del equipo. En esta estación se admite además, exclusivamente, un archivo directo en la carpeta privada `OneDrive\Coffeecito respaldo` del perfil cuando coincide con la raíz OneDrive configurada. No guardar allí la clave de recuperación. La lectura local no acredita sincronización: ejecutar `-Action OneDriveTrial`, descargar el archivo ficticio desde OneDrive web a Descargas sin renombrarlo y ejecutar `-Action VerifyTrialDownload -RecoveryFile <archivo descargado>` antes de aprovisionar. Este ensayo guarda solo un comprobante ficticio en una carpeta temporal privada fuera de OneDrive hasta validar la descarga. Para una copia real, comprobar también su disponibilidad fuera del equipo. Con el owner presente, ejecutar el script con `-Action Provision -RecoveryFile` seguido de la ruta absoluta a un archivo **nuevo** terminado en `.ccvault`; la carpeta ya debe existir. La ventana local muestra una sola clave de recuperación: anotarla fuera de línea, separada del medio, y confirmarla en el prompt oculto. No usar chat, capturas ni portapapeles. El script genera valores independientes para contraseña, AES y HMAC, fija el pin HMAC sobre sus bytes, verifica la copia portátil y desde ella crea el almacén DPAPI. No sobrescribe ni necesita SQL.
3. **Uso diario y recuperación.** `-Action CheckLocal` comprueba la carga offline, sin mostrar valores. Para un próximo arranque controlado usar `-Action StartDev -Port <puerto libre>`: inyecta secretos solo al proceso DEV y mantiene los flags de retiro V2 y motor manual en `0`. No reiniciar una instancia en uso. En un perfil Windows nuevo, `-Action Restore -RecoveryFile <archivo>` lee solo la copia y la clave del owner, crea una nueva copia DPAPI y verifica el resultado. No necesita el equipo/perfil anterior ni sobrescribe una bóveda existente. `-Action Backup -RecoveryFile <archivo nuevo>` escribe otra copia verificada con **la misma** clave. Conservar fuera del equipo una copia actual de todo el keyring; perder tanto el acceso local como la clave o la copia portátil impide la recuperación.
   Para acreditar la primera copia real de OneDrive: descargar `calendar-dev-v1.ccvault` desde la web a Descargas con su nombre original. En una terminal privada del owner, usar `-Action VerifyBackupDownload` e introducir la clave en el prompt oculto. Esta acción compara el archivo descargado con el sincronizado, verifica el cifrado autenticado, recupera en memoria el contenido completo y comprueba que coincide con la bóveda activa. No modifica la bóveda ni necesita SQL. Un archivo presente en la carpeta sincronizada o un ensayo ficticio no acreditan este paso.
4. **Gate independiente de conexión real.** Seleccionar en Connect el endpoint del proyecto DEV (directo 5432, session pooler 5432 o transaction pooler 6543); usar la CA oficial verificada y un único tester aprobado. No usar DSN con contraseña. Solo con autorización explícita establecer la contraseña SCRAM del rol dedicado y habilitar únicamente su LOGIN, sin membresías ni grants. No introducir secretos en el SQL Editor, argumentos, archivos de texto ni logs. Para este paso administrativo usar el lanzador con `-Action EnableRuntimeLogin`: Docker Desktop local, imagen PostgreSQL 17 del runbook ya instalada y Session pooler fijado para DEV en 5432. Resuelve host y CA; solicita solo la contraseña administrativa oculta; obtiene solo la contraseña del rol de la bóveda y usa `psql \password` con SCRAM en la misma transacción que LOGIN. Confirma el resultado tras commit desde la sesión administrativa. No conectarse como runtime ni reintentar una respuesta incierta.
5. **Smoke TLS/identidad separado**, solo tras autorización de la lectura SQL en DEV. Usar el adaptador real, verificar TLS/certificado/hostname, base `postgres` y que `session_user` y `current_user` sean ambos `cc_calendar_runtime`, fuera de SECURITY DEFINER. No usar la ruta de lectura de calendarios. Ante error, STOP sin fallback de rol ni TLS. Conservar V2 vigente y motor manual OFF; corte y activación requieren autorizaciones independientes.
Con autorización conjunta de ambas operaciones, `-Action EnableRuntimeLoginAndVerify` ejecuta 4 y 5 en orden sin repetirlos por separado. Usa exclusivamente el Session pooler DEV en 5432. Usa el [endpoint DEV verificado](ENVIRONMENTS.md#supabase-dev) sin solicitarlo al operador ni intentar el endpoint directo. Una variable de host contradictoria provoca STOP. Reutiliza la CA pública local DEV si está presente o descarga en memoria la [CA distribuida por Supabase](https://github.com/supabase/supabase/blob/585477752aa35db85d41c0ef4ccd906e767ac503/apps/studio/components/interfaces/Settings/Database/SSLConfiguration.tsx); exige su huella SHA-256 fijada, sin fallback ante rotación o error TLS. Antes del prompt administrativo verifica la ruta TCP desde Windows y TLS verify-full con libpq desde Docker: se presenta el nombre de usuario del tenant y se exige el desafío de contraseña, sin proporcionarla ni ejecutar SQL. Tras el commit usa una nueva conexión del adaptador Node con la credencial de la bóveda y lee exclusivamente identidad y base. Si falla después del commit, LOGIN permanece habilitado: reconciliar sin restablecer la contraseña.

Ante un fallo, el lanzador distingue el transporte Windows/Docker, el rechazo TLS o administrativo, la precondición y la confirmación posterior; no vuelca stderr, credenciales ni SQL con material sensible. Si falla la ruta del pooler, se detiene sin elegir otro endpoint ni rebajar TLS. Cada conexión sigue validando CA y hostname. Si falta confirmación, usar el diagnóstico DEV de LOGIN antes de tomar otra decisión: no reintentar una escritura incierta.

#### Referencia de custodia, corte y recuperación

1. **Custodia.** Generar dos valores aleatorios independientes de 32 bytes por ambiente (en Windows DEV lo hace el lanzador anterior). Inyectar solo al servidor `SHARED_CALENDAR_KEYRING` (JSON con `active` entero y `keys` mapa versión decimal → base64 estándar) y `SHARED_CALENDAR_HMAC_KEY` (base64). Fijar por separado `SHARED_CALENDAR_HMAC_SHA256`, SHA-256 hexadecimal en minúsculas de los 32 bytes decodificados, no de su representación base64. Guardar copias recuperables con acceso restringido y verificar recuperación antes de usar enlaces. Configurar la URL y clave pública Supabase DEV habituales y `SHARED_CALENDAR_DEV_TESTER` con un único UUID autorizado. Ninguna acción del cliente puede suministrar owner, contexto, payload ICS o SQL.
2. **Retirada y activación DEV.** Usar el [corte combinado](#corte-combinado-dev). La autorización puede abarcar ambos cambios, pero la retirada debe estar confirmada y su comprobación negativa debe pasar antes del commit de activación. El corte no revoca consentimientos en Google ni impide que un cliente antiguo intente el flujo: deniega sus escrituras Calendar y filtra los scopes Calendar en el finalizador compartido.
3. **Canario de datos posterior, por separado.** Con identidad y fuente expresamente autorizadas, usar Cuenta → Importación y sincronización → Importar y sincronizar citas → Calendario compartido, en el runtime DEV del corte. La sesión del tester habilita la entrada; el enlace se introduce únicamente en el campo protegido y no se persiste en el navegador. «Conectar calendario» registra la fuente de forma idempotente y lee una vez; «Sincronizar nuevamente» usa el mismo ID sin reconectarla. La revisión mostrada procede del commit; el nombre y los conteos corresponden al feed leído, no a filas nuevas. Si no hay nombre se muestra el proveedor. Sin proyección, matching ni lectura al ingresar. Un fallo no es un calendario vacío. No volcar enlaces, cabeceras ni datos de invitados. Para acreditar filas persistidas, comparar el [resumen de solo lectura](../cloud/supabase/operations/dev/check_google_feed_canary.sql) después de cada lectura; exige una única fuente Google del tester y no expone datos personales. Cero series en el feed no acredita exclusión real de una serie. Con solo 001/002 instaladas, el gestor funcional de 04 todavía no está disponible.
4. **Parada.** Retirar el flag de entrada y ejecutar `operations/dev/202612010002_stop_manual.sql`; verifier true/false/true. El apply en vuelo revalida el gate; una transacción ya confirmada se conserva. No reactivar V2 automáticamente. Solo si se aprueba recuperación, con entrada manual cerrada y leases drenadas, ejecutar `operations/dev/202612010002_resume_v2.sql`, verificar false/false/true y restaurar el build DEV anterior o quitar el flag público y reconstruir. No eliminar calendarios, notas, interacciones ni decisiones. Si se sospecha fuga, bloquear también el login dedicado y rotar credenciales; una URL expuesta se revoca en origen por el owner, no cambiando la clave de la base.
5. **Rotación.** Para AES, pausar entrada, añadir la nueva versión a todos los runtimes manteniendo las anteriores; pasar `active` al nuevo número y reanudar únicamente bajo el gate autorizado. Cada lectura comprueba la huella y recifra con condición sobre propietario, fuente, versión y ciphertext anterior. Ante conflicto no aplicar un snapshot ni repetir ciegamente. Consultar solo `select key_version,count(*) from shared_calendar_v1.secret group by key_version`. Mientras queden fuentes inactivas o respaldos recuperables dependientes de la clave antigua, **no destruir esa clave**; no hay tarea masiva ni scheduler. No rotar el HMAC de forma independiente: cambiaría la identidad de los enlaces. Su compromiso requiere parada y procedimiento de reindexación autorizado, no borrar enlaces ni conectarlos otra vez.

#### Corte combinado DEV

Con el PASS de LOGIN/TLS ya acreditado, desde este candidato en Windows y **solo tras autorización**, ejecutar `pwsh -NoProfile -File .\cloud\web\scripts\CalendarDevVault.ps1 -Action CutoverDev`. El único dato que introduce el operador es la contraseña administrativa DEV en el prompt oculto. No usar `StartDev` para el runtime posterior: ese modo es deliberadamente precorte.

1. El lanzador resuelve el pooler y la CA fijada, carga la bóveda local y la configuración de Google de la rama DEV registrada `codex/calendar-independent`. El operador comprueba identidad de base/rol, gates iniciales, las dos funciones del puente y el acceso/capability del tester principal ya autorizado en R2-B `test_only`. Si falta configuración, el tester no es elegible o el propio worktree está sirviendo otro Next DEV, STOP sin modificar la base. No cambia R2-B.
2. Arranca únicamente el candidato en un puerto loopback libre con las flags de retirada/entrada manual y con la credencial dedicada, nunca la contraseña administrativa. La petición sin sesión debe obtener `401 session_required`; no usa OAuth, tokens de usuarios ni calendarios. Los otros runtimes y las sesiones permanecen intactos.
3. Ejecuta el SQL de retirada existente. Con transacciones activas/no observables, lock ocupado o lease viva/ambigua: STOP; no terminar sesiones ni borrar runs. Tras el commit verifica **true/false/true** (retirada/motor/LOGIN), comprueba ACL efectivas de los escritores antiguos y que el RPC histórico se deniega antes de ejecutar su cuerpo, incluso para el rol API de un admin de aplicación. Comprueba nuevamente la entrada HTTP protegida.
4. Solo entonces ejecuta el SQL de activación existente, verifica **true/true/true** y vuelve a comprobar la ruta; imprime la URL local y deja activo únicamente su nuevo runtime además de los preexistentes. No cambia LOGIN, roles, datos, notas ni historial. El rechazo HTTP no acredita una lectura real ni constituye un nuevo smoke de login Google/Gmail/Contacts.
5. **Respuesta perdida o STOP:** no repetir el comando. Si se intentó la retirada, el lanzador cierra la conexión administrativa inicial y consulta solo los tres indicadores en una conexión nueva, sin reintentar escrituras. Si tampoco obtiene respuesta, estado desconocido: recuperar esa lectura antes de decidir. **false/false/true** = sin corte confirmado; **true/false/true** = V2 retirado, motor aún cerrado; **true/true/true** = motor habilitado, no inferir que el proceso local sigue vivo. Si falla después de preparar la entrada, el lanzador detiene solo su propio preview. Ante motor habilitado sin runtime acreditado, mantener cerrada la entrada y solicitar parada manual del motor o recuperación autorizada según el punto 4 anterior. No restaurar V2 automáticamente.

## Provider-agnostic vs Google

Los conceptos de sync son provider-agnostic: proveedor, cuenta conectada, identidad externa, snapshot externo, fuente externa, preview, cursor y objeto local.

Google es la implementación actual.

Distintos servicios dentro de un conector pueden tener estrategias de lectura distintas.

Las particularidades del proveedor actual no son contrato universal para conectores futuros.

Antes de sumar otros proveedores, falta formalizar un contrato común de adapter que precise entradas, salidas, garantías y diferencias permitidas.

## Boundaries

El objeto externo no reemplaza la identidad local.

La identidad externa sirve para continuidad con un proveedor, no como ID primario del producto.

Un snapshot externo no es la ficha local.

Normalizar un valor no debe interpretarse como cambio real del proveedor.

Matching por correo o teléfono no implica merge automático.

Dedupe local y sync contra proveedor son procesos distintos.

Preview y apply deben mantenerse separados en flujos que requieren confirmación.

Reintentar un objeto externo conocido no debe crear duplicados.

Sync no debe depender conceptualmente de una pantalla concreta.

Datos específicos del proveedor no deben propagarse al dominio como conceptos universales.

Observabilidad técnica no reemplaza auditoría de negocio.

Los logs de sync deben ayudar al diagnóstico sin exponer secretos o contenido sensible.

## Deuda y ambigüedades vigentes

No existe todavía un contrato común plenamente formalizado para adapters de proveedor.

Contactos e interacciones comparten patrón conceptual, pero sus pipelines no están unificados.

Las claves únicas de `external_contact_ids`, `external_contact_snapshots`, `external_interaction_sources` y `sync_cursors` no incluyen `connected_account_id`.

La eliminación confirmada de contacto desactiva la ficha local, pero no se observó actualización equivalente de `external_contact_ids` ni `external_contact_snapshots` en esa rama.

No se observó manejo explícito para contactos con múltiples identidades externas activas cuando solo una identidad desaparece del proveedor.

`sync_change_suppressions` existe como infraestructura, pero no se observó flujo funcional cerrado.

`interactions` conserva campos específicos de proveedor además de `external_interaction_sources`.

Parte de la orquestación de sync sigue próxima a algunos entry points.

La semántica común de imports por archivo no está cerrada aunque la importación local de contactos vCard/CSV tenga un flujo one-shot específico y exista `import_batches`.

La eliminación en origen para interacciones no tiene una política universal observada comparable a contactos.

**CAL-SHARED-06 (fundación 005 verificada en DEV; QA Google cerrado con smoke real y fixtures aislados).** Cuenta → Citas → Calendarios y archivos separa las conexiones de los archivos con Apply confirmado. Pausar conserva el secreto; desvincular lo elimina y conserva las citas. Cambiar enlace invalida las lecturas en vuelo y nunca devuelve el enlace anterior al navegador. Eliminar una fuente retira su evidencia, no el calendario original, y no escribe un bloqueo de reimportación. No agrupar citas históricas por un nombre de archivo supuesto.

**Cupo de conexiones.** Un usuario puede conectar un solo calendario compartido en total, incluido uno pausado. Repetir el mismo enlace no crea otra fuente; cambiar el enlace de la misma fuente conserva las comprobaciones de identidad. Desvincular o eliminar libera el cupo. Las citas que se conservaron y las importaciones ICS no lo ocupan. En Cuenta, un calendario conectado se administra desde «Administrar calendario»; la conexión se vuelve a ofrecer cuando el inventario confirma que no hay ninguno.

**Horas de feeds de Outlook.** Para los identificadores Windows acreditados (`Pacific SA Standard Time` y `Pacific Standard Time`), el lector de calendarios compartidos contrasta la definición `VTIMEZONE` publicada con su equivalencia IANA territorial global de [Unicode CLDR](https://github.com/unicode-org/cldr/blob/main/common/supplemental/windowsZones.xml). Solo acredita un instante único y coincidente. No extrapola otras equivalencias ni inventa horas ante discrepancias, huecos o solapes por cambio de horario. No cambia la importación de archivos ICS.

Sync usa el mismo lector manual para todos los calendarios activos. Cada éxito avanza el reloj de esa fuente; un error no lo hace. Solo un ingreso o una recarga completa solicita el chequeo automático: transcurrida una hora según PostgreSQL, se reserva la lectura antes de contactar al proveedor. No hay actualización por navegación, foco, intervalo ni scheduler. Los resultados parciales no son éxitos globales. Omitir desde la ficha actúa sobre el invitado seleccionado, con la misma versión y evidencia del gestor; si una dirección corresponde a varias fichas, se indica el alcance antes de confirmar.
