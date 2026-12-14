# PR #74: instalación manual de la etapa 001 en PROD

Paquete de recuperación de una instalación **no aplicada**, sobre el contrato de a8f3441149b7182078cf07f377246f6f895dae90. No es una migración adicional: `001_contact_coffee_date_prod_transport.sql` **sustituye** a `202612120001_contact_coffee_date.sql` solo en el procedimiento manual. No ejecutar ambos archivos. Se conserva intacta la migración histórica ya aplicada en DEV. No usar `db push` para este procedimiento.

## Motivo y equivalencia

El error `coffee_date_contact_merge_patch_incomplete` detiene la transacción si el transporte conserva CRLF (Windows): el cuerpo de la función estaba normalizado, pero los tres pares de fragmentos a buscar/reemplazar podían conservar CR. Se normalizan esos pares y la definición antes de recrearla. No cambia las tablas, datos, permisos ni reglas respecto a la 001 original.

Ensayo de la variante en PostgreSQL 17 aislado (sin red, sin backups, cuentas y contactos ficticios): la 001 original enviada con CRLF abortó y dejó `PASS_CATALOGO`. La variante pasó con LF y CRLF y permitió instalar las 002 y 003 originales. Se obtuvieron las mismas huellas finales en ambos formatos. Pasó el verificador funcional local de selección propia, rechazo de cita ajena/cancelada/escritura directa y seis fusiones. No es una prueba de tiempos ni tráfico de PROD.

## Orden y detención

1. Verificar [el runbook](../../../../../docs/RELEASE_RUNBOOK.md#sql-prod-manual-por-archivo), respaldo vigente y ambiente exacto. El dueño ejecuta manualmente cada archivo en Supabase PROD, solo con las aprobaciones correspondientes.
2. Ejecutar `preflight.sql` (solo lectura). Requerir `PASS_CATALOGO` y ausencia de marca, índice y selector. Si hubo una respuesta ambigua o un intento anterior, reconciliar el catálogo; no reejecutar a ciegas.
3. Ejecutar la variante `001_contact_coffee_date_prod_transport.sql` y después `verify_001.sql` (solo lectura). Requerir `PASS_001`. Ventana de poco uso: el cambio retiene un bloqueo en participantes hasta el commit.
4. Ejecutar la [002 original](../../../migrations/202612120002_contact_coffee_date_lifecycle_compat.sql) y después `verify_002.sql` (solo lectura). Requerir `PASS_002`.
5. Ejecutar la [003 original](../../../migrations/202612120003_coffee_appointment_only.sql) y después `verify_003.sql` (solo lectura). Requerir `PASS_003`.
6. Un STOP, error o respuesta ambigua detiene la secuencia. La certificación de catálogo no sustituye las pruebas de producto ni autoriza desplegar. Verificar al salir guardado normal de citas, fusión y creación/aprobación de sugerencia Coach en el ambiente autorizado; no ejecutar el fixture de escritura en PROD. Revertir el sitio no revierte el esquema; seguir el runbook para recuperación.

Los hashes de `SHA256SUMS` corresponden a los bytes canónicos UTF-8/LF almacenados en Git.
