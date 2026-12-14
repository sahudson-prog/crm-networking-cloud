# Candidato: perfiles Admin, Tester y Usuario

Estado: código local. No es autorización de SQL, push, merge ni publicación.

- Vista de perfiles: roles activos del catálogo y asignaciones vigentes; prioridad Admin, Tester, Usuario.
- Alta de cuentas: no cambia bootstrap público ni invitaciones. Deben probarse ambos en DEV con identidades ficticias.
- Mantención: una acción acotada activa o retira Tester, nunca Admin. Requiere un rol system_admin vigente y admin.manage_access del actor, acceso base vigente al habilitar, y no modifica cuentas con Admin vigente o programado. Conserva plan y estado. Registra cambios en audit_log.
- Guardar plan con la interfaz nueva solo actualiza plan_code del perfil existente, sin reactivar una cuenta.
- Sin modificaciones masivas de datos, catálogo de capacidades, planes o asignaciones existentes. No se agrega ninguna tabla.
- Dependencia del corte: el cliente anterior escribe asignaciones directamente; migrar cierra esa ruta y el cliente nuevo usa el RPC. Mantención no debe utilizar el editor de roles antiguo durante el intervalo. Para una reversa web, conservar la restricción y recuperar el flujo con un cliente compatible; no reabrir permisos de escritura directa para revivir la pantalla.
- Verificación pendiente autorizada aparte: instalar el candidato en DEV; probar actor Usuario, Tester, Admin, Admin sin capacidad, intento contra un Admin, usuario bloqueado, expiración, repetición, acceso a rutas de Sistema, plan sobre cuenta bloqueada y auditoría sin secretos. Los tests JS locales no certifican PostgreSQL.

## Calendario compartido: bloque aparte

PROD_CONTRACTS e INGESTION_SYNC describen la operación por cohorte. El cambio funcional propuesto es acceso de toda cuenta con acceso efectivo, sin reabrir V2, sin modificar capacidades Google y manteniendo propiedad, límites y parada global. No basta con retirar el piloto: en la implementación consolidada, manager_status, primera página de manager_list y profile_lines pueden llamar prepare_history/ensure_fallback, y la admisión anterior verificaba ambigüedad y preparaba proyecciones.

Alcance aclarado por Sergio: no crear otro paso, botón, pantalla ni preparación manual. Habilitar los flujos que Admin ya usa. Conservar la preparación interna por propietario y la barrera anterior de admisión contra orígenes ambiguos para cuentas nuevas. Probar cuenta sin piloto limpia y con historial: nunca preparar a otro dueño, repetir la apertura sin duplicar datos y rechazar historial ambiguo sin cambios parciales. Para Admin, conservar el comportamiento vigente.

Conservar rollout_owner como historial y versionar los verificadores de estado, membresía y cobertura. Informar por separado servicio activo, cuentas elegibles según la regla nueva, evidencia de configuración efectiva y pertenencia histórica al piloto. No reutilizar silenciosamente el verificador de cobertura anterior.


## Importación por perfil y cierre de asignaciones

- Admin y Tester ven los bloques actuales de Importación y sincronización, incluidos los marcadores existentes. Usuario no ve los bloques Correos/Google ni la pestaña Desde Google: solo Desde archivo para vCard/CSV. El control del servidor para OAuth de datos de Google exige Admin o Tester además de la política ya existente. No se cambia el inicio de sesión con Google ni se encienden Gmail o Calendar V2.
- Admin, Tester y Usuario ven ambas rutas actuales de citas (.ics y Calendario compartido), Gestionar citas y Calendarios y archivos, con las mismas acciones sobre datos propios. El candidato no añade elementos de UI de citas ni cambia proveedores, credenciales o parada del motor.
- Al cierre deseado habrá un Admin y los demás quedarán Usuario. Antes de proponer cualquier revocación, inventariar asignaciones y excepciones en solo lectura. Tester permanece disponible, sin altas automáticas. No deducir cambios a partir del nombre del plan ni reactivar cuentas.
- Reversa de Calendar: preparar cambios inversos de las funciones o usar el apagado existente si se necesita detener nuevas operaciones. Mantener las citas, conexiones, historial y el cierre de V2. No restaurar masivamente datos ni modificar el paquete histórico.
## Ensayo autorizado: PostgreSQL 17 local, sin red

Ejecutar desde la raíz: node cloud/supabase/tests/local/calendar_independent_postgres.mjs --prod-release --access-profiles

El runner crea un contenedor desechable con imagen local, sin puertos ni red, con datos de prueba; no restaura respaldos. El ensayo aplica el corte de calendario histórico y la cadena PR74, exige PASS_003, aplica la pareja de migraciones de perfiles y el candidato Cal-Shared, y verifica el apagado existente sin reabrir V2. Confirma: Admin, Usuario, Tester y bloqueado; asignación y retiro auditados; rechazo de autoelevación y de escritura directa del rol; bloqueo OAuth de Usuario incluso si el plan le concede el permiso; no hay acceso a Sistema en Usuario/Tester; fuentes propias sin piloto y rechazo de fuente/contacto ajeno; vincular, omitir y deshacer; importar y quitar un ICS; registrar y quitar feed sintetizado; ambigüedad no fusiona dos citas ni toca sus notas. No se ejecutaron solicitudes a proveedores ni se probó todavía una sesión real en DEV.
