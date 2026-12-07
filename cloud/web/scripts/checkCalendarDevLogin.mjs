import { Pool } from 'pg';
import { pathToFileURL } from 'node:url';
import { calendarPoolConfig } from '../lib/server/sharedCalendarExecutor.ts';

// This operational probe has no application routes or writers.
export async function check(config, mode, PoolClass = Pool) {
  if (mode === 'prepare') return;
  if (mode !== 'identity') throw Error();
  const pool = new PoolClass(config);
  pool.on('error', () => {});
  let client;
  try {
    client = await pool.connect();
    const tls = client.connection.stream;
    if (!tls.encrypted || tls.authorized !== true || !['TLSv1.2', 'TLSv1.3'].includes(tls.getProtocol())) throw Object.assign(Error(), {code: 'TLS_CHECK'});
    const { rows } = await client.query('select session_user, current_user, current_database() as db');
    if (rows.length !== 1 || rows[0].session_user !== 'cc_calendar_runtime' ||
        rows[0].current_user !== rows[0].session_user || rows[0].db !== 'postgres') throw Object.assign(Error(), {code: 'IDENTITY_CHECK'});
  } finally {
    try { client?.release(true); } finally { await pool.end(); }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const mode = process.argv[2];
    await check(calendarPoolConfig(process.env), mode);
    console.log('OK:' + mode);
  } catch (err) {
    const allowed = ['ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH', 'ECONNREFUSED', 'ETIMEDOUT', '28P01', '42501',
      'ERR_TLS_CERT_ALTNAME_INVALID', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'SELF_SIGNED_CERT_IN_CHAIN', 'CERT_HAS_EXPIRED', 'TLS_CHECK', 'IDENTITY_CHECK'];
    console.log('FAIL:' + (allowed.includes(err?.code) ? err.code : 'UNCLASSIFIED'));
    process.exitCode = 1;
  }
}
