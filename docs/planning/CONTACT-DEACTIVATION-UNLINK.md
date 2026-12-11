# Retirar un contacto: desvinculación acotada

Candidato instalado manualmente solo en DEV (project ref `wwlbxrdnrojqkhdxkzdx`) y
probado con datos ficticios. No instalado en PROD. El SQL 202612110001 se
conserva como archivo de planificación, fuera de las migraciones automáticas.
La instalación en cualquier otro entorno requiere autorización aparte.

## Alcance aprobado

- Solo retiro explícito desde ficha o acciones masivas. No cambia fusión, importación/sync ni contactos previamente inactivos.
- `contacts`: desactiva las fichas seleccionadas; no las borra. `todos`: cierra los pendientes del contacto, como antes.
- `opportunity_contacts`: quita solo la relación de las fichas retiradas. `opportunities`: solo actualiza la versión para invalidar un editor ya abierto, no la etapa ni otros campos.
- `opportunity_interactions`: quita solo el vínculo con la oportunidad si no queda ningún otro contacto vinculado que participe. Mantiene la interacción, minuta y participantes.
- `referrals`: deja en blanco solo la ficha vinculada (`linked_contact_id`). No modifica quién recomendó, el estado ni los datos del referido. Un editor antiguo no puede añadir de nuevo un vínculo a una ficha inactiva.
- `action_invocations` y `audit_log`: mantienen el registro del retiro, con el resumen de relaciones modificadas en la operación. Nada borra la oportunidad, referido, interacción, prioridades ni historial. Sin backfill.

## Validación local (2026-12-11)

PostgreSQL 17 desechable, en Docker sin red y sin datos de producción. Se
ejecutó esta versión del borrador (SHA-256 A413EF83F3FC47492160B5D5D89C4EB695941076D62E8F0E10CC078ECC1B4F5E)
sobre la cadena real de Oportunidades hasta su migración de cierre, con dos
usuarios ficticios. Pasaron retiro individual y masivo, rechazo de una selección
mixta, permisos efectivos de ejecución, rollback, reintento y guardado de un
editor obsoleto. Se conservaron las oportunidades, minutas, participantes, eventos y
objetivos; los referidos retuvieron su recomendador y datos. También se comprobó que
no se corrigen retroactivamente vínculos de fichas ya inactivas.

Esta prueba local no certifica concurrencia ni sustituye la prueba DEV indicada abajo.

## Validación en Supabase DEV (2026-12-11)

Sergio instaló el SQL completo en DEV. La API confirmó que la RPC existe y
rechaza a un cliente sin sesión. Desde el navegador, sobre el candidato
consumer de la RPC, se crearon tres contactos ficticios con prefijo QA-UNLINK-1802,
una oportunidad En proceso y un referido con la ficha vinculada. Tras quitar el
primer contacto desde su ficha, se mantuvieron los otros dos vínculos en la
oportunidad y el referido quedó sin ficha vinculada, bajo el mismo recomendador.
Tras quitar los dos restantes en lote, desaparecieron de Contactos y la
oportunidad siguió en En proceso sin vínculos. Interacciones, permisos de
otra cuenta y rollback se comprobaron en el PostgreSQL aislado, no en DEV remoto.

## Matriz de regresión

1. Retirar desde la ficha y luego en lote. Usar una oportunidad con un único contacto, otra con dos, y otra histórica. Verificar la desaparición del contacto y de «Vínculo conservado», sin alterar etapa, notas ni otros contactos.
2. Enlazar una minuta por solo la ficha retirada y otra por una ficha que permanece. Confirmar que solo se suelta el vínculo de la primera, y que ambas minutas y sus participantes persisten.
3. Probar tres referidos: solo referido coincide, solo recomendador coincide y ambos coinciden. Solo se vacía `linked_contact_id` cuando coincide. Conservar los datos y `referred_by_contact_id`.
4. Probar una segunda identidad ficticia y llamada sin sesión, selección mixta, reintento y editor obsoleto. Una solicitud que falla no debe dejar un retiro parcial. Eliminar desde ficha/masivo pero no por importación, y contar pendientes cerrados.
5. Confirmar instalación de la RPC y del guard antes de usar el cliente candidato. Verificar colisión de versión, permisos efectivos, concurrencia con guardado de oportunidades y edición de referidos. El SQL no da escritura directa nueva a ninguna tabla.

## Reversión

Antes de COMMIT, un fallo revierte todos los cambios de la operación. Volver al cliente
anterior desactiva el uso de la RPC, pero no recrea relaciones ya retiradas: recuperar
una asociación específica requiere verificación y una acción separada por el dueño.
No usar una restauración completa para deshacer una asociación individual.
