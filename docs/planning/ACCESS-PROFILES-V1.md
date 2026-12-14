# Candidato: perfiles Admin, Tester y Usuario

Estado: código local. No es autorización de SQL, push, merge ni publicación.

- Vista de perfiles: roles activos del catálogo y asignaciones vigentes; prioridad Admin, Tester, Usuario.
- Alta de cuentas: no cambia bootstrap público ni invitaciones. Deben probarse ambos en DEV con identidades ficticias.
- Mantención: una acción acotada activa o retira Tester, nunca Admin. Requiere un rol system_admin vigente y admin.manage_access del actor, acceso base vigente al habilitar, y no modifica cuentas con Admin vigente o programado. Conserva plan y estado. Registra cambios en audit_log.
- Guardar plan con la interfaz nueva solo actualiza plan_code del perfil existente, sin reactivar una cuenta.
- Sin cambios a capabilities, planes, asignaciones existentes ni calendarios. No se agregó ninguna tabla.
- Dependencia del corte: el cliente anterior escribe asignaciones directamente; migrar cierra esa ruta y el cliente nuevo usa el RPC. Mantención no debe utilizar el editor de roles antiguo durante el intervalo. Para una reversa web, conservar la restricción y recuperar el flujo con un cliente compatible; no reabrir permisos de escritura directa para revivir la pantalla.
- Verificación pendiente autorizada aparte: instalar el candidato en DEV; probar actor Usuario, Tester, Admin, Admin sin capacidad, intento contra un Admin, usuario bloqueado, expiración, repetición, acceso a rutas de Sistema, plan sobre cuenta bloqueada y auditoría sin secretos. Los tests JS locales no certifican PostgreSQL.

## Calendario compartido: bloque aparte

PROD_CONTRACTS e INGESTION_SYNC describen la operación por cohorte. El cambio funcional propuesto es acceso de toda cuenta con acceso efectivo, sin reabrir V2, sin modificar capacidades Google y manteniendo propiedad, límites y parada global. No basta con retirar el piloto: en la implementación consolidada, manager_status, primera página de manager_list y profile_lines pueden llamar prepare_history/ensure_fallback, y la admisión anterior verificaba ambigüedad y preparaba proyecciones.

Antes de ampliar acceso, separar las lecturas de cualquier preparación; dejar reconciliación existente en una acción explícita, acotada e idempotente del dueño, con fallo seguro si el origen es ambiguo. Probar una cuenta nueva sin piloto y una cuenta con historial previo sin piloto: abrir el gestor o la ficha no modifica datos ni dispara importación; la acción explícita repetida no duplica proyecciones; las operaciones de otra cuenta se rechazan.

Conservar rollout_owner como historial y versionar los verificadores de estado, membresía y cobertura. Informar por separado servicio activo, cuentas elegibles según la regla nueva, evidencia de configuración efectiva y pertenencia histórica al piloto. No reutilizar silenciosamente el verificador de cobertura anterior.
